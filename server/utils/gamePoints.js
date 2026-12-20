// server/utils/gamePoints.js
// Shared daily-capped point award logic.
//
// There is ONE daily games pool. Every game that pays points — the arcade games (Winball,
// ReOrbit Match, ReOrbit Memory, Tower Stack, ...) and the head-to-head games (TKO, gToons
// Clash, OG gToons, Ed, Edd n Eddy RPS, Pokemon) — logs a GamePointLog row, and the day's
// total across ALL of those rows is capped by GlobalGameConfig.dailyPointLimit.
//
// The head-to-head games used to have a second, separate pool (GlobalGameConfig.tkoDailyPointLimit,
// scoped by a COMBAT_POOL_GAME_NAMES list). That pool is gone: nothing reads that column any
// more, and no query may filter GamePointLog by game name to work out how much of the cap is
// used. A filter like that would hand the filtered games their own private budget again.
import { getDailyWindowStart } from './centralTime.js'

/**
 * Awards up to `pointsPerWin` points to a user, capped by how much of `cap` (the daily games
 * pool, GlobalGameConfig.dailyPointLimit) remains in the current daily window across every
 * game. Must be called with an open Prisma interactive transaction so the cap check and writes
 * are atomic; takes an advisory lock on the userId so concurrent award paths (e.g. the TKO
 * webhook and an arcade game ending at the same moment) can't both read a stale "used" total
 * and jointly exceed the cap.
 *
 * Returns the number of points actually awarded (0 if the pool is exhausted).
 */
export async function awardCappedGamePoints(tx, { userId, gameName, pointsPerWin, cap, method }) {
  const toAward = Number(pointsPerWin || 0)
  const dailyCap = Number(cap || 0)
  if (!userId || toAward <= 0 || dailyCap <= 0) return 0

  const windowStart = getDailyWindowStart()

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`

  const agg = await tx.gamePointLog.aggregate({
    where: { userId, createdAt: { gte: windowStart } },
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

/**
 * The arcade games' name for the same award (they call their per-game amount `pointsPerGame`).
 * Same pool, same cap, same advisory lock as `awardCappedGamePoints`.
 *
 * Returns the number of points actually awarded (0 if the pool is exhausted).
 */
export async function awardGeneralPoolGamePoints(tx, { userId, gameName, pointsPerGame, cap, method }) {
  return awardCappedGamePoints(tx, { userId, gameName, pointsPerWin: pointsPerGame, cap, method })
}

// ── Match payouts for the player-vs-player games ──────────────────────────────────────────────
//
// OG gToons, gToons Clash, Ed, Edd n Eddy RPS and TKO do not pay a per-win amount. A finished
// match pays a SHARE OF THE DAILY GAMES POOL (GlobalGameConfig.dailyPointLimit):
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

/** Points a share of the daily games pool is worth. Whole points, never negative. */
export function matchAwardPoints(cap, share) {
  const c = Number(cap || 0)
  const s = Number(share || 0)
  if (!(c > 0) || !(s > 0)) return 0
  return Math.floor(c * Math.min(1, s))
}

/**
 * Awards `share` of the daily games pool for a finished match, capped by what is left of the
 * pool. Same transaction and locking rules as `awardCappedGamePoints`.
 * Returns the number of points actually awarded.
 */
export async function awardMatchPoints(tx, { userId, gameName, cap, share, method }) {
  return awardCappedGamePoints(tx, { userId, gameName, pointsPerWin: matchAwardPoints(cap, share), cap, method })
}
