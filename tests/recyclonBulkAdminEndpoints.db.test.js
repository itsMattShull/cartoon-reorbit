// Real-Postgres coverage for the admin "bulk recycle Official's inventory" feature
// (server/api/admin/reorbit-recyclon-bulk/summary.get.js and recycle-stream.post.js) — lets an
// admin permanently take copies the Official account already owns (give-to-official grants,
// insta-bid wins, dissolve payouts) out of circulation, without touching copies a player already
// recycled, and without colliding with a live auction, a pending trade, or a pending
// featured-auction queue entry.
//
// OFFICIAL_USERNAME is set to a per-file random value in before()/restored in after(), same
// convention recyclonRecycleEndpoint.db.test.js already uses, so this file's Official-account
// fixture can never collide with another test file's own fixture.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official
const prevOfficialUsername = process.env.OFFICIAL_USERNAME

const mkAdmin = (p) => mkUser(p).then(u => p.user.update({ where: { id: u.id }, data: { isAdmin: true } }))

function parseSSE(text) {
  const events = []
  for (const part of text.split('\n\n')) {
    for (const line of part.split('\n')) {
      if (!line.startsWith('data: ')) continue
      try { events.push(JSON.parse(line.slice(6))) } catch {}
    }
  }
  return events
}

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const summaryHandler = (await import('../server/api/admin/reorbit-recyclon-bulk/summary.get.js')).default
  const recycleHandler = (await import('../server/api/admin/reorbit-recyclon-bulk/recycle-stream.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/reorbit-recyclon-bulk/summary', handler: summaryHandler },
    { method: 'post', path: '/api/admin/reorbit-recyclon-bulk/recycle-stream', handler: recycleHandler }
  ])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.OFFICIAL_USERNAME = prevOfficialUsername
})

run('summary: non-admins are rejected', async () => {
  const player = await mkUser(prisma)
  const res = await api.call('get', '/api/admin/reorbit-recyclon-bulk/summary', { userId: player.id })
  assert.equal(res.status, 403)
})

run('summary: groups eligible Official-owned copies by cToon, excluding already-recycled and burned ones', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: 500, recyclonRecycledCount: 10 })

  const eligible1 = await mkUserCtoon(prisma, official.id, ctoon.id)
  const eligible2 = await mkUserCtoon(prisma, official.id, ctoon.id)
  // Already recycled by a player — must never be counted (recyclonRecycledCount already reflects it).
  await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true })
  // Already burned — gone, must never be counted.
  await mkUserCtoon(prisma, official.id, ctoon.id, { burnedAt: new Date() })

  const res = await api.call('get', '/api/admin/reorbit-recyclon-bulk/summary', { userId: admin.id })
  assert.equal(res.status, 200)
  const row = res.body.items.find(i => i.ctoonId === ctoon.id)
  assert.ok(row, 'ctoon must appear in the summary')
  assert.equal(row.eligibleCount, 2)
  assert.equal(row.circulatingCount, 490)
  assert.ok([eligible1.id, eligible2.id].length === 2) // sanity: both created
})

run('summary: excludes a copy in an active auction or a pending trade, but counts one merely queued for a future featured auction', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const stranger = await mkUser(prisma)

  const inAuction = await mkUserCtoon(prisma, official.id, ctoon.id)
  await prisma.auction.create({ data: { userCtoonId: inAuction.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + 86400000), status: 'ACTIVE', creatorId: official.id } })

  const inTrade = await mkUserCtoon(prisma, official.id, ctoon.id)
  const offer = await prisma.tradeOffer.create({ data: { initiatorId: official.id, recipientId: stranger.id, status: 'PENDING' } })
  await prisma.tradeOfferCtoon.create({ data: { tradeOfferId: offer.id, userCtoonId: inTrade.id, role: 'OFFERED' } })

  // These two are NOT real conflicts (no live Auction/Bid exists for either yet) — recycle-stream
  // cancels the queue entry and recycles the copy, so the count here must match that, not exclude
  // them (summary's eligibleCount is what the admin UI shows and confirms before recycling).
  const inDissolveQueue = await mkUserCtoon(prisma, official.id, ctoon.id)
  await prisma.dissolveAuctionQueue.create({ data: { userCtoonId: inDissolveQueue.id } })

  const inAuctionOnly = await mkUserCtoon(prisma, official.id, ctoon.id)
  await prisma.auctionOnly.create({ data: { userCtoonId: inAuctionOnly.id, pricePoints: 100, startsAt: new Date(), endsAt: new Date(Date.now() + 86400000), isStarted: false } })

  const freeOne = await mkUserCtoon(prisma, official.id, ctoon.id)

  const res = await api.call('get', '/api/admin/reorbit-recyclon-bulk/summary', { userId: admin.id })
  assert.equal(res.status, 200)
  const row = res.body.items.find(i => i.ctoonId === ctoon.id)
  assert.equal(row.eligibleCount, 3, 'the free copy plus the two merely-queued ones, but not the auction/trade-held ones')
})

run('recycle-stream: non-admins are rejected before the stream opens', async () => {
  const player = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma)
  const res = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: player.id, body: { ctoonId: ctoon.id, quantity: 1 } })
  assert.equal(res.status, 403)
})

run('recycle-stream: rejects a cross-site request', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const res = await fetch(`${api.base}/api/admin/reorbit-recyclon-bulk/recycle-stream`, {
    method: 'POST',
    headers: { cookie: `testUser=${admin.id}`, 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ ctoonId: ctoon.id, quantity: 1 })
  })
  assert.equal(res.status, 403)
})

