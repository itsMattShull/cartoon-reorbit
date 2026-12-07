// Real-Postgres coverage for server/api/auctions/all.get.js's "Release Date" sort, specifically
// the null-releaseDate placement. The other three endpoints that got this same sort option
// (my-auctions.get.js, auction/mybids.get.js, and AuctionHouse.vue's client-side sort for the
// plain /api/auctions tab) all treat a missing releaseDate as epoch 0 — i.e. the OLDEST possible
// cToon, so it sorts first under "Oldest" and last under "Newest". all.get.js does this sort at
// the Prisma/Postgres level instead of in JS, so it needs the SAME placement spelled out
// explicitly (`nulls: 'first'`/`nulls: 'last'`) — Postgres's own default is the opposite
// (NULLS LAST on ASC, NULLS FIRST on DESC), which would silently flip a null-releaseDate
// auction to the far end of the list on this one tab versus every other tab using the same sort
// label.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const allGet = (await import('../server/api/auctions/all.get.js')).default
  api = await startApi([{ method: 'get', path: '/api/auctions/all', handler: allGet }])
})
after(async () => { await api?.close(); if (!skipUnlessDb) await prisma.$disconnect() })

// /api/auctions/all is the "All" tab's history view — it only ever lists CLOSED auctions
// (server/api/auctions/all.get.js's `where = { status: 'CLOSED' }`), not the currently-running
// ones the other three endpoints under test deal with.
async function mkAuction(seller, releaseDate) {
  const ctoon = await mkCtoon(prisma, { releaseDate })
  const card = await mkUserCtoon(prisma, seller.id, ctoon.id)
  const endAt = new Date(Date.now() - 3600 * 1000)
  return prisma.auction.create({
    data: { userCtoonId: card.id, initialBet: 10, duration: 60, durationMinutes: 60, endAt, creatorId: seller.id, status: 'CLOSED' }
  })
}

run('Release Date: Oldest puts a null-releaseDate auction first, same as the other tabs\' epoch-0 convention', async () => {
  const seller = await mkUser(prisma)
  const old = await mkAuction(seller, new Date('2010-01-01'))
  const noDate = await mkAuction(seller, null)
  const recent = await mkAuction(seller, new Date('2024-01-01'))

  // Scoped to this seller alone — this shared test DB accumulates hundreds of CLOSED auctions
  // from unrelated test files, which would otherwise swamp a plain limit=100 page.
  const res = await api.call('get', `/api/auctions/all?limit=100&seller=${seller.username}&sort=releaseDateOldest`, { userId: seller.id })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(res.body.items.map(a => a.id), [noDate.id, old.id, recent.id])
})

run('Release Date: Newest puts a null-releaseDate auction last, same as the other tabs\' epoch-0 convention', async () => {
  const seller = await mkUser(prisma)
  const old = await mkAuction(seller, new Date('2010-01-01'))
  const noDate = await mkAuction(seller, null)
  const recent = await mkAuction(seller, new Date('2024-01-01'))

  const res = await api.call('get', `/api/auctions/all?limit=100&seller=${seller.username}&sort=releaseDateNewest`, { userId: seller.id })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(res.body.items.map(a => a.id), [recent.id, old.id, noDate.id])
})
