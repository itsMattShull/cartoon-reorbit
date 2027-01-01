// The classic games' endpoints against a real Postgres and Redis: a milestone pays once per day,
// never past the daily cap, and never while the game is off or before its minimum time.
// Needs a throwaway database — see tests/helpers/dbKit.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, startApi, mkUser, pointsOf } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
const BASE = '/api/game/classic/food-bash'
const fights = minSeconds => ({ fights: [10, 15, 20, 25].map(points => ({ points, minSeconds })) })

let prisma, redis, api, admin, originalLimit

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ redis } = await import('../server/utils/redis.js'))
  const load = async path => (await import(path)).default
  api = await startApi([
    { method: 'get', path: '/api/game/classic/:game/status', handler: await load('../server/api/game/classic/[game]/status.get.js') },
    { method: 'post', path: '/api/game/classic/:game/start', handler: await load('../server/api/game/classic/[game]/start.post.js') },
    { method: 'post', path: '/api/game/classic/:game/claim', handler: await load('../server/api/game/classic/[game]/claim.post.js') },
    { method: 'get', path: '/api/admin/classic-game-config', handler: await load('../server/api/admin/classic-game-config.get.js') },
    { method: 'post', path: '/api/admin/classic-game-config', handler: await load('../server/api/admin/classic-game-config.post.js') },
    { method: 'get', path: '/api/game-tile-images', handler: await load('../server/api/game-tile-images.get.js') },
    { method: 'get', path: '/api/onboarding/daily', handler: await load('../server/api/onboarding/daily.get.js') }
  ])
  const cfg = await prisma.globalGameConfig.upsert({
    where: { id: 'singleton' }, create: { id: 'singleton' }, update: {}, select: { dailyPointLimit: true }
  })
  originalLimit = cfg.dailyPointLimit
  await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { dailyPointLimit: 100 } })
  await prisma.gameConfig.deleteMany({ where: { gameName: 'FoodBash' } })
  admin = await mkUser(prisma)
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
})

after(async () => {
  if (skipUnlessDb || !prisma) return
  await prisma.gameConfig.deleteMany({ where: { gameName: 'FoodBash' } })
  if (originalLimit !== undefined) await prisma.globalGameConfig.update({ where: { id: 'singleton' }, data: { dailyPointLimit: originalLimit } })
  await api?.close()
  await redis?.quit()
  await prisma.$disconnect()
})

const configure = (enabled, rewards = fights(0), userId = admin.id) =>
  api.call('post', '/api/admin/classic-game-config', { userId, body: { slug: 'food-bash', enabled, rewards } })
const start = userId => api.call('post', `${BASE}/start`, { userId })
const claim = (userId, runId, milestone = 'fight-1', extra = {}) =>
  api.call('post', `${BASE}/claim`, { userId, body: { runId, milestone, ...extra } })
const hidden = async () => (await api.call('get', '/api/game-tile-images')).body.hidden

run('a game is off until an admin switches it on', async () => {
  const user = await mkUser(prisma)
  assert.equal((await api.call('get', `${BASE}/status`, { userId: user.id })).body.enabled, false)
  assert.equal((await start(user.id)).status, 403)
  assert.ok((await hidden()).includes('foodbash'))

  assert.equal((await configure(true, fights(0), user.id)).status, 403, 'only admins may save')
  assert.equal((await configure(true)).status, 200)
  assert.ok(!(await hidden()).includes('foodbash'))
  const status = (await api.call('get', `${BASE}/status`, { userId: user.id })).body
  assert.equal(status.enabled, true)
  assert.deepEqual(status.milestones.map(m => m.points), [10, 15, 20, 25])
  assert.equal(status.milestones[0].minSeconds, undefined)
})

run('the daily checklist names a classic game only while it is on', async () => {
  const user = await mkUser(prisma)
  const named = async () => (await api.call('get', '/api/onboarding/daily', { userId: user.id })).body.config.games.poolGames
  await configure(true)
  assert.ok((await named()).includes('Food Bash'))
  await configure(false)
  assert.ok(!(await named()).includes('Food Bash'))
})

