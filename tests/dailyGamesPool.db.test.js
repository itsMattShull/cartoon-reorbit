// There is ONE daily games pool (server/utils/gamePoints.js): the arcade games and the head-to-head
// games (TKO, gToons Clash, OG gToons, Ed, Edd n Eddy RPS) are capped together by
// GlobalGameConfig.dailyPointLimit, and the daily checklist has one "games" task for all of them.
// Needs a throwaway database — see tests/helpers/dbKit.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, pointsOf } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
const CAP = 250

let prisma, awardCappedGamePoints, awardGeneralPoolGamePoints, computeDailyTaskStatus
let originalLimit

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ awardCappedGamePoints, awardGeneralPoolGamePoints } = await import('../server/utils/gamePoints.js'))
  ;({ computeDailyTaskStatus } = await import('../server/utils/dailyTaskStatus.js'))
  const cfg = await prisma.globalGameConfig.upsert({
    where: { id: 'singleton' }, create: { id: 'singleton', dailyPointLimit: CAP }, update: {}, select: { dailyPointLimit: true }
  })
  originalLimit = cfg.dailyPointLimit
  await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { dailyPointLimit: CAP } })
})

after(async () => {
  if (skipUnlessDb || !prisma) return
  if (originalLimit !== undefined) await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { dailyPointLimit: originalLimit } })
  await prisma.$disconnect()
})

const arcade = (userId, points) => prisma.$transaction(tx =>
  awardGeneralPoolGamePoints(tx, { userId, gameName: 'Winball', pointsPerGame: points, cap: CAP, method: 'Game - Winball' }))
const headToHead = (userId, gameName, points) => prisma.$transaction(tx =>
  awardCappedGamePoints(tx, { userId, gameName, pointsPerWin: points, cap: CAP, method: `Game - ${gameName}` }))

run('arcade and head-to-head wins draw down the same pool', async () => {
  const user = await mkUser(prisma)
  assert.equal(await arcade(user.id, 100), 100)
  assert.equal(await headToHead(user.id, 'TKO', 100), 100)
  assert.equal(await headToHead(user.id, 'OgGtoons', 100), 50, 'only 50 of the shared 250 was left')
  assert.equal(await headToHead(user.id, 'EdRps', 100), 0, 'the pool is empty for head-to-head games')
  assert.equal(await arcade(user.id, 100), 0, 'and for the arcade games')
  assert.equal(await pointsOf(prisma, user.id), CAP, 'the player was paid exactly the cap, not one cap per pool')
})

run('head-to-head wins alone can use the whole pool, leaving nothing for the arcade', async () => {
  const user = await mkUser(prisma)
  assert.equal(await headToHead(user.id, 'TKO', 300), CAP)
  assert.equal(await arcade(user.id, 50), 0)
})

run('the daily checklist has one games task, completed by any mix of games', async () => {
  const user = await mkUser(prisma)
  await arcade(user.id, 100)
  let res = await computeDailyTaskStatus(prisma, user.id)
  // Other test files share this database's settings row and may change the cap while they run, so
  // completion is judged against the cap this very call read.
  const done = (r) => r.config.dailyPointLimit > 0 && r.counts.gamePointsUsed >= r.config.dailyPointLimit
  assert.equal(res.status.gamePointsComplete, done(res))
  assert.equal(res.counts.gamePointsUsed, 100)

  await headToHead(user.id, 'TKO', 150)
  res = await computeDailyTaskStatus(prisma, user.id)
  assert.equal(res.counts.gamePointsUsed, CAP, 'head-to-head points count toward the games task')
  assert.equal(res.status.gamePointsComplete, done(res))
  if (res.config.dailyPointLimit === CAP) assert.equal(res.status.gamePointsComplete, true)

  assert.ok(!('tkoPointsComplete' in res.status), 'the separate head-to-head task is gone')
  assert.ok(!('tkoDailyPointLimit' in res.config))
  assert.ok(!('tkoPointsUsed' in res.counts))
})

// ── Match payouts for the player-vs-player games (MATCH_AWARD_SHARE in gamePoints.js) ─────────
// A finished match pays a share of the daily games pool instead of a per-win amount: 100% to both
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
