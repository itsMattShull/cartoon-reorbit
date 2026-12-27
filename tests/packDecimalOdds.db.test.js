// Pack odds have 2 decimal places: the Edit page's save must keep them (and leave whole-number odds as they were),
// and opening a pack must hand a sold-out cToon's odds to the others without losing any.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, mkUserPack, startApi } from './helpers/dbKit.js'
import { splitOdds, sumOdds } from '../utils/packOdds.js'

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
const mkPack = (ctoons, weights, probabilityPercent = 100) => prisma.pack.create({
  data: {
    name: 'Odds pack',
    inCmart: true,
    rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent }] },
    ctoonOptions: { create: ctoons.map((c, i) => ({ ctoonId: c.id, weight: weights[i] })) }
  }
})
const odds = async (packId) => {
  const pack = await prisma.pack.findUnique({ where: { id: packId }, include: { rarityConfigs: true, ctoonOptions: true } })
  return {
    rarity: pack.rarityConfigs.map(r => r.probabilityPercent),
    weights: Object.fromEntries(pack.ctoonOptions.map(o => [o.ctoonId, o.weight]))
  }
}
async function save(packId, rarityConfigs, ctoonOptions) {
  const form = new FormData()
  form.append('meta', JSON.stringify({ name: 'Odds pack', price: 1, rarityConfigs, ctoonOptions }))
  const res = await fetch(`${api.base}/api/admin/packs/${packId}`, {
    method: 'PATCH', body: form, headers: { cookie: `testUser=${admin.id}` }
  })
  return res.status
}

run('saving an existing pack unchanged leaves its whole-number odds exactly as they were', async () => {
  const ctoons = await mkCtoons(3)
  const pack = await mkPack(ctoons, [70, 29, 1])
  const before_ = await odds(pack.id)
  assert.equal(await save(pack.id,
    [{ rarity: 'Common', count: 1, probabilityPercent: 100 }],
    ctoons.map(c => ({ ctoonId: c.id, weight: before_.weights[c.id] }))), 200)
  assert.deepEqual(await odds(pack.id), before_)
})

run('saves 150 cToons of one rarity with 2-decimal odds, and refuses odds below 0.01', async () => {
  const ctoons = await mkCtoons(150)
  const pack = await mkPack(ctoons.slice(0, 1), [100])
  const weights = splitOdds(100, ctoons.length)
  const rarities = (p) => [{ rarity: 'Common', count: 1, probabilityPercent: 100 }, { rarity: 'Rare', count: 1, probabilityPercent: p }]
  const options = ctoons.map((c, i) => ({ ctoonId: c.id, weight: weights[i] }))

  assert.equal(await save(pack.id, rarities(12.34), options), 200)
  const saved = await odds(pack.id)
  assert.equal(sumOdds(Object.values(saved.weights)), 100)
  assert.equal(saved.weights[ctoons[0].id], 0.67)
  assert.ok(saved.rarity.includes(12.34))

  assert.equal(await save(pack.id, rarities(0.001), options), 400)
  assert.equal(await save(pack.id, rarities(5), [{ ctoonId: ctoons[0].id, weight: 0 }]), 400)
})

run('a sold-out cToon\'s odds move to the others, to 2 places, with nothing lost', async () => {
  const [last, ...rest] = [await mkCtoon(prisma, { quantity: 1 }), ...await mkCtoons(3)]
  const pack = await mkPack([last, ...rest], [10, 30, 30, 30])
  const owner = await mkUser(prisma)
  const up = await mkUserPack(prisma, owner.id, { packId: pack.id })
  // Its only copy is already gone, so opening the pack drops it from the pool.
  await mkUserCtoon(prisma, owner.id, last.id)
  const { openUserPack } = await import('../server/utils/openUserPack.js')
  await openUserPack({ db: prisma, mintQueue, userId: owner.id, userPackId: up.id })

  const { weights } = await odds(pack.id)
  assert.ok(!(last.id in weights))
  assert.deepEqual(Object.values(weights).sort(), [33.33, 33.33, 33.34])
})
