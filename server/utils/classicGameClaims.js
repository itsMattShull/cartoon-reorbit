// server/utils/classicGameClaims.js
//
// Server side of the classic games (utils/classicGames.js): config reads and the one path that
// pays points for them. Relative imports so tests and plain-node scripts can load it.
import { classicGameBySlug, normalizeRewards } from '../../utils/classicGames.js'
import { awardGeneralPoolGamePoints } from './gamePoints.js'
import { getDailyWindowStart } from './centralTime.js'

export const RUN_TTL_SECONDS = 6 * 60 * 60
// The game starts its clock a request's latency before the server hears about the run.
export const START_GRACE_MS = 3000

export const runKey = (userId, slug, runId) => `classic:run:${userId}:${slug}:${runId}`

/** `{ game, enabled, rewards }`, or null for an unknown slug. A game with no config row is off. */
export async function loadClassicGame(db, slug) {
  const game = classicGameBySlug(slug)
  if (!game) return null
  const row = await db.gameConfig.findUnique({
    where: { gameName: game.gameName },
    select: { classicEnabled: true, classicRewards: true }
  })
  return { game, enabled: row?.classicEnabled === true, rewards: normalizeRewards(slug, row?.classicRewards) }
}

export async function classicDailyLimit(db) {
  const cfg = await db.globalGameConfig.findUnique({
    where: { id: 'singleton' },
    select: { dailyPointLimit: true }
  })
  return Math.max(0, cfg?.dailyPointLimit ?? 100)
}

/**
 * Pays one milestone, once per player per daily window.
 *
 * Returns `{ status, points }` where status is 'awarded', 'already-claimed' or 'daily-cap'.
 * A claim that pays nothing because the pool is full is not recorded.
 */
export async function claimMilestone(db, { userId, game, milestone, cap, now = new Date() }) {
  const where = {
    userId,
    gameName: game.gameName,
    windowStart: getDailyWindowStart(now),
    milestoneKey: milestone.key
  }

  return db.$transaction(async (tx) => {
    // The insert comes first: a concurrent claim of the same milestone waits on the unique
    // index until this transaction commits, then inserts nothing.
    const { count } = await tx.classicGameClaim.createMany({ data: [{ ...where, points: 0 }], skipDuplicates: true })
    if (!count) return { status: 'already-claimed', points: 0 }

    const points = await awardGeneralPoolGamePoints(tx, {
      userId,
      gameName: game.gameName,
      pointsPerGame: milestone.points,
      cap,
      method: `Game - ${game.label}`
    })

    if (!points) {
      await tx.classicGameClaim.deleteMany({ where })
      return { status: 'daily-cap', points: 0 }
    }
    await tx.classicGameClaim.updateMany({ where, data: { points } })
    return { status: 'awarded', points }
  })
}
