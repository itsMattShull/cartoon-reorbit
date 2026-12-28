// Pack odds have 2 decimal places. Weight is now fully server-computed (see
// server/utils/packOddsBalance.js) — saving a pack always recomputes every option's weight from
// remaining supply, discarding whatever the client sent, and opening a pack hands a sold-out
// cToon's share to the others the same way.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, mkUserPack, startApi } from './helpers/dbKit.js'
import { sumOdds } from '../utils/packOdds.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, mintQueue, admin

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ mintQueue } = await import('../server/utils/queues.js'))
  const patch = (await import('../server/api/admin/packs/[id].patch.js')).default
  const open = (await import('../server/api/packs/open.post.js')).default
  api = await startApi([
    { method: 'patch', path: '/api/admin/packs/:id', handler: patch },
    { method: 'post', path: '/api/packs/open', handler: open }
  ])
  admin = await mkUser(prisma)
  await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
})
after(async () => { await api?.close(); if (!skipUnlessDb) { await mintQueue.obliterate({ force: true }); await mintQueue.close() } })

const mkCtoons = (n, over) => Promise.all(Array.from({ length: n }, () => mkCtoon(prisma, over)))
const mkPack = (ctoons, weights, probabilityPercent = 100, over = {}) => prisma.pack.create({
  data: {
    name: 'Odds pack',
    inCmart: true,
    rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent }] },
    ctoonOptions: { create: ctoons.map((c, i) => ({ ctoonId: c.id, weight: weights[i] })) },
    ...over
  }
})
const odds = async (packId) => {
  const pack = await prisma.pack.findUnique({ where: { id: packId }, include: { rarityConfigs: true, ctoonOptions: true } })
  return {
    rarity: pack.rarityConfigs.map(r => r.probabilityPercent),
    weights: Object.fromEntries(pack.ctoonOptions.map(o => [o.ctoonId, o.weight]))
  }
}
async function save(packId, rarityConfigs, ctoonOptions, extraMeta = {}) {
  const form = new FormData()
  form.append('meta', JSON.stringify({ name: 'Odds pack', price: 1, rarityConfigs, ctoonOptions, ...extraMeta }))
  const res = await fetch(`${api.base}/api/admin/packs/${packId}`, {
    method: 'PATCH', body: form, headers: { cookie: `testUser=${admin.id}` }
  })
  return res.status
}

run('saving a pack recomputes odds from remaining supply, discarding whatever weights were submitted', async () => {
  const ctoons = await mkCtoons(3) // all unlimited (quantity: null) — equally "fresh", so an equal split is the correct auto-computed result
  const pack = await mkPack(ctoons, [70, 29, 1])
  assert.equal(await save(pack.id,
    [{ rarity: 'Common', count: 1, probabilityPercent: 100 }],
    ctoons.map(c => ({ ctoonId: c.id, weight: 70 })),
    { autoBalanceOdds: true }), 200) // submitted weight is ignored either way
  const { weights } = await odds(pack.id)
  assert.deepEqual(Object.values(weights).sort(), [33.33, 33.33, 33.34])
})

run('saves 150 cToons of one rarity with exact 2-decimal auto-computed odds', async () => {
  const ctoons = await mkCtoons(150)
  const pack = await mkPack(ctoons.slice(0, 1), [100])
  const rarities = (p) => [{ rarity: 'Common', count: 1, probabilityPercent: 100 }, { rarity: 'Rare', count: 1, probabilityPercent: p }]
  const options = ctoons.map(c => ({ ctoonId: c.id }))

  assert.equal(await save(pack.id, rarities(12.34), options, { autoBalanceOdds: true }), 200)
  const saved = await odds(pack.id)
  assert.equal(sumOdds(Object.values(saved.weights)), 100)
  // 10000 cents / 150 = 66 cents each with 100 left over — 100 options get the extra cent (0.67),
  // the other 50 don't (0.66). Which specific cToon lands in which group isn't meaningful (it
  // depends on PackCtoonOption row id order, not cToon identity), only the overall split is.
  const counts = Object.values(saved.weights).reduce((m, w) => { m[w] = (m[w] || 0) + 1; return m }, {})
  assert.deepEqual(counts, { 0.67: 100, 0.66: 50 })
  assert.ok(saved.rarity.includes(12.34))

  assert.equal(await save(pack.id, rarities(0.001), options), 400)
})

