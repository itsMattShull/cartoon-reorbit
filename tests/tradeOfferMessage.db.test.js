// Real-Postgres coverage for the optional message a trade offer or counter can carry
// (server/utils/tradeOffer.js's parseTradeMessage/getBannedWords, wired into
// server/api/trade/offers.post.js and server/api/trade/offers/[id]/counter.post.js). Covers:
// a message round-tripping onto the created offer, a counter carrying its own independent
// message, length and banned-word rejection, and the field staying optional.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api
const BANNED_PHRASE = `zzzbanned${Math.random().toString(36).slice(2, 8)}`
const BANNED_PHRASE_MIXED_CASE = `CaseSensitive${Math.random().toString(36).slice(2, 8)}`

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  // server/utils/tradeOffer.js's getBannedWords() caches the list for 30s from its first call —
  // seed every phrase these tests need BEFORE that first call happens (the very first offer sent
  // below), so the cache is warmed with the right list from the start rather than racing it.
  await prisma.myOrbitBannedWord.createMany({ data: [{ phrase: BANNED_PHRASE }, { phrase: BANNED_PHRASE_MIXED_CASE }] })
  const offersPost = (await import('../server/api/trade/offers.post.js')).default
  const counterPost = (await import('../server/api/trade/offers/[id]/counter.post.js')).default
  api = await startApi([
    { method: 'post', path: '/api/trade/offers', handler: offersPost },
    { method: 'post', path: '/api/trade/offers/:id/counter', handler: counterPost }
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

async function makeTraders () {
  const a = await mkUser(prisma, { points: 1000 })
  const b = await mkUser(prisma, { points: 1000 })
  return { a, b }
}

const sendOffer = (recipientUsername, userId, body = {}) =>
  api.call('post', '/api/trade/offers', { userId, body: { recipientUsername, pointsOffered: 50, ...body } })

run('a message sent with an offer round-trips onto the created TradeOffer row', async () => {
  const { a, b } = await makeTraders()
  const res = await sendOffer(b.username, a.id, { message: '  Would you take 50 points for this? ' })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.offer.message, 'Would you take 50 points for this?', 'trimmed, not raw')

  const row = await prisma.tradeOffer.findUnique({ where: { id: res.body.offer.id } })
  assert.equal(row.message, 'Would you take 50 points for this?')
})

run('an offer sent with no message leaves the field null — still optional', async () => {
  const { a, b } = await makeTraders()
  const res = await sendOffer(b.username, a.id, {})
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.offer.message, null)
})

run('a blank/whitespace-only message is stored as null, not an empty string', async () => {
  const { a, b } = await makeTraders()
  const res = await sendOffer(b.username, a.id, { message: '   ' })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.offer.message, null)
})

run('a message over 500 characters is rejected with a 400', async () => {
  const { a, b } = await makeTraders()
  const res = await sendOffer(b.username, a.id, { message: 'x'.repeat(501) })
  assert.equal(res.status, 400, JSON.stringify(res.body))
})

run('exactly 500 characters is accepted', async () => {
  const { a, b } = await makeTraders()
  const res = await sendOffer(b.username, a.id, { message: 'x'.repeat(500) })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.offer.message.length, 500)
})

run('a message containing a banned word is rejected with a 400, and no offer is created', async () => {
  const { a, b } = await makeTraders()
  const before = await prisma.tradeOffer.count({ where: { initiatorId: a.id } })
  const res = await sendOffer(b.username, a.id, { message: `this has a ${BANNED_PHRASE} word in it` })
  assert.equal(res.status, 400, JSON.stringify(res.body))
  const after = await prisma.tradeOffer.count({ where: { initiatorId: a.id } })
  assert.equal(after, before, 'the rejected offer was never created')
})

run('a banned-word check is case-insensitive', async () => {
  const { a, b } = await makeTraders()
  const res = await sendOffer(b.username, a.id, { message: `say ${BANNED_PHRASE_MIXED_CASE.toUpperCase()} now` })
  assert.equal(res.status, 400, JSON.stringify(res.body))
})

run('a counter carries its own independent message, never inheriting the original offer\'s', async () => {
  const { a, b } = await makeTraders()
  const original = await sendOffer(b.username, a.id, { message: 'original note from a' })
  assert.equal(original.status, 200, JSON.stringify(original.body))
  const offerId = original.body.offer.id

  const counterRes = await api.call('post', `/api/trade/offers/${offerId}/counter`, {
    userId: b.id,
    body: { pointsOffered: 0, pointsRequested: 75, message: 'counter note from b' }
  })
  assert.equal(counterRes.status, 200, JSON.stringify(counterRes.body))
  assert.equal(counterRes.body.offer.message, 'counter note from b')
  assert.notEqual(counterRes.body.offer.message, 'original note from a')

  // The original is now COUNTERED but its own message is untouched.
  const originalRow = await prisma.tradeOffer.findUnique({ where: { id: offerId } })
  assert.equal(originalRow.status, 'COUNTERED')
  assert.equal(originalRow.message, 'original note from a')
})

run('a counter with no message of its own stays null, even though the original had one', async () => {
  const { a, b } = await makeTraders()
  const original = await sendOffer(b.username, a.id, { message: 'original note from a' })
  const offerId = original.body.offer.id

  const counterRes = await api.call('post', `/api/trade/offers/${offerId}/counter`, {
    userId: b.id,
    body: { pointsOffered: 0, pointsRequested: 75 }
  })
  assert.equal(counterRes.status, 200, JSON.stringify(counterRes.body))
  assert.equal(counterRes.body.offer.message, null, 'never silently inherits the countered offer\'s message')
})

run('a counter message over 500 characters is rejected, leaving the original still COUNTERED-pending untouched', async () => {
  const { a, b } = await makeTraders()
  const original = await sendOffer(b.username, a.id, {})
  const offerId = original.body.offer.id

  const counterRes = await api.call('post', `/api/trade/offers/${offerId}/counter`, {
    userId: b.id,
    body: { pointsOffered: 0, pointsRequested: 75, message: 'y'.repeat(501) }
  })
  assert.equal(counterRes.status, 400, JSON.stringify(counterRes.body))

  const originalRow = await prisma.tradeOffer.findUnique({ where: { id: offerId } })
  assert.equal(originalRow.status, 'PENDING', 'the rejected counter never touched the original')
})
