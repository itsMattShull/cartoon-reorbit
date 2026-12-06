// Admin "Auctions Administration": reversing a sold auction must put the cToon back with the seller and the winning
// bid back with the winner (the seller may go negative), exactly once, and only while the winner still simply holds
// that exact copy. Each sale here is made by the real settlement, then reversed through the real endpoints, against a
// real Postgres.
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
    { method: 'get', path: '/api/admin/auction-administration/:id/reverse', handler: await h('../server/api/admin/auction-administration/[id]/reverse.get.js') },
    { method: 'post', path: '/api/admin/auction-administration/:id/reverse', handler: await h('../server/api/admin/auction-administration/[id]/reverse.post.js') }
  ])
})
after(async () => { await api?.close() })

const HOUR = 3600 * 1000
const SELLER_START = 500
const WINNER_START = 1000

async function mkAdmin() {
  const u = await mkUser(prisma)
  return prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
}

/** An ended auction with one bid of `amount`, settled for real: the winner holds the cToon and has paid the seller. */
async function mkSoldAuction({ amount = 200, ctoon } = {}) {
  const seller = await mkUser(prisma, { points: SELLER_START })
  const winner = await mkUser(prisma, { points: WINNER_START })
  ctoon ??= await mkCtoon(prisma)
  const card = await mkUserCtoon(prisma, seller.id, ctoon.id, { isTradeable: false })
  const createdAt = new Date(Date.now() - 24 * HOUR)
  const auction = await prisma.auction.create({
    data: { userCtoonId: card.id, initialBet: 10, duration: 1, createdAt, endAt: new Date(Date.now() - 1000), creatorId: seller.id, highestBid: amount, highestBidderId: winner.id }
  })
  await prisma.bid.create({ data: { auctionId: auction.id, userId: winner.id, amount, createdAt: new Date(createdAt.getTime() + 60000) } })
  await prisma.lockedPoints.create({
    data: { userId: winner.id, amount, reason: 'AUCTION_BID', status: 'ACTIVE', contextType: 'AUCTION', contextId: auction.id }
  })
  const settled = await settleAuction(auction.id, { db: prisma, scheduleAuctionClose: async () => {}, notifyAuctionWon: async () => {} })
  assert.equal(settled.winnerId, winner.id, 'fixture: the auction sold')
  return { seller, winner, ctoon, card, auction }
}
const reverse = (admin, id, reason) => api.call('post', `/api/admin/auction-administration/${id}/reverse`, { userId: admin.id, body: { reason } })
const preview = (admin, id) => api.call('get', `/api/admin/auction-administration/${id}/reverse`, { userId: admin.id })

/** Asserts the sale still stands exactly as it settled: nothing moved, nothing recorded. */
async function assertUntouched({ seller, winner, card, auction }, amount = 200) {
  assert.equal(await pointsOf(prisma, seller.id), SELLER_START + amount)
  assert.equal(await pointsOf(prisma, winner.id), WINNER_START - amount)
  assert.equal(await prisma.auctionReversal.count({ where: { auctionId: auction.id } }), 0)
  assert.equal(await prisma.pointsLog.count({ where: { userId: { in: [seller.id, winner.id] }, method: 'Auction Reversal' } }), 0)
  assert.equal(await prisma.ctoonOwnerLog.count({ where: { userCtoonId: card.id, method: 'AUCTION_REVERSAL' } }), 0)
}

