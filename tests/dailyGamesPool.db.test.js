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
  await setMatchPayouts()
})

after(async () => {
  if (skipUnlessDb || !prisma) return
  if (originalLimit !== undefined) await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { dailyPointLimit: originalLimit } })
  await restoreMatchPayouts()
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

// ── Match payouts for the head-to-head games (server/utils/gamePoints.js) ─────────────────────
// Each game pays four admin-set amounts off its GameConfig row: win / loss against another player,
// win / loss against the computer. Nothing is a built-in number or percentage. The four amounts
// below are all different (and all under the cap) so a test can tell which one was paid.
const PAY = { matchPvpWinPoints: 110, matchPvpLossPoints: 60, matchBotWinPoints: 90, matchBotLossPoints: 40 }
const PAID_GAMES = ['TKO', 'OgGtoons']
const savedPayouts = new Map()

// Called from the before/after hooks at the top of this file, once the database is up.
async function setMatchPayouts() {
  const select = Object.fromEntries(Object.keys(PAY).map(k => [k, true]))
  for (const gameName of PAID_GAMES) {
    savedPayouts.set(gameName, await prisma.gameConfig.findUnique({ where: { gameName }, select }))
    await prisma.gameConfig.upsert({ where: { gameName }, create: { gameName, ...PAY }, update: PAY })
  }
}
async function restoreMatchPayouts() {
  for (const [gameName, was] of savedPayouts) {
    if (was) await prisma.gameConfig.update({ where: { gameName }, data: was })
    else await prisma.gameConfig.update({ where: { gameName }, data: Object.fromEntries(Object.keys(PAY).map(k => [k, 0])) })
  }
}

run('match payouts are read off the game row, and an unset amount pays nothing', async () => {
  const { readMatchPayouts, matchPayoutFor, loadMatchPayouts } = await import('../server/utils/gamePoints.js')
  const p = readMatchPayouts(PAY)
  assert.deepEqual(p, { pvpWin: 110, pvpLoss: 60, botWin: 90, botLoss: 40 })
  assert.equal(matchPayoutFor(p, { vsComputer: false, won: true }), 110)
  assert.equal(matchPayoutFor(p, { vsComputer: false, won: false }), 60)
  assert.equal(matchPayoutFor(p, { vsComputer: true, won: true }), 90)
  assert.equal(matchPayoutFor(p, { vsComputer: true, won: false }), 40)

  // No row, or a row nobody filled in: every amount is 0. There is no fallback amount.
  assert.deepEqual(readMatchPayouts(null), { pvpWin: 0, pvpLoss: 0, botWin: 0, botLoss: 0 })
  assert.deepEqual(readMatchPayouts({ matchPvpWinPoints: -5, matchBotLossPoints: 'x' }), { pvpWin: 0, pvpLoss: 0, botWin: 0, botLoss: 0 })
  const none = await loadMatchPayouts(prisma, `NoSuchGame-${Date.now()}`)
  assert.deepEqual(none.payouts, { pvpWin: 0, pvpLoss: 0, botWin: 0, botLoss: 0 })

  const tko = await loadMatchPayouts(prisma, 'TKO')
  assert.deepEqual(tko.payouts, p)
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

run('TKO: a round played to the end pays the winner the win amount and the loser the loss amount', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  const res = await tkoEvent(a, b)
  assert.equal(res.status, 200)
  assert.equal(res.body.pointsAwarded, PAY.matchPvpWinPoints)
  assert.equal(res.body.loserPointsAwarded, PAY.matchPvpLossPoints)
  assert.equal(await pointsOf(prisma, a.id), PAY.matchPvpWinPoints)
  assert.equal(await pointsOf(prisma, b.id), PAY.matchPvpLossPoints)
})

run('TKO: payouts stop at the daily games pool', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  let total = 0
  for (let i = 0; i < 4; i++) total += (await tkoEvent(a, b)).body.pointsAwarded
  assert.equal(total, CAP, 'four wins are worth 440 but only the pool is paid')
  assert.equal(await pointsOf(prisma, a.id), CAP)
})

