// server/utils/gamePoints.js
// Shared daily-capped point award logic. The head-to-head games — TKO, gToons Clash, OG gToons
// and Ed, Edd n Eddy RPS — share a single daily cap ("combat" pool, tracked via
// GamePointLog.gameName in COMBAT_POOL_GAME_NAMES) while other games (Winball, ReOrbit
// Match) share a separate general pool.
import { getDailyWindowStart } from './centralTime.js'

/**
 * Awards up to `pointsPerWin` points to a user, capped by how much of `cap`
 * remains in the current daily window across `poolGameNames` (defaults to
 * just `gameName`). Must be called with an open Prisma interactive
 * transaction so the cap check and writes are atomic; takes an advisory
 * lock on the userId so concurrent award paths (e.g. the TKO webhook and a
 * Clash match ending at the same moment) can't both read a stale "used"
 * total and jointly exceed the shared cap.
 *
 * Returns the number of points actually awarded (0 if the pool is exhausted).
 */
export async function awardCappedGamePoints(tx, { userId, gameName, poolGameNames, pointsPerWin, cap, method }) {
  const toAward = Number(pointsPerWin || 0)
  const dailyCap = Number(cap || 0)
  if (!userId || toAward <= 0 || dailyCap <= 0) return 0

  const names = poolGameNames && poolGameNames.length ? poolGameNames : [gameName]
  const windowStart = getDailyWindowStart()

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`

  const agg = await tx.gamePointLog.aggregate({
    where: { userId, gameName: { in: names }, createdAt: { gte: windowStart } },
    _sum: { points: true }
  })
  const used = Number(agg._sum.points || 0)
  const remaining = Math.max(0, dailyCap - used)
  const toGive = Math.max(0, Math.min(toAward, remaining))
  if (toGive <= 0) return 0

  await tx.gamePointLog.create({ data: { userId, points: toGive, gameName } })
  const updated = await tx.userPoints.upsert({
    where: { userId },
    create: { userId, points: toGive },
    update: { points: { increment: toGive } }
  })
  await tx.pointsLog.create({
    data: { userId, points: toGive, total: updated.points, method, direction: 'increase' }
  })

  return toGive
}

// The head-to-head games draw from the same daily "combat" pool.
//
// This constant has two jobs, and adding a game to it is never optional once that game logs
// GamePointLog rows. Every combat game passes it as `poolGameNames` above (an INCLUSION), and
// every general-pool game — plus onboarding's daily quest counters — uses it as a
// `notIn` EXCLUSION. Award from a combat game without listing it here and the points are
// charged to BOTH pools: the full combat cap is still available, and the arcade games
// silently lose that much of their own budget.
export const COMBAT_POOL_GAME_NAMES = ['TKO', 'Clash', 'EdRps', 'PokemonBattle', 'OgGtoons']

/**
 * Awards points from the GENERAL daily pool — everything that is not a combat-pool game
 * (Winball, ReOrbit Match, Tower Stack, ReOrbit Memory, Flappy Powerpuff).
 *
 * This is the mirror image of `awardCappedGamePoints`: that one sums `gameName IN (names)`,
 * which is right for the combat pool but wrong here — the general pool is defined by
 * EXCLUSION, so summing only this game's own rows would hand each game its own private cap
 * and inflate the site-wide daily total. Passing a general-pool game to
 * `awardCappedGamePoints` is a bug, not a shortcut.
 *
 * Like its sibling it must be called inside an open interactive transaction, and it takes the
 * same advisory lock on the userId first. That lock is the point: the per-game Redis locks
 * used by the arcade endpoints are keyed per game, so without it a player can finish Tower
 * Stack, ReOrbit Memory and Flappy simultaneously, have all three transactions read
 * `usedToday = 0` under READ COMMITTED, and collect three games' worth of points against one
 * shared cap.
 *
 * Returns the number of points actually awarded (0 if the pool is exhausted).
 */
export async function awardGeneralPoolGamePoints(tx, { userId, gameName, pointsPerGame, cap, method }) {
  const toAward = Number(pointsPerGame || 0)
  const dailyCap = Number(cap || 0)
  if (!userId || toAward <= 0 || dailyCap <= 0) return 0

  const windowStart = getDailyWindowStart()

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`

  const agg = await tx.gamePointLog.aggregate({
    where: {
      userId,
      createdAt: { gte: windowStart },
      OR: [{ gameName: null }, { gameName: { notIn: COMBAT_POOL_GAME_NAMES } }]
    },
    _sum: { points: true }
  })
  const used = Number(agg._sum.points || 0)
  const toGive = Math.max(0, Math.min(toAward, Math.max(0, dailyCap - used)))
  if (toGive <= 0) return 0

  await tx.gamePointLog.create({ data: { userId, points: toGive, gameName } })
  const updated = await tx.userPoints.upsert({
    where: { userId },
    create: { userId, points: toGive },
    update: { points: { increment: toGive } }
  })
  await tx.pointsLog.create({
    data: { userId, points: toGive, total: updated.points, method, direction: 'increase' }
  })

  return toGive
}

// ── Match payouts for the player-vs-player games ──────────────────────────────────────────────
//
// OG gToons, gToons Clash, Ed, Edd n Eddy RPS and TKO do not pay a per-win amount. A finished
// match pays a SHARE OF THE HEAD-TO-HEAD DAILY POOL (GlobalGameConfig.tkoDailyPointLimit):
//   • against another player, played to the end: 100% to BOTH players, win or lose
//   • against the computer: 100% for a win, 50% for a loss
// Forfeits, quits, disconnects and abandoned matches are not "played to the end" and pay the
// loser nothing. The pool cap still applies, so nobody can earn more than the pool in a day.
// Those games' own "points per win" settings are no longer read.
export const MATCH_AWARD_SHARE = Object.freeze({
  PVP_FINISHED: 1,
  BOT_WIN: 1,
  BOT_LOSS: 0.5
})

/** Points a share of the head-to-head pool is worth. Whole points, never negative. */
export function matchAwardPoints(cap, share) {
  const c = Number(cap || 0)
  const s = Number(share || 0)
  if (!(c > 0) || !(s > 0)) return 0
  return Math.floor(c * Math.min(1, s))
}

/**
 * Awards `share` of the head-to-head pool for a finished match, capped by what is left of the
 * pool. Same transaction and locking rules as `awardCappedGamePoints`.
 * Returns the number of points actually awarded.
 */
export async function awardMatchPoints(tx, { userId, gameName, cap, share, method }) {
  return awardCappedGamePoints(tx, {
    userId, gameName, poolGameNames: COMBAT_POOL_GAME_NAMES, pointsPerWin: matchAwardPoints(cap, share), cap, method
  })
}