run('reversing a sale returns the cToon to the seller and the points to the winner', async () => {
  const admin = await mkAdmin()
  const sale = await mkSoldAuction({ amount: 200 })
  const { seller, winner, card, auction, ctoon } = sale
  assert.equal(await ownerOf(prisma, card.id), winner.id)
  assert.equal(await pointsOf(prisma, seller.id), 700)
  assert.equal(await pointsOf(prisma, winner.id), 800)
  // The winner put it on display and on their trade list.
  await prisma.userCtoon.update({ where: { id: card.id }, data: { inCzone: true } })

  const pre = await preview(admin, auction.id)
  assert.equal(pre.status, 200)
  assert.equal(pre.body.reversible, true)
  assert.equal(pre.body.amount, 200)
  assert.deepEqual([pre.body.seller.points, pre.body.seller.pointsAfter], [700, 500])
  assert.deepEqual([pre.body.winner.points, pre.body.winner.pointsAfter], [800, 1000])
  await assertUntouched(sale)

  const res = await reverse(admin, auction.id, 'won with a second account')
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.amount, 200)
  assert.equal(res.body.seller.pointsAfter, 500)
  assert.equal(res.body.winner.pointsAfter, 1000)

  const uc = await prisma.userCtoon.findUnique({ where: { id: card.id } })
  assert.equal(uc.userId, seller.id, 'the same copy is back with the seller')
  assert.equal(uc.mintNumber, card.mintNumber)
  assert.equal(uc.isTradeable, true)
  assert.equal(uc.inCzone, false)
  assert.equal(await pointsOf(prisma, seller.id), 500)
  assert.equal(await pointsOf(prisma, winner.id), 1000)

  const logs = await prisma.pointsLog.findMany({ where: { userId: { in: [seller.id, winner.id] }, method: 'Auction Reversal' } })
  assert.deepEqual(
    logs.map(l => [l.userId === seller.id ? 'seller' : 'winner', l.direction, l.points, l.total]).sort(),
    [['seller', 'decrease', 200, 500], ['winner', 'increase', 200, 1000]]
  )
  const owner = await prisma.ctoonOwnerLog.findFirst({ where: { userCtoonId: card.id, method: 'AUCTION_REVERSAL' } })
  assert.equal(owner.userId, seller.id)
  assert.equal(owner.counterpartyUserId, winner.id)

  const row = await prisma.auctionReversal.findUnique({ where: { auctionId: auction.id } })
  assert.equal(row.adminId, admin.id)
  assert.equal(row.amount, 200)
  assert.equal(row.reason, 'won with a second account')
  assert.deepEqual([row.sellerId, row.winnerId], [seller.id, winner.id])
  // The auction row stays as it closed; the reversal row is the record.
  const a = await prisma.auction.findUnique({ where: { id: auction.id } })
  assert.deepEqual([a.status, a.winnerId], ['CLOSED', winner.id])
  // It was this cToon's only sale, so there is no "last sold" price any more.
  const c = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.deepEqual([c.lastAuctionSoldPrice, c.lastAuctionSoldAt], [null, null])

  const list = await api.call('get', `/api/admin/auction-administration?tab=completed&search=${encodeURIComponent(seller.username)}`, { userId: admin.id })
  const listed = list.body.items.find(i => i.id === auction.id)
  assert.equal(listed.reversal.by, admin.username)
  assert.equal(listed.reversal.reason, 'won with a second account')
})

run('a seller who already spent the points goes negative', async () => {
  const admin = await mkAdmin()
  const { seller, winner, card, auction } = await mkSoldAuction({ amount: 300 })
  await prisma.userPoints.update({ where: { userId: seller.id }, data: { points: 50 } }) // spent 750 of the 800

  const pre = await preview(admin, auction.id)
  assert.equal(pre.body.reversible, true)
  assert.equal(pre.body.seller.pointsAfter, -250)

  const res = await reverse(admin, auction.id)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(await pointsOf(prisma, seller.id), -250)
  assert.equal(await pointsOf(prisma, winner.id), 1000)
  assert.equal(await ownerOf(prisma, card.id), seller.id)
})

run('a sale can only be reversed once, even if the cToon finds its way back to the winner', async () => {
  const admin = await mkAdmin()
  const { seller, winner, card, auction } = await mkSoldAuction()
  const both = await Promise.all([reverse(admin, auction.id), reverse(admin, auction.id)])
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409], 'two clicks at once: one reversal')
  assert.equal(await pointsOf(prisma, seller.id), 500)
  assert.equal(await pointsOf(prisma, winner.id), 1000)

  await prisma.userCtoon.update({ where: { id: card.id }, data: { userId: winner.id } })
  const again = await reverse(admin, auction.id)
  assert.equal(again.status, 409)
  assert.match(again.body.statusMessage, /already reversed/)
  assert.equal(await pointsOf(prisma, seller.id), 500)
  assert.equal(await pointsOf(prisma, winner.id), 1000)
  assert.equal(await prisma.auctionReversal.count({ where: { auctionId: auction.id } }), 1)
})

run('refused when the winner has relisted the cToon in another auction', async () => {
  const admin = await mkAdmin()
  const sale = await mkSoldAuction()
  await prisma.auction.create({
    data: { userCtoonId: sale.card.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + HOUR), creatorId: sale.winner.id }
  })
  const pre = await preview(admin, sale.auction.id)
  assert.equal(pre.body.reversible, false)
  assert.match(pre.body.blocker, /another auction/)
  const res = await reverse(admin, sale.auction.id)
  assert.equal(res.status, 409)
  assert.match(res.body.statusMessage, /another auction/)
  assert.equal(await ownerOf(prisma, sale.card.id), sale.winner.id)
  await assertUntouched(sale)
})

run('refused when the winner no longer has the cToon', async () => {
  const admin = await mkAdmin()
  const sale = await mkSoldAuction()
  const other = await mkUser(prisma)
  await prisma.userCtoon.update({ where: { id: sale.card.id }, data: { userId: other.id } })
  await prisma.ctoonOwnerLog.create({ data: { userId: other.id, ctoonId: sale.ctoon.id, userCtoonId: sale.card.id, method: 'TRADE', counterpartyUserId: sale.winner.id } })

  const res = await reverse(admin, sale.auction.id)
  assert.equal(res.status, 409)
  assert.match(res.body.statusMessage, new RegExp(`no longer has this cToon.*${other.username}`))
  assert.equal(await ownerOf(prisma, sale.card.id), other.id)
  await assertUntouched(sale)
})

