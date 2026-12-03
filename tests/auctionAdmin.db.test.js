// Admin "Auctions Administration": cancelling a live auction must end it with no sale — nobody charged, every
// bidder's held points released, the cToon still the seller's and tradeable again — and the two lists must show
// the right auctions. Runs the real endpoints and the real settlement against a real Postgres.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, startApi, mkUser, mkCtoon, mkUserCtoon, ownerOf, pointsOf } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, settleAuction

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ settleAuction } = await import('../server/utils/auctionSettle.js'))
  const h = async (p) => (await import(p)).default
  api = await startApi([
    { method: 'get', path: '/api/admin/auction-administration', handler: await h('../server/api/admin/auction-administration/index.get.js') },
    { method: 'post', path: '/api/admin/auction-administration/:id/cancel', handler: await h('../server/api/admin/auction-administration/[id]/cancel.post.js') }
  ])
})
after(async () => { await api?.close() })

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

async function mkAdmin() {
  const u = await mkUser(prisma)
  return prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
}

/** A seller's cToon in an auction. `lead` (points) gives it one bidder holding that many points, with an auto-bid. */
async function mkAuction({ lead = 0, endAt = new Date(Date.now() + HOUR), status = 'ACTIVE', name } = {}) {
  const seller = await mkUser(prisma, { points: 500 })
  const ctoon = await mkCtoon(prisma, name ? { name } : {})
  const card = await mkUserCtoon(prisma, seller.id, ctoon.id, { isTradeable: status !== 'ACTIVE' })
  const auction = await prisma.auction.create({
    data: { userCtoonId: card.id, initialBet: 10, duration: 1, endAt, creatorId: seller.id, status }
  })
  let bidder = null
  if (lead) {
    bidder = await mkUser(prisma, { points: 1000 })
    await prisma.bid.create({ data: { auctionId: auction.id, userId: bidder.id, amount: lead } })
    await prisma.lockedPoints.create({
      data: { userId: bidder.id, amount: lead, reason: 'AUCTION_BID', status: 'ACTIVE', contextType: 'AUCTION', contextId: auction.id }
    })
    await prisma.auctionAutoBid.create({ data: { auctionId: auction.id, userId: bidder.id, maxAmount: lead * 2 } })
    await prisma.auction.update({ where: { id: auction.id }, data: { highestBid: lead, highestBidderId: bidder.id } })
  }
  return { seller, ctoon, card, auction, bidder }
}
const cancel = (admin, id, reason) => api.call('post', `/api/admin/auction-administration/${id}/cancel`, { userId: admin.id, body: { reason } })
const list = (admin, query) => api.call('get', `/api/admin/auction-administration?${new URLSearchParams(query)}`, { userId: admin.id })

run('cancelling a live auction releases the bidder, keeps the cToon with the seller and charges nobody', async () => {
  const admin = await mkAdmin()
  const { seller, card, auction, bidder } = await mkAuction({ lead: 200 })

  const res = await cancel(admin, auction.id, '  listed by mistake  ')
  assert.equal(res.status, 200)
  assert.equal(res.body.releasedHolds, 1)
  assert.equal(res.body.autoBidsStopped, 1)
  assert.equal(res.body.bidCount, 1)

  const row = await prisma.auction.findUnique({ where: { id: auction.id } })
  assert.equal(row.status, 'CANCELLED')
  assert.equal(row.winnerId, null)
  assert.equal(await ownerOf(prisma, card.id), seller.id)
  assert.equal((await prisma.userCtoon.findUnique({ where: { id: card.id } })).isTradeable, true)
  assert.equal(await pointsOf(prisma, bidder.id), 1000, 'the bidder is not charged')
  assert.equal(await pointsOf(prisma, seller.id), 500, 'the seller is not paid')
  const locks = await prisma.lockedPoints.findMany({ where: { contextType: 'AUCTION', contextId: auction.id } })
  assert.deepEqual(locks.map(l => l.status), ['RELEASED'])
  assert.equal((await prisma.auctionAutoBid.findFirst({ where: { auctionId: auction.id } })).isActive, false)
  assert.equal(await prisma.bid.count({ where: { auctionId: auction.id } }), 1, 'bids stay as history')

  const log = await prisma.adminChangeLog.findFirst({ where: { key: `cancel:${auction.id}` } })
  assert.equal(log.userId, admin.id)
  assert.equal(log.targetUserId, seller.id)
  assert.equal(JSON.parse(log.newValue).reason, 'listed by mistake')
})

run('a cancelled auction is never settled, even once its end time passes', async () => {
  const admin = await mkAdmin()
  const { seller, card, auction, bidder } = await mkAuction({ lead: 300 })
  assert.equal((await cancel(admin, auction.id)).status, 200)
  await prisma.auction.update({ where: { id: auction.id }, data: { endAt: new Date(Date.now() - HOUR) } })

  const settled = await settleAuction(auction.id, {
    db: prisma,
    scheduleAuctionClose: async () => { throw new Error('must not reschedule') },
    notifyAuctionWon: async () => { throw new Error('must not notify') }
  })
  assert.equal(settled, null)
  assert.equal(await ownerOf(prisma, card.id), seller.id)
  assert.equal(await pointsOf(prisma, bidder.id), 1000)
  assert.equal((await prisma.auction.findUnique({ where: { id: auction.id } })).status, 'CANCELLED')
})

