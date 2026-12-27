// The "Create EoY pack" button on Manage Packs: what goes into the pack, and the settings it is created with.
// Real handlers, real Postgres/Redis — see tests/helpers/dbKit.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'
import { buildEoyPackContents } from '../utils/eoyPack.js'
import { sumOdds, roundOdds } from '../utils/packOdds.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, admin, scheduledEventsQueue, getEoyCandidates, getEoyDates

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ scheduledEventsQueue } = await import('../server/utils/queues.js'))
  ;({ getEoyCandidates, getEoyDates } = await import('../server/utils/eoyPack.js'))
  const preview = (await import('../server/api/admin/packs/eoy.get.js')).default
  const create = (await import('../server/api/admin/packs/eoy.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/packs/eoy', handler: preview },
    { method: 'post', path: '/api/admin/packs/eoy', handler: create }
  ])
  admin = await mkUser(prisma)
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
})
after(async () => { await api?.close() })

const mkPack = (ctoons, over = {}) => prisma.pack.create({
  data: {
    name: `Pack ${randomUUID().slice(0, 8)}`,
    ctoonOptions: { create: ctoons.map(c => ({ ctoonId: c.id, weight: 1 })) },
    ...over
  }
})
const exclusive = (over = {}) => mkCtoon(prisma, { inCmart: false, quantity: 10, ...over })
const create = (ctoonIds, over = {}, userId = admin.id) => api.call('post', '/api/admin/packs/eoy', {
  userId,
  body: { name: `EoY ${randomUUID()}`, price: 900, ctoonIds, ...over }
})

test('every rarity gets a valid count, weights totalling 100, and one guaranteed rarity', () => {
  const toons = (rarity, n) => Array.from({ length: n }, (_, i) => ({ id: `${rarity}-${i}`, rarity }))
  const full = buildEoyPackContents([...toons('Common', 6), ...toons('Uncommon', 1), ...toons('Crazy Rare', 3)])
  assert.deepEqual(full.rarityConfigs, [
    { rarity: 'Common', count: 4, probabilityPercent: 100 },
    { rarity: 'Uncommon', count: 1, probabilityPercent: 100 },
    { rarity: 'Crazy Rare', count: 1, probabilityPercent: 10 }
  ])
  for (const rarity of ['Common', 'Uncommon', 'Crazy Rare']) {
    const sum = full.ctoonOptions.filter(o => o.ctoonId.startsWith(rarity)).reduce((s, o) => s + o.weight, 0)
    assert.equal(sum, 100, rarity)
  }
  assert.equal(buildEoyPackContents(toons('Very Rare', 2)).rarityConfigs[0].probabilityPercent, 100)
})

test('more than 100 cToons of one rarity still total exactly 100, in 2-decimal odds', () => {
  for (const n of [101, 137, 300, 999]) {
    const { ctoonOptions } = buildEoyPackContents(Array.from({ length: n }, (_, i) => ({ id: `c${i}`, rarity: 'Common' })))
    const weights = ctoonOptions.map(o => o.weight)
    assert.equal(sumOdds(weights), 100, `${n} cToons`)
    assert.ok(weights.every(w => w >= 0.01 && roundOdds(w) === w), `${n} cToons`)
  }
})

test('the release is midnight Central on the next January 1st, by the Central calendar year', { skip: skipUnlessDb }, () => {
  assert.equal(getEoyDates(new Date('2026-12-27T12:00:00Z')).releaseAt.toISOString(), '2027-01-01T06:00:00.000Z')
  // Already 2027 in UTC, still 2026 in Chicago.
  assert.equal(getEoyDates(new Date('2027-01-01T03:00:00Z')).year, 2026)
})