run('refused when the cToon was traded away and came back, or sold again in a later auction', async () => {
  const admin = await mkAdmin()

  // Traded away, then traded back: the winner holds it, but not as the copy they won.
  const round = await mkSoldAuction()
  const other = await mkUser(prisma)
  const t0 = Date.now()
  await prisma.ctoonOwnerLog.create({ data: { userId: other.id, ctoonId: round.ctoon.id, userCtoonId: round.card.id, method: 'TRADE', createdAt: new Date(t0 + 1000) } })
  await prisma.ctoonOwnerLog.create({ data: { userId: round.winner.id, ctoonId: round.ctoon.id, userCtoonId: round.card.id, method: 'TRADE', createdAt: new Date(t0 + 2000) } })
  const r1 = await reverse(admin, round.auction.id)
  assert.equal(r1.status, 409)
  assert.match(r1.body.statusMessage, /changed hands/)
  await assertUntouched(round)

  // Sold on in a second auction and bought back in a third: the first sale can't be undone, the latest can.
  const first = await mkSoldAuction()
  const later = await prisma.auction.create({
    data: {
      userCtoonId: first.card.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + 1000), status: 'CLOSED',
      creatorId: other.id, winnerId: first.winner.id, highestBid: 50, highestBidderId: first.winner.id, winnerAt: new Date(Date.now() + 1000)
    }
  })
  const r2 = await reverse(admin, first.auction.id)
  assert.equal(r2.status, 409)
  assert.match(r2.body.statusMessage, /sold again/)
  await assertUntouched(first)
  assert.equal((await preview(admin, later.id)).body.reversible, true)
})

run('only a sold cToon auction can be reversed, and only by an admin', async () => {
  const admin = await mkAdmin()
  const player = await mkUser(prisma)
  const sale = await mkSoldAuction()

  assert.equal((await reverse(player, sale.auction.id)).status, 403)
  assert.equal((await preview(player, sale.auction.id)).status, 403)
  assert.equal((await api.call('post', `/api/admin/auction-administration/${sale.auction.id}/reverse`)).status, 401)
  await assertUntouched(sale)

  const seller = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma)
  for (const status of ['ACTIVE', 'CANCELLED', 'CLOSED']) { // CLOSED here = ended with no bids
    const card = await mkUserCtoon(prisma, seller.id, ctoon.id)
    const a = await prisma.auction.create({ data: { userCtoonId: card.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + HOUR), creatorId: seller.id, status } })
    const res = await reverse(admin, a.id)
    assert.equal(res.status, 409, status)
    assert.match(res.body.statusMessage, /Only an auction that sold/)
    assert.equal(await ownerOf(prisma, card.id), seller.id)
  }
  assert.equal((await reverse(admin, '00000000-0000-0000-0000-000000000000')).status, 404)
  assert.equal((await preview(admin, '00000000-0000-0000-0000-000000000000')).status, 404)
})

run('an open trade offer holding the cToon is withdrawn and its points released', async () => {
  const admin = await mkAdmin()
  const { winner, seller, card, auction } = await mkSoldAuction()
  const other = await mkUser(prisma, { points: 100 })
  const offer = await prisma.tradeOffer.create({
    data: { initiatorId: other.id, recipientId: winner.id, pointsOffered: 40, status: 'PENDING', ctoons: { create: [{ userCtoonId: card.id, role: 'REQUESTED' }] } }
  })
  await prisma.lockedPoints.create({ data: { userId: other.id, amount: 40, reason: 'TRADE_OFFER', contextType: 'TRADE', contextId: offer.id } })

  assert.equal((await preview(admin, auction.id)).body.pendingOffers, 1)
  const res = await reverse(admin, auction.id)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.withdrawnOffers, 1)
  assert.equal((await prisma.tradeOffer.findUnique({ where: { id: offer.id } })).status, 'WITHDRAWN')
  assert.equal((await prisma.lockedPoints.findFirst({ where: { contextType: 'TRADE', contextId: offer.id } })).status, 'RELEASED')
  assert.equal(await ownerOf(prisma, card.id), seller.id)
})

run('the cToon\'s last-sold price falls back to the sale before the reversed one', async () => {
  const admin = await mkAdmin()
  const ctoon = await mkCtoon(prisma)
  const earlier = await mkSoldAuction({ amount: 120, ctoon })
  const latest = await mkSoldAuction({ amount: 400, ctoon })
  assert.equal((await prisma.ctoon.findUnique({ where: { id: ctoon.id } })).lastAuctionSoldPrice, 400)

  assert.equal((await reverse(admin, latest.auction.id)).status, 200)
  const c = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(c.lastAuctionSoldPrice, 120)
  assert.equal(c.lastAuctionSoldAt.getTime(), (await prisma.auction.findUnique({ where: { id: earlier.auction.id } })).winnerAt.getTime())
})