run('only a live auction can be cancelled, and only by an admin', async () => {
  const admin = await mkAdmin()
  const player = await mkUser(prisma)
  const live = await mkAuction()
  const closed = await mkAuction({ status: 'CLOSED', endAt: new Date(Date.now() - HOUR) })

  assert.equal((await cancel(player, live.auction.id)).status, 403)
  assert.equal((await api.call('post', `/api/admin/auction-administration/${live.auction.id}/cancel`)).status, 401)
  assert.equal((await prisma.auction.findUnique({ where: { id: live.auction.id } })).status, 'ACTIVE')

  assert.equal((await cancel(admin, closed.auction.id)).status, 409)
  assert.equal((await prisma.auction.findUnique({ where: { id: closed.auction.id } })).status, 'CLOSED')
  assert.equal((await cancel(admin, '00000000-0000-0000-0000-000000000000')).status, 404)

  assert.equal((await cancel(admin, live.auction.id)).status, 200)
  assert.equal((await cancel(admin, live.auction.id)).status, 409, 'a second cancel is refused')
  assert.equal(await prisma.adminChangeLog.count({ where: { key: `cancel:${live.auction.id}` } }), 1)
})

run('two cancels at once: exactly one succeeds', async () => {
  const admin = await mkAdmin()
  const { auction } = await mkAuction({ lead: 50 })
  const results = await Promise.all([cancel(admin, auction.id), cancel(admin, auction.id)])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
})

run('the current tab lists live auctions; the completed tab lists ended and cancelled ones', async () => {
  const admin = await mkAdmin()
  const name = `AdminList ${Math.random().toString(36).slice(2, 10)}`
  const live = await mkAuction({ name, lead: 75 })
  const toCancel = await mkAuction({ name })
  const closed = await mkAuction({ name, status: 'CLOSED', endAt: new Date(Date.now() - 2 * DAY) })
  await cancel(admin, toCancel.auction.id, 'duplicate listing')

  const current = await list(admin, { tab: 'current', search: name })
  assert.equal(current.status, 200)
  assert.deepEqual(current.body.items.map(i => i.id), [live.auction.id])
  const row = current.body.items[0]
  assert.equal(row.item.name, name)
  assert.equal(row.bidCount, 1)
  assert.equal(row.highestBid, 75)
  assert.equal(row.highestBidder.id, live.bidder.id)
  assert.equal(row.seller.id, live.seller.id)

  const completed = await list(admin, { tab: 'completed', search: name })
  assert.deepEqual(completed.body.items.map(i => i.id).sort(), [toCancel.auction.id, closed.auction.id].sort())
  const cancelled = completed.body.items.find(i => i.id === toCancel.auction.id)
  assert.equal(cancelled.status, 'CANCELLED')
  assert.equal(cancelled.cancel.by, admin.username)
  assert.equal(cancelled.cancel.reason, 'duplicate listing')
  assert.ok(cancelled.cancel.at)

  // Searching by seller works too.
  const bySeller = await list(admin, { tab: 'current', search: live.seller.username })
  assert.deepEqual(bySeller.body.items.map(i => i.id), [live.auction.id])

  const player = await mkUser(prisma)
  assert.equal((await list(player, { tab: 'current' })).status, 403)
})

run('completed auctions default to the last 30 days and can be extended to one year, no further', async () => {
  const admin = await mkAdmin()
  const name = `AdminRange ${Math.random().toString(36).slice(2, 10)}`
  const ago = (d) => new Date(Date.now() - d * DAY)
  const recent = await mkAuction({ name, status: 'CLOSED', endAt: ago(10) })
  const older = await mkAuction({ name, status: 'CLOSED', endAt: ago(40) })
  const lastYear = await mkAuction({ name, status: 'CLOSED', endAt: ago(300) })
  await mkAuction({ name, status: 'CLOSED', endAt: ago(400) })
  const ids = async (query) => (await list(admin, { tab: 'completed', search: name, ...query })).body.items.map(i => i.id)

  assert.deepEqual(await ids({}), [recent.auction.id])
  assert.deepEqual(await ids({ days: 90 }), [recent.auction.id, older.auction.id], 'newest first')
  assert.deepEqual(await ids({ days: 365 }), [recent.auction.id, older.auction.id, lastYear.auction.id])
  assert.deepEqual(await ids({ days: 5000 }), [recent.auction.id, older.auction.id, lastYear.auction.id], 'capped at a year')
  assert.deepEqual(await ids({ days: 'junk' }), [recent.auction.id])
})
