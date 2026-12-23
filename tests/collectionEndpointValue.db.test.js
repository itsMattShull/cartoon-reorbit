// Real-Postgres coverage for the two additions to server/api/collection/[username].get.js that
// back the cZone builder's new "Hide OG gToons" / "Hide Pokémon" toggles and "sort by value /
// release date / cMoon" picker (components/newsite/CzoneEdit.vue):
//   - `releaseDate` is now always returned, falling back to the cToon's createdAt.
//   - `estimatedValue` is returned only when the caller opts in with `?includeValue=1` (the other
//     three callers of this endpoint — Trade.vue's own/partner collection views — don't ask for
//     it, so they shouldn't pay for the extra query), and follows the same preference order
//     computeCollectionWorth already uses per metric: priced auction average, else priced trade
//     average, else the cToon's own last auction sale, else its face/cMart price, else null.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, redis, api

// Same bar getDailyReferenceValues/computeCollectionWorth require before trusting an average —
// below it, pickBestEstimatedValue falls through to the next, cruder source.
const MIN_SAMPLE_SIZE = 3

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ redis } = await import('../server/utils/redis.js'))
  // Short-circuits ensureEconomyDataFresh()'s on-demand aggregate run: this suite seeds
  // CtoonPriceDaily rows directly and asserts the endpoint reads them as-is, not whatever a real
  // aggregate pass over this test DB's (unrelated) Auction/TradeOffer rows would compute instead.
  await redis.set('economy:aggregate:fresh', '1', 'EX', 300)
  const collectionGet = (await import('../server/api/collection/[username].get.js')).default
  api = await startApi([{ method: 'get', path: '/api/collection/:username', handler: collectionGet }])
})
after(async () => {
  if (!skipUnlessDb) await api.close()
})

run('releaseDate falls back to createdAt when the cToon has none, and is always returned', async () => {
  const owner = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { releaseDate: null })
  await mkUserCtoon(prisma, owner.id, ctoon.id)

  const res = await api.call('get', `/api/collection/${owner.username}`, { userId: owner.id })
  assert.equal(res.status, 200)
  const item = res.body.find(c => c.ctoonId === ctoon.id)
  assert.ok(item)
  assert.equal(new Date(item.releaseDate).getTime(), new Date(ctoon.createdAt).getTime())
  assert.equal('estimatedValue' in item, false, 'estimatedValue must be omitted without includeValue')
})

run('estimatedValue is omitted unless includeValue is requested', async () => {
  const owner = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { price: 250 })
  await mkUserCtoon(prisma, owner.id, ctoon.id)

  const res = await api.call('get', `/api/collection/${owner.username}`, { userId: owner.id })
  const item = res.body.find(c => c.ctoonId === ctoon.id)
  assert.equal('estimatedValue' in item, false)
})

run('estimatedValue prefers a priced auction average over everything else', async () => {
  const owner = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { price: 100, lastAuctionSoldPrice: 500 })
  await mkUserCtoon(prisma, owner.id, ctoon.id)
  await prisma.ctoonPriceDaily.create({
    data: { ctoonId: ctoon.id, source: 'AUCTION', date: new Date(), avgPrice: 900, volume: MIN_SAMPLE_SIZE }
  })
  await prisma.ctoonPriceDaily.create({
    data: { ctoonId: ctoon.id, source: 'TRADE', date: new Date(), avgPrice: 700, volume: MIN_SAMPLE_SIZE }
  })

  const res = await api.call('get', `/api/collection/${owner.username}?includeValue=1`, { userId: owner.id })
  const item = res.body.find(c => c.ctoonId === ctoon.id)
  assert.equal(item.estimatedValue, 900)
})

run('estimatedValue falls back to a priced trade average when auction has too few sales', async () => {
  const owner = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { price: 100, lastAuctionSoldPrice: 500 })
  await mkUserCtoon(prisma, owner.id, ctoon.id)
  await prisma.ctoonPriceDaily.create({
    data: { ctoonId: ctoon.id, source: 'AUCTION', date: new Date(), avgPrice: 900, volume: MIN_SAMPLE_SIZE - 1 }
  })
  await prisma.ctoonPriceDaily.create({
    data: { ctoonId: ctoon.id, source: 'TRADE', date: new Date(), avgPrice: 700, volume: MIN_SAMPLE_SIZE }
  })

  const res = await api.call('get', `/api/collection/${owner.username}?includeValue=1`, { userId: owner.id })
  const item = res.body.find(c => c.ctoonId === ctoon.id)
  assert.equal(item.estimatedValue, 700)
})

run('estimatedValue falls back to the last auction sale, then face price, then null', async () => {
  const owner = await mkUser(prisma)
  const [lastSold, facePriced, unpriced] = await Promise.all([
    mkCtoon(prisma, { price: 100, lastAuctionSoldPrice: 500 }),
    mkCtoon(prisma, { price: 75, lastAuctionSoldPrice: null }),
    mkCtoon(prisma, { price: 0, lastAuctionSoldPrice: null })
  ])
  await Promise.all([
    mkUserCtoon(prisma, owner.id, lastSold.id),
    mkUserCtoon(prisma, owner.id, facePriced.id),
    mkUserCtoon(prisma, owner.id, unpriced.id)
  ])

  const res = await api.call('get', `/api/collection/${owner.username}?includeValue=1`, { userId: owner.id })
  const byId = Object.fromEntries(res.body.map(c => [c.ctoonId, c]))
  assert.equal(byId[lastSold.id].estimatedValue, 500)
  assert.equal(byId[facePriced.id].estimatedValue, 75)
  assert.equal(byId[unpriced.id].estimatedValue, null)
})
