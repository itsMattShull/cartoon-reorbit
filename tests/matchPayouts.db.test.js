// Match payouts for the player-vs-player games: a share of the head-to-head pool
// (GlobalGameConfig.tkoDailyPointLimit), which is separate from the arcade games' pool.
// Needs a throwaway database — see tests/helpers/dbKit.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, pointsOf } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
const CAP = 250

let prisma, awardGeneralPoolGamePoints
let originalLimit

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ awardGeneralPoolGamePoints } = await import('../server/utils/gamePoints.js'))
  const cfg = await prisma.globalGameConfig.upsert({
    where: { id: 'singleton' }, create: { id: 'singleton', tkoDailyPointLimit: CAP }, update: {}, select: { tkoDailyPointLimit: true }
  })
  originalLimit = cfg.tkoDailyPointLimit
  await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { tkoDailyPointLimit: CAP } })
})

after(async () => {
  if (skipUnlessDb || !prisma) return
  if (originalLimit !== undefined) await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { tkoDailyPointLimit: originalLimit } })
  await prisma.$disconnect()
})

const arcade = (userId, points) => prisma.$transaction(tx =>
  awardGeneralPoolGamePoints(tx, { userId, gameName: 'Winball', pointsPerGame: points, cap: CAP, method: 'Game - Winball' }))
run('match winnings and arcade winnings come from separate pools', async () => {
  const { awardMatchPoints } = await import('../server/utils/gamePoints.js')
  const user = await mkUser(prisma)
  const match = () => prisma.$transaction(tx =>
    awardMatchPoints(tx, { userId: user.id, gameName: 'TKO', cap: CAP, share: 1, method: 'Game - TKO' }))
  assert.equal(await match(), CAP)
  assert.equal(await arcade(user.id, 100), 100, 'a full head-to-head pool leaves the arcade pool alone')
  assert.equal(await match(), 0)
  assert.equal(await pointsOf(prisma, user.id), CAP + 100)
})

// ── Match payouts for the player-vs-player games (MATCH_AWARD_SHARE in gamePoints.js) ─────────
// A finished match pays a share of the head-to-head pool instead of a per-win amount: 100% to both
// players of a player-vs-player match, and against the computer 100% for a win, 50% for a loss.

run('against the computer: a win pays the whole pool, a loss pays half', async () => {
  const { awardMatchPoints, MATCH_AWARD_SHARE, matchAwardPoints } = await import('../server/utils/gamePoints.js')
  assert.equal(matchAwardPoints(CAP, MATCH_AWARD_SHARE.PVP_FINISHED), CAP)
  assert.equal(matchAwardPoints(CAP, MATCH_AWARD_SHARE.BOT_WIN), CAP)
  assert.equal(matchAwardPoints(CAP, MATCH_AWARD_SHARE.BOT_LOSS), CAP / 2)
  assert.equal(matchAwardPoints(251, MATCH_AWARD_SHARE.BOT_LOSS), 125, 'half a point is never paid')
  assert.equal(matchAwardPoints(0, 1), 0)
  assert.equal(matchAwardPoints(CAP, 0), 0)

  const pay = (userId, share) => prisma.$transaction(tx =>
    awardMatchPoints(tx, { userId, gameName: 'EdRps', cap: CAP, share, method: 'Game - test' }))

  const winner = await mkUser(prisma)
  assert.equal(await pay(winner.id, MATCH_AWARD_SHARE.BOT_WIN), CAP)
  assert.equal(await pay(winner.id, MATCH_AWARD_SHARE.BOT_WIN), 0, 'the pool is already full')

  const loser = await mkUser(prisma)
  assert.equal(await pay(loser.id, MATCH_AWARD_SHARE.BOT_LOSS), CAP / 2)
  assert.equal(await pay(loser.id, MATCH_AWARD_SHARE.BOT_LOSS), CAP / 2, 'a second loss fills the rest of the pool')
  assert.equal(await pay(loser.id, MATCH_AWARD_SHARE.BOT_LOSS), 0)
  assert.equal(await pointsOf(prisma, loser.id), CAP)
})