run('switching a game off stops an open run from paying', async () => {
  await configure(true)
  const user = await mkUser(prisma)
  const { runId } = (await start(user.id)).body
  await configure(false)
  assert.equal((await claim(user.id, runId)).status, 403)
  assert.equal(await pointsOf(prisma, user.id), 0)
})

run('a milestone pays once a day, even when claimed twice at once', async () => {
  await configure(true)
  const user = await mkUser(prisma)
  const { runId } = (await start(user.id)).body
  const both = await Promise.all([claim(user.id, runId), claim(user.id, runId)])
  assert.deepEqual(both.map(r => r.body.status).sort(), ['already-claimed', 'awarded'])

  const again = (await start(user.id)).body.runId
  assert.equal((await claim(user.id, again)).body.status, 'already-claimed')
  assert.equal(await pointsOf(prisma, user.id), 10)
  const status = (await api.call('get', `${BASE}/status`, { userId: user.id })).body
  assert.deepEqual([status.milestones[0].claimed, status.milestones[1].claimed, status.earnedToday], [true, false, 10])
  const log = await prisma.gamePointLog.findFirst({ where: { userId: user.id } })
  assert.equal(log.gameName, 'FoodBash')
})

run('payouts stop at the daily cap, and a claim that paid nothing is not used up', async () => {
  const rewards = fights(0)
  rewards.fights[0].points = 90
  await configure(true, rewards)
  const user = await mkUser(prisma)
  const { runId } = (await start(user.id)).body
  assert.equal((await claim(user.id, runId, 'fight-1')).body.points, 90)
  assert.equal((await claim(user.id, runId, 'fight-2')).body.points, 10, 'only what is left of the cap')
  assert.equal((await claim(user.id, runId, 'fight-3')).body.status, 'daily-cap')
  assert.equal(await prisma.classicGameClaim.count({ where: { userId: user.id, milestoneKey: 'fight-3' } }), 0)
  assert.equal(await pointsOf(prisma, user.id), 100)
})

run('a claim needs a run of your own, a real milestone and the minimum time', async () => {
  await configure(true, fights(60))
  const user = await mkUser(prisma)
  const other = await mkUser(prisma)
  const { runId } = (await start(user.id)).body

  const early = (await claim(user.id, runId)).body
  assert.equal(early.status, 'too-soon')
  assert.ok(early.retryInMs > 50000)
  assert.equal((await claim(other.id, runId)).status, 409, "someone else's run")
  assert.equal((await claim(user.id, '00000000-0000-0000-0000-000000000000')).status, 409)
  assert.equal((await claim(user.id, runId, 'fight-9')).status, 400)
  assert.equal((await claim(undefined, runId)).status, 401)
  assert.equal(await pointsOf(prisma, user.id), 0)

  await redis.set(`classic:run:${user.id}:food-bash:${runId}`, String(Date.now() - 61000), 'KEEPTTL')
  assert.equal((await claim(user.id, runId)).body.status, 'awarded')

  await prisma.user.update({ where: { id: user.id }, data: { banned: true } })
  assert.equal((await claim(user.id, runId, 'fight-2')).status, 403)
})

run('a golf score bonus needs a qualifying stroke total', async () => {
  const golf = '/api/game/classic/mini-golf'
  const rewards = { finishPoints: 40, finishMinSeconds: 0, bonuses: [{ strokes: 28, points: 20 }] }
  await api.call('post', '/api/admin/classic-game-config', { userId: admin.id, body: { slug: 'mini-golf', enabled: true, rewards } })
  const user = await mkUser(prisma)
  const { runId } = (await api.call('post', `${golf}/start`, { userId: user.id })).body
  const bonus = strokes => api.call('post', `${golf}/claim`, { userId: user.id, body: { runId, milestone: 'strokes-28', strokes } })
  for (const bad of [29, 8, '27', undefined]) assert.equal((await bonus(bad)).status, 400, String(bad))
  assert.equal((await bonus(28)).body.points, 20)
  await prisma.gameConfig.deleteMany({ where: { gameName: 'MiniGolf' } })
})