run('TKO: a forfeit or disconnect pays the winner only, and an uncounted round pays nobody', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  let res = await tkoEvent(a, b, { outcome: { forfeit: true } })
  assert.equal(res.body.pointsAwarded, PAY.matchPvpWinPoints)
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

run('TKO training (against the computer) pays the vs-computer amounts', async () => {
  const winner = await mkUser(prisma)
  let res = await tkoEvent(winner, null, { match: { isTraining: true } })
  assert.equal(res.body.pointsAwarded, PAY.matchBotWinPoints)
  assert.equal(res.body.loserPointsAwarded, 0, 'the computer has no account to pay')

  const loser = await mkUser(prisma)
  res = await tkoEvent(null, loser, { match: { isTraining: true } })
  assert.equal(res.body.pointsAwarded, 0)
  assert.equal(res.body.loserPointsAwarded, PAY.matchBotLossPoints)
  assert.equal(await pointsOf(prisma, loser.id), PAY.matchBotLossPoints)
})

run('TKO: an amount an admin set to 0 pays nothing', async () => {
  await prisma.gameConfig.update({ where: { gameName: 'TKO' }, data: { matchPvpLossPoints: 0 } })
  try {
    const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
    const res = await tkoEvent(a, b)
    assert.equal(res.body.pointsAwarded, PAY.matchPvpWinPoints)
    assert.equal(res.body.loserPointsAwarded, 0)
    assert.equal(await pointsOf(prisma, b.id), 0)
  } finally {
    await prisma.gameConfig.update({ where: { gameName: 'TKO' }, data: { matchPvpLossPoints: PAY.matchPvpLossPoints } })
  }
})

// ── Same-device matches pay nobody (server/utils/sameDevice.js) ───────────────────────────────
// A finished player-vs-player match can pay its winner and its loser, so two accounts on one
// device could otherwise pay each other just by playing themselves.
const fingerprint = (userId, visitorId, ip) =>
  prisma.deviceFingerprintLog.create({ data: { userId, visitorId, ip } })
const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

run('playersShareDevice: the same visitor id or the same IP counts, anything else does not', async () => {
  const { playersShareDevice } = await import('../server/utils/sameDevice.js')
  const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(() => mkUser(prisma)))
  const [visitor, ip] = [`v-${uniq()}`, `ip-${uniq()}`]
  await fingerprint(a.id, visitor, `ip-${uniq()}`)
  await fingerprint(b.id, visitor, `ip-${uniq()}`)
  await fingerprint(c.id, `v-${uniq()}`, ip)
  await fingerprint(d.id, `v-${uniq()}`, ip)

  assert.equal(await playersShareDevice(prisma, a.id, b.id), true, 'same visitor id')
  assert.equal(await playersShareDevice(prisma, c.id, d.id), true, 'same IP')
  assert.equal(await playersShareDevice(prisma, a.id, c.id), false, 'nothing in common')
  assert.equal(await playersShareDevice(prisma, a.id, e.id), false, 'an account with no fingerprint is never a match')
  assert.equal(await playersShareDevice(prisma, a.id, null), false)
})

run('TKO: a round between two accounts on the same device pays nobody', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  const visitor = `v-${uniq()}`
  await fingerprint(a.id, visitor, `ip-${uniq()}`)
  await fingerprint(b.id, visitor, `ip-${uniq()}`)

  const res = await tkoEvent(a, b)
  assert.equal(res.status, 200)
  assert.equal(res.body.pointsAwarded, 0)
  assert.equal(res.body.loserPointsAwarded, 0)
  assert.equal(res.body.suppressReason, 'same_device')
  assert.equal(await pointsOf(prisma, a.id), 0)
  assert.equal(await pointsOf(prisma, b.id), 0)

  // Each of them is still paid for a round against somebody else.
  const other = await mkUser(prisma)
  await fingerprint(other.id, `v-${uniq()}`, `ip-${uniq()}`)
  const fair = await tkoEvent(a, other)
  assert.equal(fair.body.pointsAwarded, PAY.matchPvpWinPoints)
  assert.equal(fair.body.suppressReason, undefined)
})

run('TKO: whether a match is training is fixed by its first event', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  const matchId = `match-fixed-${uniq()}`
  // First event: an ordinary match.
  let res = await tkoEvent(a, b, { match: { matchId, isTraining: false } })
  assert.equal(res.body.loserPointsAwarded, PAY.matchPvpLossPoints)

  // A later event for the SAME match claiming to be training is still paid as player-vs-player.
  const [c, d] = [await mkUser(prisma), await mkUser(prisma)]
  res = await tkoEvent(c, d, { match: { matchId, isTraining: true } })
  assert.equal(res.body.pointsAwarded, PAY.matchPvpWinPoints, 'not the vs-computer win amount')
  assert.equal(res.body.loserPointsAwarded, PAY.matchPvpLossPoints, 'not the vs-computer loss amount')
})

// ── OG gToons: the function that pays a finished PvP match (ogGtoonsSocket.js) ────────────────
let ogPay
const ogMatch = async (params, { players, tournament = null } = {}) => {
  ogPay ||= (await import('../server/utils/ogGtoonsSocket.js')).awardFinishedMatchPoints
  return ogPay({ id: `og-${uniq()}`, players, tournament }, params)
}