run('only still-available, limited pack exclusives from packs released this year are offered', async () => {
  // A year of its own, so packs left by other tests stay out of the way.
  const now = new Date('2091-12-20T12:00:00Z')
  const released = { sentAt: new Date('2091-03-01T12:00:00Z') }

  const [good, unlimited, inShop, soldOut, lastYear, draft, windowCloses, openEnded] = await Promise.all([
    exclusive(),
    exclusive({ quantity: null }),
    exclusive({ inCmart: true }),
    exclusive({ quantity: 1 }),
    exclusive(),
    exclusive(),
    exclusive({ quantity: 999999999, mintLimitType: 'timeBased', mintEndDate: new Date('2091-12-31T00:00:00Z') }),
    exclusive({ quantity: 999999999, mintLimitType: 'timeBased', mintEndDate: new Date('2092-06-01T00:00:00Z') })
  ])
  await mkUserCtoon(prisma, admin.id, soldOut.id)
  await mkUserCtoon(prisma, admin.id, good.id)
  const first = await mkPack([good, inShop, soldOut, windowCloses], released)
  const second = await mkPack([good, unlimited, openEnded], released)
  await mkPack([lastYear], { sentAt: new Date('2090-12-31T12:00:00Z') })
  await mkPack([draft]) // never went on sale

  const { ctoons } = await getEoyCandidates(prisma, now)
  const byId = new Map(ctoons.map(c => [c.id, c]))
  for (const c of [unlimited, inShop, soldOut, lastYear, draft, windowCloses, openEnded]) assert.ok(!byId.has(c.id), c.name)
  assert.equal(byId.get(good.id).remaining, 9)
  assert.deepEqual(byId.get(good.id).packs.sort(), [first.name, second.name].sort())
})

run('creates a pack that is not live, on the placeholder, releasing Jan 1, limited to 2 a day', async () => {
  const [a, b, leftOut] = await Promise.all([exclusive(), exclusive(), exclusive()])
  await mkPack([a, b, leftOut], { sentAt: new Date() })

  const preview = await api.call('get', '/api/admin/packs/eoy', { userId: admin.id })
  assert.equal(preview.status, 200, JSON.stringify(preview.body))
  for (const c of [a, b, leftOut]) assert.ok(preview.body.ctoons.some(x => x.id === c.id))

  const res = await create([a.id, b.id])
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const pack = await prisma.pack.findUnique({
    where: { id: res.body.id },
    include: { ctoonOptions: true, rarityConfigs: true }
  })
  assert.equal(pack.inCmart, false)
  assert.equal(pack.sentAt, null)
  assert.equal(pack.imagePath, '/eoy-pack-placeholder.png')
  assert.equal(pack.scheduledAt.toISOString(), getEoyDates().releaseAt.toISOString())
  assert.equal(pack.dailyPurchaseLimit, 2)
  assert.equal(pack.maxBuysPerUser, null)
  assert.deepEqual(pack.ctoonOptions.map(o => o.ctoonId).sort(), [a.id, b.id].sort())
  assert.deepEqual(pack.rarityConfigs.map(r => [r.rarity, r.count, r.probabilityPercent]), [['Common', 2, 100]])
  const job = await scheduledEventsQueue.getJob(`pack-on-${pack.id}`)
  assert.ok(job, 'go-live job scheduled')
  await job.remove()
})

run('refuses non-admins, a cToon that stopped qualifying, and a duplicate name', async () => {
  const [ok, gone] = await Promise.all([exclusive(), exclusive({ quantity: 1 })])
  await mkPack([ok, gone], { sentAt: new Date() })

  assert.equal((await create([ok.id], {}, (await mkUser(prisma)).id)).status, 403)

  await mkUserCtoon(prisma, admin.id, gone.id)
  assert.equal((await create([ok.id, gone.id])).status, 409)

  const name = `EoY ${randomUUID()}`
  const first = await create([ok.id], { name })
  assert.equal(first.status, 200)
  assert.equal((await create([ok.id], { name })).status, 409)
  await (await scheduledEventsQueue.getJob(`pack-on-${first.body.id}`))?.remove()
})
