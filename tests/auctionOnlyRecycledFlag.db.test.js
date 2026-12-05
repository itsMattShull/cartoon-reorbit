// Real-Postgres coverage for Henry Orbit's Recyclon interaction with admin "featured auction"
// scheduling (server/api/admin/auction-only/index.post.js):
//   - isRecycled:true copies never enter the automated/bulk-by-count selection pool.
//   - an admin can still explicitly pick a specific recycled copy (ucIdIn) — and doing so takes
//     it out of the Recyclon (isRecycled/isFlushed reset to false) since it's circulating again.
//
// OFFICIAL_USERNAME is set to a per-file random value in before()/restored in after(), same
// convention recyclonBulkAdminEndpoints.db.test.js already uses.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official
const prevOfficialUsername = process.env.OFFICIAL_USERNAME

const mkAdmin = (p) => mkUser(p).then(u => p.user.update({ where: { id: u.id }, data: { isAdmin: true } }))

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const handler = (await import('../server/api/admin/auction-only/index.post.js')).default
  api = await startApi([{ method: 'post', path: '/api/admin/auction-only', handler }])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.OFFICIAL_USERNAME = prevOfficialUsername
})

const basePayload = (over = {}) => ({
  pricePoints: 100,
  startsAtUtc: new Date(Date.now() + 3600000).toISOString(),
  durationDays: 3,
  createCount: 1,
  ...over
})

run('automated selection (no explicit pick) never offers a recycled copy — shortfall shows 0 available when the only copy is recycled', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true, isFlushed: true })

  const res = await api.call('post', '/api/admin/auction-only', {
    userId: admin.id,
    body: basePayload({ ctoonId: ctoon.id })
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.needsDecision, true)
  assert.equal(res.body.available, 0, 'the recycled copy must not count as available')
})

run('automated selection picks the non-recycled copy over a recycled one', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const recycled = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true, isFlushed: true })
  const free = await mkUserCtoon(prisma, official.id, ctoon.id)

  const res = await api.call('post', '/api/admin/auction-only', {
    userId: admin.id,
    body: basePayload({ ctoonId: ctoon.id, mintMode: 'availableOnly' })
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.count, 1)

  const rows = await prisma.auctionOnly.findMany({ where: { userCtoonId: { in: [recycled.id, free.id] } } })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].userCtoonId, free.id, 'must schedule the free copy, never the recycled one')

  const recycledAfter = await prisma.userCtoon.findUnique({ where: { id: recycled.id } })
  assert.equal(recycledAfter.isRecycled, true, 'untouched — never picked, never force-reset')
})

run('explicitly picking a recycled copy (ucIdIn) is allowed and resets isRecycled/isFlushed to false', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const recycled = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true, isFlushed: true })

  const res = await api.call('post', '/api/admin/auction-only', {
    userId: admin.id,
    body: basePayload({ userCtoonId: recycled.id })
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.needsDecision, undefined, 'the explicit pick must not trip the shortfall modal')
  assert.equal(res.body.count, 1)

  const row = await prisma.auctionOnly.findFirst({ where: { userCtoonId: recycled.id } })
  assert.ok(row, 'the AuctionOnly row must exist for the explicitly-picked copy')

  const after = await prisma.userCtoon.findUnique({ where: { id: recycled.id } })
  assert.equal(after.isRecycled, false, 'manually scheduling it takes it out of the Recyclon')
  assert.equal(after.isFlushed, false)
})

run('explicitly re-picking a copy already scheduled in another pending AuctionOnly row is rejected, not duplicated', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const alreadyScheduled = await mkUserCtoon(prisma, official.id, ctoon.id)
  await prisma.auctionOnly.create({
    data: {
      userCtoonId: alreadyScheduled.id,
      pricePoints: 50,
      startsAt: new Date(Date.now() + 3600000),
      endsAt: new Date(Date.now() + 7200000),
      isStarted: false
    }
  })

  const res = await api.call('post', '/api/admin/auction-only', {
    userId: admin.id,
    body: basePayload({ userCtoonId: alreadyScheduled.id })
  })
  assert.equal(res.status, 400, JSON.stringify(res.body))

  const rows = await prisma.auctionOnly.findMany({ where: { userCtoonId: alreadyScheduled.id } })
  assert.equal(rows.length, 1, 'must not create a second AuctionOnly row for the same copy')
})

run('explicitly picking a non-recycled copy leaves its flags alone', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const free = await mkUserCtoon(prisma, official.id, ctoon.id)

  const res = await api.call('post', '/api/admin/auction-only', {
    userId: admin.id,
    body: basePayload({ userCtoonId: free.id })
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))

  const after = await prisma.userCtoon.findUnique({ where: { id: free.id } })
  assert.equal(after.isRecycled, false)
  assert.equal(after.isFlushed, null)
})