run('a sold-out cToon\'s odds move to the others, to 2 places, with nothing lost', async () => {
  const [last, ...rest] = [await mkCtoon(prisma, { quantity: 1 }), ...await mkCtoons(3)]
  const pack = await mkPack([last, ...rest], [10, 30, 30, 30], 100, { autoBalanceOdds: true })
  const owner = await mkUser(prisma)
  const up = await mkUserPack(prisma, owner.id, { packId: pack.id })
  // Its only copy is already gone, so opening the pack drops it from the pool.
  await mkUserCtoon(prisma, owner.id, last.id)
  const { openUserPack } = await import('../server/utils/openUserPack.js')
  await openUserPack({ db: prisma, mintQueue, userId: owner.id, userPackId: up.id })

  const { weights } = await odds(pack.id)
  assert.ok(!(last.id in weights))
  // `rest` are all unlimited (fresh) too, so they split the rarity evenly regardless of their
  // pre-sellout weights — see packOddsBalance.js's own remaining-fraction algorithm.
  assert.deepEqual(Object.values(weights).sort(), [33.33, 33.33, 33.34])
})

run('a cToon with less supply left gets proportionally less weight, so it paces toward zero alongside a bigger one', async () => {
  const low = await mkCtoon(prisma, { quantity: 100 })
  const high = await mkCtoon(prisma, { quantity: 1000 })
  const owner = await mkUser(prisma)
  // 80 of the low-quantity cToon's 100 are already gone (20% left); none of the high one's 1000.
  await Promise.all(Array.from({ length: 80 }, () => mkUserCtoon(prisma, owner.id, low.id)))
  const pack = await mkPack([low, high], [50, 50])

  assert.equal(await save(pack.id,
    [{ rarity: 'Common', count: 1, probabilityPercent: 100 }],
    [{ ctoonId: low.id }, { ctoonId: high.id }],
    { autoBalanceOdds: true }), 200)

  const { weights } = await odds(pack.id)
  // low: 20/100 = 0.2 remaining fraction; high: 1000/1000 = 1.0 — shares are 0.2 : 1.0, i.e. 1 : 5.
  assert.equal(weights[low.id], 16.67)
  assert.equal(weights[high.id], 83.33)
})

run('autoBalanceOdds: false stores the admin\'s own submitted weights instead of recomputing them', async () => {
  const ctoons = await mkCtoons(2) // both unlimited — auto mode would split these 50/50
  const pack = await mkPack(ctoons, [1, 1])

  assert.equal(await save(pack.id,
    [{ rarity: 'Common', count: 2, probabilityPercent: 100 }],
    ctoons.map((c, i) => ({ ctoonId: c.id, weight: i === 0 ? 70 : 30 })),
    { autoBalanceOdds: false }), 200)

  const { weights } = await odds(pack.id)
  assert.deepEqual(weights, { [ctoons[0].id]: 70, [ctoons[1].id]: 30 })

  const saved = await prisma.pack.findUnique({ where: { id: pack.id }, select: { autoBalanceOdds: true } })
  assert.equal(saved.autoBalanceOdds, false)
})

run('autoBalanceOdds: false rejects a weight outside the valid 0.01-100 range', async () => {
  const ctoons = await mkCtoons(2)
  const pack = await mkPack(ctoons, [1, 1])

  assert.equal(await save(pack.id,
    [{ rarity: 'Common', count: 2, probabilityPercent: 100 }],
    [{ ctoonId: ctoons[0].id, weight: 0 }, { ctoonId: ctoons[1].id, weight: 30 }],
    { autoBalanceOdds: false }), 400)
})

run('autoBalanceOdds: false does not require weights to sum to 100 per rarity (server has never enforced that)', async () => {
  const ctoons = await mkCtoons(2)
  const pack = await mkPack(ctoons, [1, 1])

  assert.equal(await save(pack.id,
    [{ rarity: 'Common', count: 2, probabilityPercent: 100 }],
    ctoons.map(c => ({ ctoonId: c.id, weight: 10 })), // sums to 20, not 100
    { autoBalanceOdds: false }), 200)

  const { weights } = await odds(pack.id)
  assert.deepEqual(Object.values(weights), [10, 10])
})
