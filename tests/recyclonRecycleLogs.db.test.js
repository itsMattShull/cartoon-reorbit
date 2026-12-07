// Real-Postgres coverage for the admin "Recyclon Recycle Logs" panel added to the ReOrbit
// Recyclon admin area: total-recycled + most-commonly-recycled-cToon metrics
// (server/api/admin/recyclon-logs-summary.get.js) and the filterable, paginated per-player
// recycle history (server/api/admin/recyclon-logs.get.js), both admin-gated.
//
// RecyclonRecycle is a permanent audit log (see its own schema comment) that this shared test
// database accumulates across every other recyclon test file's run — the summary's totalRecycled
// count and groupBy are both unscoped, so (mirroring tests/czoneRecyclonView.db.test.js's own
// documented reason for doing the same) this file wipes the table in before() to make its own
// fixtures the only rows these assertions can see.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  await prisma.recyclonRecycle.deleteMany({})
  const summary = (await import('../server/api/admin/recyclon-logs-summary.get.js')).default
  const logs = (await import('../server/api/admin/recyclon-logs.get.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/recyclon-logs-summary', handler: summary },
    { method: 'get', path: '/api/admin/recyclon-logs', handler: logs }
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p).then(u => p.user.update({ where: { id: u.id }, data: { isAdmin: true } }))

async function mkRecycle({ userId, ctoonId, recycledAt }) {
  const ctoon = ctoonId || (await mkCtoon(prisma)).id
  const uc = await mkUserCtoon(prisma, userId, ctoon)
  const row = await prisma.recyclonRecycle.create({
    data: { userId, ctoonId: ctoon, userCtoonId: uc.id, mintNumber: uc.mintNumber, ...(recycledAt ? { recycledAt } : {}) }
  })
  return { ...row, ctoonId: ctoon }
}

run('both endpoints are admin-only', async () => {
  const user = await mkUser(prisma)
  const s = await api.call('get', '/api/admin/recyclon-logs-summary', { userId: user.id })
  assert.equal(s.status, 403)
  const l = await api.call('get', '/api/admin/recyclon-logs', { userId: user.id })
  assert.equal(l.status, 403)
})

run('summary reports the total recycled count and the most commonly recycled cToons, ranked by count', async () => {
  const admin = await mkAdmin(prisma)
  const alice = await mkUser(prisma)
  const bob = await mkUser(prisma)
  const popular = await mkCtoon(prisma, { name: 'Popular Toon', rarity: 'Rare' })
  const rare = await mkCtoon(prisma, { name: 'Rare Toon', rarity: 'Common' })

  await mkRecycle({ userId: alice.id, ctoonId: popular.id })
  await mkRecycle({ userId: bob.id, ctoonId: popular.id })
  await mkRecycle({ userId: alice.id, ctoonId: popular.id })
  await mkRecycle({ userId: bob.id, ctoonId: rare.id })

  const res = await api.call('get', '/api/admin/recyclon-logs-summary', { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.totalRecycled, 4)
  assert.equal(res.body.topCtoons[0].ctoonId, popular.id)
  assert.equal(res.body.topCtoons[0].count, 3)
  assert.equal(res.body.topCtoons[0].name, 'Popular Toon')
  assert.equal(res.body.topCtoons[1].ctoonId, rare.id)
  assert.equal(res.body.topCtoons[1].count, 1)
})

run('logs list is paginated and ordered most-recent first', async () => {
  const admin = await mkAdmin(prisma)
  const user = await mkUser(prisma)
  const old = await mkRecycle({ userId: user.id, recycledAt: new Date('2020-01-01') })
  const recent = await mkRecycle({ userId: user.id, recycledAt: new Date('2024-01-01') })

  // Scoped to this test's own user — other tests in this file add their own rows, so the
  // unscoped `total` isn't exclusively this test's.
  const res = await api.call('get', `/api/admin/recyclon-logs?limit=1&page=1&username=${user.username}`, { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.total, 2)
  assert.equal(res.body.items.length, 1)
  assert.equal(res.body.items[0].id, recent.id)

  const page2 = await api.call('get', `/api/admin/recyclon-logs?limit=1&page=2&username=${user.username}`, { userId: admin.id })
  assert.equal(page2.body.items[0].id, old.id)
})

run('logs list filters by username, cToon name, mint number and date range', async () => {
  const admin = await mkAdmin(prisma)
  const alice = await mkUser(prisma, { username: `alice_${Date.now()}` })
  const bob = await mkUser(prisma, { username: `bob_${Date.now()}` })
  const named = await mkCtoon(prisma, { name: `Findable ${Date.now()}` })
  const aliceRow = await mkRecycle({ userId: alice.id, ctoonId: named.id, recycledAt: new Date('2022-06-15') })
  await mkRecycle({ userId: bob.id, recycledAt: new Date('2022-06-15') })

  const byUser = await api.call('get', `/api/admin/recyclon-logs?username=${alice.username}`, { userId: admin.id })
  assert.deepEqual(byUser.body.items.map(i => i.id), [aliceRow.id])

  const byCtoon = await api.call('get', `/api/admin/recyclon-logs?ctoonName=${encodeURIComponent(named.name)}`, { userId: admin.id })
  assert.deepEqual(byCtoon.body.items.map(i => i.id), [aliceRow.id])

  const byMint = await api.call('get', `/api/admin/recyclon-logs?mintNumber=${aliceRow.mintNumber}`, { userId: admin.id })
  assert.deepEqual(byMint.body.items.map(i => i.id), [aliceRow.id])

  const byDate = await api.call('get', '/api/admin/recyclon-logs?from=2022-06-01&to=2022-06-30', { userId: admin.id })
  assert.equal(byDate.body.total, 2)
  const outOfRange = await api.call('get', '/api/admin/recyclon-logs?from=2023-01-01&to=2023-01-31', { userId: admin.id })
  assert.equal(outOfRange.body.total, 0)
})

run('each log row includes the recycling user and the cToon\'s name/rarity/image', async () => {
  const admin = await mkAdmin(prisma)
  const user = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { name: 'Detail Toon', rarity: 'Legendary', assetPath: '/ctoons/detail.png' })
  const row = await mkRecycle({ userId: user.id, ctoonId: ctoon.id })

  const res = await api.call('get', '/api/admin/recyclon-logs', { userId: admin.id })
  const found = res.body.items.find(i => i.id === row.id)
  assert.equal(found.user.username, user.username)
  assert.equal(found.ctoon.name, 'Detail Toon')
  assert.equal(found.ctoon.rarity, 'Legendary')
  assert.equal(found.ctoon.assetPath, '/ctoons/detail.png')
  assert.equal(found.mintNumber, row.mintNumber)
})
