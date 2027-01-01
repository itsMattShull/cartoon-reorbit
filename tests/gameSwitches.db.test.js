// The on/off switches against a real Postgres: who may flip one, and what being off does.
// Needs a throwaway database — see tests/helpers/dbKit.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, startApi, mkUser } from './helpers/dbKit.js'
import { GAME_SWITCHES } from '../utils/gameSwitches.js'

const run = skipUnlessDb ? test.skip : test
const names = GAME_SWITCHES.map(g => g.gameName)
let prisma, redis, api, admin, player, saved, savedLotto

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ redis } = await import('../server/utils/redis.js'))
  const load = async path => (await import(path)).default
  api = await startApi([
    { method: 'get', path: '/api/admin/game-switches', handler: await load('../server/api/admin/game-switches.get.js') },
    { method: 'post', path: '/api/admin/game-switches', handler: await load('../server/api/admin/game-switches.post.js') },
    { method: 'get', path: '/api/game-switches', handler: await load('../server/api/game-switches.get.js') },
    { method: 'get', path: '/api/game-tile-images', handler: await load('../server/api/game-tile-images.get.js') },
    { method: 'post', path: '/api/game/tower/start', handler: await load('../server/api/game/tower/start.post.js') },
    { method: 'post', path: '/api/lottery', handler: await load('../server/api/lottery.post.js') },
    { method: 'get', path: '/api/onboarding/daily', handler: await load('../server/api/onboarding/daily.get.js') }
  ])
  saved = await prisma.gameConfig.findMany({
    where: { gameName: { in: names } },
    select: { gameName: true, gameEnabled: true, clashHidden: true, pokemonBattleEnabled: true, classicEnabled: true }
  })
  savedLotto = await prisma.lottoSettings.findUnique({ where: { id: 'lotto' } })
  await prisma.lottoSettings.upsert({ where: { id: 'lotto' }, create: { id: 'lotto', countPerDay: 5 }, update: { countPerDay: 5 } })
  admin = await mkUser(prisma)
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  player = await mkUser(prisma)
})

after(async () => {
  if (skipUnlessDb || !prisma) return
  await prisma.gameConfig.deleteMany({ where: { gameName: { in: names, notIn: saved.map(r => r.gameName) } } })
  for (const { gameName, ...data } of saved) await prisma.gameConfig.update({ where: { gameName }, data })
  if (savedLotto) await prisma.lottoSettings.update({ where: { id: 'lotto' }, data: { countPerDay: savedLotto.countPerDay } })
  else await prisma.lottoSettings.deleteMany({ where: { id: 'lotto' } })
  await api?.close()
  await redis?.quit()
  await prisma.$disconnect()
})

const flip = (slot, on, userId = admin.id) => api.call('post', '/api/admin/game-switches', { userId, body: { slot, on } })
const off = async () => (await api.call('get', '/api/game-switches')).body.off
const hidden = async () => (await api.call('get', '/api/game-tile-images')).body.hidden

run('only an admin can flip a switch, and only for a known game', async () => {
  assert.equal((await flip('tower', false, player.id)).status, 403)
  assert.equal((await api.call('get', '/api/admin/game-switches', { userId: player.id })).status, 403)
  assert.equal((await flip('nope', false)).status, 400)
  assert.equal((await flip('tower', 'false')).status, 400)
})

run('every game can be turned off and back on', async () => {
  for (const { slot } of GAME_SWITCHES) {
    assert.equal((await flip(slot, false)).status, 200)
    assert.ok((await off()).includes(slot), `${slot} should be off`)
    assert.ok((await hidden()).includes(slot), `${slot} should be hidden`)
    assert.equal((await flip(slot, true)).status, 200)
    assert.ok(!(await off()).includes(slot), `${slot} should be on`)
    // OG gToons' tile also depends on its section switches.
    if (slot !== 'gtoonsclassic') assert.ok(!(await hidden()).includes(slot), `${slot} should be shown`)
  }
})

run('a switched-off game refuses a new play', async () => {
  await flip('tower', false)
  const refused = await api.call('post', '/api/game/tower/start', { userId: player.id })
  assert.equal(refused.status, 403)
  await flip('tower', true)
  assert.equal((await api.call('post', '/api/game/tower/start', { userId: player.id })).status, 200)

  await flip('lotto', false)
  assert.equal((await api.call('post', '/api/lottery', { userId: player.id })).status, 403)
})

run('a switched-off Lotto or Win Wheel is not a daily task', async () => {
  await flip('lotto', true)
  await flip('winwheel', true)
  const daily = async () => (await api.call('get', '/api/onboarding/daily', { userId: player.id })).body.config
  const on = await daily()
  assert.equal(on.lottoCountPerDay, 5)
  assert.ok(on.winwheelMaxDailySpins > 0)
  await flip('lotto', false)
  await flip('winwheel', false)
  const offCfg = await daily()
  assert.equal(offCfg.lottoCountPerDay, 0)
  assert.equal(offCfg.winwheelMaxDailySpins, 0)
  assert.deepEqual([offCfg.games.lottoOn, offCfg.games.winwheelOn], [false, false])
  await flip('lotto', true)
  await flip('winwheel', true)
})

run('the daily checklist follows the switches of the games in each points pool', async () => {
  const daily = async () => (await api.call('get', '/api/onboarding/daily', { userId: player.id })).body.config
  const pool = name => GAME_SWITCHES.filter(g => g.pool === name)
  for (const g of GAME_SWITCHES) await flip(g.slot, true)
  const allOn = await daily()
  assert.deepEqual(allOn.games.poolGames, pool('general').map(g => g.label))
  assert.ok(allOn.games.combatGames.includes('gToons Clash'))
  assert.ok(allOn.dailyPointLimit > 0 && allOn.tkoDailyPointLimit > 0)

  await flip('tower', false)
  await flip('clash', false)
  const some = await daily()
  assert.ok(!some.games.poolGames.includes('Tower Stack') && some.games.poolGames.includes('Winball'))
  assert.ok(!some.games.combatGames.includes('gToons Clash'))

  // With nothing left to earn a pool from, it stops being a task (so it can't break a streak).
  for (const g of [...pool('general'), ...pool('combat')]) await flip(g.slot, false)
  const none = await daily()
  assert.deepEqual([none.games.poolGames, none.games.combatGames], [[], []])
  assert.deepEqual([none.dailyPointLimit, none.tkoDailyPointLimit], [0, 0])
  for (const g of GAME_SWITCHES) await flip(g.slot, true)
})

run('turning OG gToons off closes its sections and turning it on restores them', async () => {
  const { getOgGtoonsConfig, invalidateOgGtoonsConfigCache } = await import('../server/utils/ogGtoonsConfig.js')
  const before = await prisma.gameConfig.findUnique({ where: { gameName: 'OgGtoons' }, select: { ogGtoonsGameEnabled: true } })
  await prisma.gameConfig.update({ where: { gameName: 'OgGtoons' }, data: { ogGtoonsGameEnabled: true } })
  invalidateOgGtoonsConfigCache()
  assert.equal((await getOgGtoonsConfig()).gameEnabled, true)
  await flip('gtoonsclassic', false)
  assert.equal((await getOgGtoonsConfig()).gameEnabled, false)
  await flip('gtoonsclassic', true)
  assert.equal((await getOgGtoonsConfig()).gameEnabled, true)
  await prisma.gameConfig.update({ where: { gameName: 'OgGtoons' }, data: before })
  invalidateOgGtoonsConfigCache()
})
