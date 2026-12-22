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

// ── Match payouts for the head-to-head games ──────────────────────────────────────────────────
//
// TKO, gToons Clash, OG gToons, Ed, Edd n Eddy RPS and Pokemon pay a finished match one of four
// amounts, each typed in by an admin on that game's admin tab and stored on its GameConfig row:
//   • matchPvpWinPoints   winning against another player
//   • matchPvpLossPoints  losing against another player
//   • matchBotWinPoints   winning against the computer
//   • matchBotLossPoints  losing against the computer
// Nothing here is a built-in number or percentage: an amount that was never set is 0 and pays
// nothing. A tie has no winner, so it pays the loss amount. A loss is paid only for a match
// played to the end — each game decides what a forfeit, quit or timeout pays before it asks for
// an amount. Every award is still capped by what is left of the daily games pool.
export const MATCH_PAYOUT_FIELDS = Object.freeze([
  'matchPvpWinPoints', 'matchPvpLossPoints', 'matchBotWinPoints', 'matchBotLossPoints'
])

/** Prisma `select` for the four amounts. */
export const MATCH_PAYOUT_SELECT = Object.freeze(Object.fromEntries(MATCH_PAYOUT_FIELDS.map(f => [f, true])))

const wholePoints = (v) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** The four amounts off a GameConfig row (or null/undefined: every amount is then 0). */
export function readMatchPayouts(row) {
  return {
    pvpWin: wholePoints(row?.matchPvpWinPoints),
    pvpLoss: wholePoints(row?.matchPvpLossPoints),
    botWin: wholePoints(row?.matchBotWinPoints),
    botLoss: wholePoints(row?.matchBotLossPoints)
  }
}

/** The amount one player is owed. `won` false covers both a loss and a tie. */
export function matchPayoutFor(payouts, { vsComputer, won }) {
  if (!payouts) return 0
  if (vsComputer) return won ? payouts.botWin : payouts.botLoss
  return won ? payouts.pvpWin : payouts.pvpLoss
}

/**
 * Reads a game's four amounts and the daily games pool cap. `db` may be the Prisma client or an
 * open transaction. Returns { payouts, cap }.
 */
export async function loadMatchPayouts(db, gameName) {
  const [game, global] = await Promise.all([
    db.gameConfig.findUnique({ where: { gameName }, select: MATCH_PAYOUT_SELECT }),
    db.globalGameConfig.findUnique({ where: { id: 'singleton' }, select: { dailyPointLimit: true } })
  ])
  return { payouts: readMatchPayouts(game), cap: Math.max(0, Number(global?.dailyPointLimit || 0)) }
}