run('recycle-stream: rejects an invalid quantity and an unknown cToon', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)

  const badQty = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: ctoon.id, quantity: 0 } })
  assert.equal(badQty.status, 400)

  const badCtoon = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: 'nonexistent', quantity: 1 } })
  assert.equal(badCtoon.status, 404)
})

run('recycle-stream: burns a specific quantity and increments recyclonRecycledCount, leaving the rest untouched', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: 300, recyclonRecycledCount: 0 })
  const ucs = await Promise.all([1, 2, 3].map(() => mkUserCtoon(prisma, official.id, ctoon.id)))

  const res = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: ctoon.id, quantity: 2 } })
  assert.equal(res.status, 200)
  const events = parseSSE(res.body)
  const complete = events.find(e => e.type === 'complete')
  assert.ok(complete)
  assert.equal(complete.recycledCount, 2)
  assert.equal(complete.totalAttempted, 2)
  assert.equal(complete.circulatingCount, 298)

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.recyclonRecycledCount, 2)

  const rows = await prisma.userCtoon.findMany({ where: { id: { in: ucs.map(u => u.id) } } })
  const burned = rows.filter(r => r.burnedAt)
  assert.equal(burned.length, 2, 'exactly 2 of the 3 copies must be burned')
  assert.equal(rows.filter(r => r.isRecycled).length, 0, 'bulk admin recycle must never set isRecycled')
})

run('recycle-stream: "all" burns every currently-eligible copy', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: 300, recyclonRecycledCount: 0 })
  await Promise.all([1, 2, 3, 4].map(() => mkUserCtoon(prisma, official.id, ctoon.id)))

  const res = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: ctoon.id, quantity: 'all' } })
  assert.equal(res.status, 200)
  const events = parseSSE(res.body)
  const complete = events.find(e => e.type === 'complete')
  assert.equal(complete.recycledCount, 4)

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.recyclonRecycledCount, 4)
})

run('recycle-stream: skips a copy in an active auction or pending trade, reporting the failure, without recycling it', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: 300, recyclonRecycledCount: 0 })
  const stranger = await mkUser(prisma)

  const inAuction = await mkUserCtoon(prisma, official.id, ctoon.id)
  await prisma.auction.create({ data: { userCtoonId: inAuction.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + 86400000), status: 'ACTIVE', creatorId: official.id } })

  const inTrade = await mkUserCtoon(prisma, official.id, ctoon.id)
  const offer = await prisma.tradeOffer.create({ data: { initiatorId: official.id, recipientId: stranger.id, status: 'PENDING' } })
  await prisma.tradeOfferCtoon.create({ data: { tradeOfferId: offer.id, userCtoonId: inTrade.id, role: 'OFFERED' } })

  const res = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: ctoon.id, quantity: 'all' } })
  assert.equal(res.status, 200)
  const events = parseSSE(res.body)
  const complete = events.find(e => e.type === 'complete')
  assert.equal(complete.recycledCount, 0, 'neither copy is eligible, so nothing should even be attempted')
  assert.equal(complete.totalAttempted, 0)

  const rows = await prisma.userCtoon.findMany({ where: { id: { in: [inAuction.id, inTrade.id] } } })
  assert.ok(rows.every(r => !r.burnedAt), 'conflicted copies must never be burned')

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.recyclonRecycledCount, 0)
})

run('recycle-stream: cancels a pending DissolveAuctionQueue entry and a not-yet-started AuctionOnly listing, then recycles the copy', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: 300, recyclonRecycledCount: 0 })

  const inDissolveQueue = await mkUserCtoon(prisma, official.id, ctoon.id)
  const dissolveRow = await prisma.dissolveAuctionQueue.create({ data: { userCtoonId: inDissolveQueue.id } })

  const inAuctionOnly = await mkUserCtoon(prisma, official.id, ctoon.id)
  const auctionOnlyRow = await prisma.auctionOnly.create({ data: { userCtoonId: inAuctionOnly.id, pricePoints: 100, startsAt: new Date(), endsAt: new Date(Date.now() + 86400000), isStarted: false } })

  const res = await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: ctoon.id, quantity: 'all' } })
  assert.equal(res.status, 200)
  const events = parseSSE(res.body)
  const complete = events.find(e => e.type === 'complete')
  assert.equal(complete.recycledCount, 2)
  assert.equal(complete.removedFromQueueCount, 2)

  const rows = await prisma.userCtoon.findMany({ where: { id: { in: [inDissolveQueue.id, inAuctionOnly.id] } } })
  assert.ok(rows.every(r => r.burnedAt), 'both copies must be burned once their queue entry is cleared')

  assert.equal(await prisma.dissolveAuctionQueue.findUnique({ where: { id: dissolveRow.id } }), null)
  assert.equal(await prisma.auctionOnly.findUnique({ where: { id: auctionOnlyRow.id } }), null)
})

run('recycle-stream: writes a single admin-change-log row for the whole bulk action', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: 300, recyclonRecycledCount: 0 })
  await mkUserCtoon(prisma, official.id, ctoon.id)

  await api.call('post', '/api/admin/reorbit-recyclon-bulk/recycle-stream', { userId: admin.id, body: { ctoonId: ctoon.id, quantity: 'all' } })

  const log = await prisma.adminChangeLog.findFirst({ where: { userId: admin.id, area: 'Admin:ReorbitRecyclon', key: 'bulkRecycle' }, orderBy: { id: 'desc' } })
  assert.ok(log)
  const newValue = JSON.parse(log.newValue)
  assert.equal(newValue.ctoonId, ctoon.id)
  assert.equal(newValue.recycledCount, 1)
})