run('OG gToons: a match played to the end pays the winner the win amount and the loser the loss amount', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  const awards = await ogMatch({ endReason: 'natural', outcome: 'PLAYER1_WIN', winnerUserId: a.id }, { players: [a.id, b.id] })
  assert.deepEqual(awards, { [a.id]: PAY.matchPvpWinPoints, [b.id]: PAY.matchPvpLossPoints })
  assert.equal(await pointsOf(prisma, b.id), PAY.matchPvpLossPoints)

  // A tie has no winner: both players get the loss amount.
  const [c, d] = [await mkUser(prisma), await mkUser(prisma)]
  const tie = await ogMatch({ endReason: 'natural', outcome: 'TIE', winnerUserId: null }, { players: [c.id, d.id] })
  assert.deepEqual(tie, { [c.id]: PAY.matchPvpLossPoints, [d.id]: PAY.matchPvpLossPoints })

  // The pool still caps it: 110 + 110 + only the 30 left.
  await ogMatch({ endReason: 'natural', outcome: 'PLAYER1_WIN', winnerUserId: a.id }, { players: [a.id, b.id] })
  const third = await ogMatch({ endReason: 'natural', outcome: 'PLAYER1_WIN', winnerUserId: a.id }, { players: [a.id, b.id] })
  assert.equal(third[a.id], CAP - 2 * PAY.matchPvpWinPoints)
  assert.equal(await pointsOf(prisma, a.id), CAP)
})

run('OG gToons: forfeits, timeouts, tournament games and same-device matches pay nobody', async () => {
  const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
  const players = [a.id, b.id]
  assert.deepEqual(await ogMatch({ endReason: 'forfeit', outcome: 'PLAYER1_WIN', winnerUserId: a.id }, { players }), {})
  assert.deepEqual(await ogMatch({ endReason: 'timeout', outcome: 'TIE', winnerUserId: null }, { players }), {})
  assert.deepEqual(await ogMatch({ endReason: 'natural', outcome: 'INCOMPLETE', winnerUserId: null }, { players }), {})
  assert.deepEqual(await ogMatch({ endReason: 'natural', outcome: 'PLAYER1_WIN', winnerUserId: a.id }, { players, tournament: { matchId: 't1' } }), {})

  const ip = `ip-${uniq()}`
  await fingerprint(a.id, `v-${uniq()}`, ip)
  await fingerprint(b.id, `v-${uniq()}`, ip)
  assert.deepEqual(await ogMatch({ endReason: 'natural', outcome: 'PLAYER1_WIN', winnerUserId: a.id }, { players }), {})
  assert.equal(await pointsOf(prisma, a.id), 0)
  assert.equal(await pointsOf(prisma, b.id), 0)
})

// ── The cap holds when games finish at the same moment ────────────────────────────────────────
run('awards racing on one player never exceed the pool', async () => {
  const user = await mkUser(prisma)
  const paid = await Promise.all([
    arcade(user.id, 100), headToHead(user.id, 'TKO', 100), arcade(user.id, 100),
    headToHead(user.id, 'OgGtoons', 100), arcade(user.id, 100), headToHead(user.id, 'EdRps', 100)
  ])
  assert.equal(paid.reduce((n, p) => n + p, 0), CAP)
  assert.equal(await pointsOf(prisma, user.id), CAP)
})

// ── The admin save for the four amounts (server/api/admin/game-config.post.js) ────────────────
run('an admin can set a game\'s four payout amounts, and a bad amount is refused', async () => {
  const { startApi } = await import('./helpers/dbKit.js')
  const post = (await import('../server/api/admin/game-config.post.js')).default
  const api = await startApi([{ method: 'post', path: '/api/admin/game-config', handler: post }])
  try {
    const admin = await mkUser(prisma)
    await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
    const save = (body, user = admin) => api.call('post', '/api/admin/game-config', { body, userId: user.id })
    const amounts = { matchPvpWinPoints: 75, matchPvpLossPoints: 20, matchBotWinPoints: 35, matchBotLossPoints: 5 }
    const select = Object.fromEntries(Object.keys(amounts).map(k => [k, true]))

    let res = await save({ gameName: 'TKO', ...amounts })
    assert.equal(res.status, 200)
    assert.deepEqual(await prisma.gameConfig.findUnique({ where: { gameName: 'TKO' }, select }), amounts)

    // The very next round is paid at the new amounts.
    const [a, b] = [await mkUser(prisma), await mkUser(prisma)]
    const round = await tkoEvent(a, b)
    assert.equal(round.body.pointsAwarded, 75)
    assert.equal(round.body.loserPointsAwarded, 20)

    // An amount left out of a save keeps its value; a bad one is refused and changes nothing.
    res = await save({ gameName: 'TKO', matchPvpWinPoints: 80 })
    assert.equal(res.status, 200)
    assert.deepEqual(await prisma.gameConfig.findUnique({ where: { gameName: 'TKO' }, select }), { ...amounts, matchPvpWinPoints: 80 })
    for (const bad of [-1, 1.5, '50', 1_000_001]) {
      res = await save({ gameName: 'TKO', matchBotLossPoints: bad })
      assert.equal(res.status, 400, `${JSON.stringify(bad)} was accepted`)
    }
    assert.equal((await prisma.gameConfig.findUnique({ where: { gameName: 'TKO' }, select })).matchBotLossPoints, 5)

    const nobody = await mkUser(prisma)
    assert.equal((await save({ gameName: 'TKO', matchPvpWinPoints: 999 }, nobody)).status, 403)
  } finally {
    await prisma.gameConfig.update({ where: { gameName: 'TKO' }, data: PAY })
    await api.close()
  }
})