// TKO reports each round to server/api/tko/event.post.js.
let tkoApi
const tkoEvent = async (winner, loser, { outcome = {}, match = {} } = {}) => {
  if (!tkoApi) {
    const { startApi } = await import('./helpers/dbKit.js')
    process.env.TKO_PASSCODE = 'test-passcode'
    const handler = (await import('../server/api/tko/event.post.js')).default
    tkoApi = await startApi([{ method: 'post', path: '/api/tko/event', handler }])
  }
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const side = (u) => ({ reorbitId: u?.id ?? `bot-${id}`, username: u?.username ?? 'CPU', characterId: '1', characterName: 'Test', remainingHealth: 10 })
  return tkoApi.call('post', '/api/tko/event', {
    body: {
      auth: { passcode: 'test-passcode' },
      eventId: `evt-${id}`,
      eventType: 'tko.round_win',
      match: { matchId: `match-${id}`, roomId: 1, battleCode: 'code', mode: 'versus', ...match },
      round: { roundNumber: 1, bestOf: 3, endedAt: new Date().toISOString(), durationMs: 1000 },
      winner: side(winner),
      loser: side(loser),
      outcome: { counted: true, result: 'win', winType: 'ko', ...outcome }
    }
  })
}
// The TKO handler pulls in the achievements code, which opens the mint queue's Redis connection;
// close it (as the other queue-touching test files do) so this file can exit.
after(async () => {
  await tkoApi?.close()
  if (skipUnlessDb || !tkoApi) return
  const { mintQueue } = await import('../server/utils/queues.js')
  await mintQueue.close().catch(() => {})
  // Other Redis clients opened by that import chain have no close hook. Every test has reported by
  // now, so if they are still holding the process open a second from now, end it (keeping the
  // exit code the runner set). Unref'd: it never delays a process that can exit by itself.
  setTimeout(() => process.exit(), 1000).unref()
})

run('TKO: a round played to the end against another player pays both players the whole pool', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  const res = await tkoEvent(a, b)
  assert.equal(res.status, 200)
  assert.equal(res.body.pointsAwarded, CAP)
  assert.equal(res.body.loserPointsAwarded, CAP)
  assert.equal(await pointsOf(prisma, a.id), CAP)
  assert.equal(await pointsOf(prisma, b.id), CAP, 'the loser is paid in full too')
})

run('TKO: a forfeit or disconnect pays the winner only, and an uncounted round pays nobody', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  let res = await tkoEvent(a, b, { outcome: { forfeit: true } })
  assert.equal(res.body.pointsAwarded, CAP)
  assert.equal(res.body.loserPointsAwarded, 0)
  assert.equal(await pointsOf(prisma, b.id), 0)

  const [c, d] = [await mkUser(prisma), await mkUser(prisma)]
  res = await tkoEvent(c, d, { outcome: { disconnect: true } })
  assert.equal(res.body.loserPointsAwarded, 0)

  const [e, f] = [await mkUser(prisma), await mkUser(prisma)]
  res = await tkoEvent(e, f, { outcome: { counted: false } })
  assert.equal(res.body.pointsAwarded, 0)
  assert.equal(res.body.loserPointsAwarded, 0)
  assert.equal(await pointsOf(prisma, e.id), 0)
})

run('TKO training (against the computer): a win pays the whole pool, a loss pays half', async () => {
  const winner = await mkUser(prisma)
  let res = await tkoEvent(winner, null, { match: { isTraining: true } })
  assert.equal(res.body.pointsAwarded, CAP)
  assert.equal(res.body.loserPointsAwarded, 0, 'the computer has no account to pay')

  const loser = await mkUser(prisma)
  res = await tkoEvent(null, loser, { match: { isTraining: true } })
  assert.equal(res.body.pointsAwarded, 0)
  assert.equal(res.body.loserPointsAwarded, CAP / 2)
  assert.equal(await pointsOf(prisma, loser.id), CAP / 2)
})
