// Real-Postgres coverage for server/api/czone/toilet/flush.post.js — the ReOrbit Toilet "flush"
// endpoint. Exercises the circulation-floor gate, the ownership-transfer + audit trail, the
// per-donation reward, and the donation-milestone reward (including that a threshold only fires
// on its own multiples, not every donation).
//
// TOILET_USERNAME is set to a per-file random value in before()/restored in after() so this file's
// "Toilet" fixture can never collide with another test file's own fixture or a real
// 'ReOrbitToilet' row left over from somewhere else.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'
import { TOILET_CIRCULATION_FLOOR } from '../server/utils/toiletFlush.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, toilet
const prevToiletUsername = process.env.TOILET_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.TOILET_USERNAME = `ReOrbitToilet_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const flushHandler = (await import('../server/api/czone/toilet/flush.post.js')).default
  api = await startApi([{ method: 'post', path: '/api/czone/toilet/flush', handler: flushHandler }])
  toilet = await mkUser(prisma, { username: process.env.TOILET_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.TOILET_USERNAME = prevToiletUsername
})

/** A cToon with `totalMinted` copies comfortably above the floor (toiletFlushedCount defaults to 0). */
const mkEligibleCtoon = (over = {}) => mkCtoon(prisma, { totalMinted: TOILET_CIRCULATION_FLOOR + 5, ...over })

run('rejects a flush that would leave the floor or fewer copies in circulation', async () => {
  const flusher = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: TOILET_CIRCULATION_FLOOR })
  const uc = await mkUserCtoon(prisma, flusher.id, ctoon.id)

  const res = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: uc.id } })
  assert.equal(res.status, 409)

  const after = await prisma.userCtoon.findUnique({ where: { id: uc.id } })
  assert.equal(after.userId, flusher.id, 'ownership must not change on a rejected flush')
})

run('two concurrent flushes at the floor boundary cannot both succeed', async () => {
  // Exactly floor+1 in circulation: a single flush is eligible, but two flushing at once must
  // never both land, or circulation would end one below the documented floor. The atomic
  // UPDATE...WHERE inside the transaction (not the pre-check outside it) is what has to catch
  // this.
  const ctoon = await mkCtoon(prisma, { totalMinted: TOILET_CIRCULATION_FLOOR + 1 })
  const flusherA = await mkUser(prisma)
  const flusherB = await mkUser(prisma)
  const ucA = await mkUserCtoon(prisma, flusherA.id, ctoon.id)
  const ucB = await mkUserCtoon(prisma, flusherB.id, ctoon.id)

  const [resA, resB] = await Promise.all([
    api.call('post', '/api/czone/toilet/flush', { userId: flusherA.id, body: { userCtoonId: ucA.id } }),
    api.call('post', '/api/czone/toilet/flush', { userId: flusherB.id, body: { userCtoonId: ucB.id } })
  ])
  const statuses = [resA.status, resB.status].sort()
  assert.deepEqual(statuses, [200, 409])

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.toiletFlushedCount, 1)
})

run('transfers ownership to the Toilet account and writes the audit trail', async () => {
  const flusher = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()
  const uc = await mkUserCtoon(prisma, flusher.id, ctoon.id, { mintNumber: 42 })

  const res = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: uc.id } })
  assert.equal(res.status, 200)
  assert.equal(res.body.success, true)
  assert.equal(res.body.circulatingCount, TOILET_CIRCULATION_FLOOR + 4)
  assert.equal(res.body.donationCount, 1)

  const movedCopy = await prisma.userCtoon.findUnique({ where: { id: uc.id } })
  assert.equal(movedCopy.userId, toilet.id)

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.toiletFlushedCount, 1)
  assert.equal(updatedCtoon.totalMinted, TOILET_CIRCULATION_FLOOR + 5, 'the real totalMinted high-water mark must never be decremented')

  const flushLog = await prisma.toiletFlush.findUnique({ where: { userCtoonId: uc.id } })
  assert.ok(flushLog)
  assert.equal(flushLog.userId, flusher.id)
  assert.equal(flushLog.mintNumber, 42)

  const ownerLog = await prisma.ctoonOwnerLog.findFirst({ where: { userCtoonId: uc.id, method: 'TOILET_FLUSH' } })
  assert.ok(ownerLog)
  assert.equal(ownerLog.userId, toilet.id)
  assert.equal(ownerLog.counterpartyUserId, flusher.id)

  const czone = await prisma.cZone.findUnique({ where: { userId: toilet.id } })
  assert.ok(czone)
  const zone0 = czone.layoutData.zones[0]
  assert.ok(zone0.toons.some(t => t.id === uc.id))
})

run('rejects a non-owner, a burned copy, and a self-locked copy', async () => {
  const owner = await mkUser(prisma)
  const stranger = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()

  const notMine = await mkUserCtoon(prisma, owner.id, ctoon.id)
  const notMineRes = await api.call('post', '/api/czone/toilet/flush', { userId: stranger.id, body: { userCtoonId: notMine.id } })
  assert.equal(notMineRes.status, 403)

  const burned = await mkUserCtoon(prisma, owner.id, ctoon.id, { burnedAt: new Date() })
  const burnedRes = await api.call('post', '/api/czone/toilet/flush', { userId: owner.id, body: { userCtoonId: burned.id } })
  assert.equal(burnedRes.status, 400)

  const locked = await mkUserCtoon(prisma, owner.id, ctoon.id, { lockedByUserId: owner.id })
  const lockedRes = await api.call('post', '/api/czone/toilet/flush', { userId: owner.id, body: { userCtoonId: locked.id } })
  assert.equal(lockedRes.status, 400)
})

run('rejects a copy with an active auction or a pending trade', async () => {
  const owner = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()

  const inAuction = await mkUserCtoon(prisma, owner.id, ctoon.id)
  await prisma.auction.create({
    data: { userCtoonId: inAuction.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + 86400000), status: 'ACTIVE', creatorId: owner.id }
  })
  const auctionRes = await api.call('post', '/api/czone/toilet/flush', { userId: owner.id, body: { userCtoonId: inAuction.id } })
  assert.equal(auctionRes.status, 400)

  const inTrade = await mkUserCtoon(prisma, owner.id, ctoon.id)
  const otherUser = await mkUser(prisma)
  const offer = await prisma.tradeOffer.create({ data: { initiatorId: owner.id, recipientId: otherUser.id, status: 'PENDING' } })
  await prisma.tradeOfferCtoon.create({ data: { tradeOfferId: offer.id, userCtoonId: inTrade.id, role: 'OFFERED' } })
  const tradeRes = await api.call('post', '/api/czone/toilet/flush', { userId: owner.id, body: { userCtoonId: inTrade.id } })
  assert.equal(tradeRes.status, 400)
})

run('grants the configured per-donation POINTS reward on every flush', async () => {
  await prisma.reOrbitToiletConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', perDonationRewardType: 'POINTS', perDonationRewardAmount: 50 },
    update: { perDonationRewardType: 'POINTS', perDonationRewardAmount: 50 }
  })
  try {
    const flusher = await mkUser(prisma, { points: 0 })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, flusher.id, ctoon.id)

    const res = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.perDonationReward, { type: 'POINTS', amount: 50 })

    const points = await prisma.userPoints.findUnique({ where: { userId: flusher.id } })
    assert.equal(points.points, 50)
  } finally {
    await prisma.reOrbitToiletConfig.update({ where: { id: 'singleton' }, data: { perDonationRewardType: 'NONE', perDonationRewardAmount: null } })
  }
})

run('a donation-milestone reward fires only on its own threshold multiples, not every donation', async () => {
  const reward = await prisma.reOrbitToiletDonationReward.create({
    data: { threshold: 2, rewardType: 'POINTS', amount: 100 }
  })
  try {
    const flusher = await mkUser(prisma, { points: 0 })
    const ctoonA = await mkEligibleCtoon()
    const ctoonB = await mkEligibleCtoon()
    const ucA = await mkUserCtoon(prisma, flusher.id, ctoonA.id)
    const ucB = await mkUserCtoon(prisma, flusher.id, ctoonB.id)

    const first = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: ucA.id } })
    assert.equal(first.status, 200)
    assert.equal(first.body.donationCount, 1)
    assert.equal(first.body.milestoneCount, 0)
    assert.equal((await prisma.userPoints.findUnique({ where: { userId: flusher.id } })).points, 0)

    const second = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: ucB.id } })
    assert.equal(second.status, 200)
    assert.equal(second.body.donationCount, 2)
    assert.equal(second.body.milestoneCount, 1)
    assert.equal((await prisma.userPoints.findUnique({ where: { userId: flusher.id } })).points, 100)

    const claim = await prisma.reOrbitToiletDonationClaim.findUnique({
      where: { userId_threshold_donationCount: { userId: flusher.id, threshold: 2, donationCount: 2 } }
    })
    assert.ok(claim)
  } finally {
    await prisma.reOrbitToiletDonationReward.delete({ where: { id: reward.id } })
  }
})

run('a CMOON_POINTS-only milestone still writes its claim row (nothing lands in the grantRewardInTx bundle)', async () => {
  const cmoon = await prisma.cMoon.create({ data: { name: `Flush cMoon ${Math.random().toString(36).slice(2, 8)}`, color: '#336699' } })
  const reward = await prisma.reOrbitToiletDonationReward.create({ data: { threshold: 1, rewardType: 'CMOON_POINTS', amount: 25 } })
  try {
    const flusher = await mkUser(prisma)
    await prisma.user.update({ where: { id: flusher.id }, data: { cMoonId: cmoon.id } })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, flusher.id, ctoon.id)

    const res = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.equal(res.body.milestoneCount, 1)

    const claim = await prisma.reOrbitToiletDonationClaim.findUnique({
      where: { userId_threshold_donationCount: { userId: flusher.id, threshold: 1, donationCount: 1 } }
    })
    assert.ok(claim, 'the claim row must exist even though no CTOON/PACK/POINTS/background/avatar reward landed in the bundle')

    const scoreLog = await prisma.cMoonScoreLog.findFirst({ where: { userId: flusher.id, category: 'TOILET_DONATION_MILESTONE' } })
    assert.ok(scoreLog)
    assert.equal(scoreLog.points, 25)
  } finally {
    await prisma.reOrbitToiletDonationReward.delete({ where: { id: reward.id } })
  }
})

run('rejects a cross-site request (no CSRF defense bypass)', async () => {
  const flusher = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()
  const uc = await mkUserCtoon(prisma, flusher.id, ctoon.id)

  const res = await fetch(`${api.base}/api/czone/toilet/flush`, {
    method: 'POST',
    headers: { cookie: `testUser=${flusher.id}`, 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ userCtoonId: uc.id })
  })
  assert.equal(res.status, 403)

  const after = await prisma.userCtoon.findUnique({ where: { id: uc.id } })
  assert.equal(after.userId, flusher.id, 'a cross-site request must never move the cToon')
})

run('a milestone threshold already claimed for this donationCount (e.g. a concurrent flush won the race) is not granted again', async () => {
  const reward = await prisma.reOrbitToiletDonationReward.create({
    data: { threshold: 1, rewardType: 'POINTS', amount: 100 }
  })
  try {
    const flusher = await mkUser(prisma, { points: 0 })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, flusher.id, ctoon.id)

    // Simulate a concurrent flush transaction that already won this exact (userId, threshold,
    // donationCount) claim an instant before this one runs — this is the row the fix's unique
    // constraint is supposed to make the second transaction lose against.
    await prisma.reOrbitToiletDonationClaim.create({ data: { userId: flusher.id, threshold: 1, donationCount: 1 } })

    const res = await api.call('post', '/api/czone/toilet/flush', { userId: flusher.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.equal(res.body.donationCount, 1)
    assert.equal(res.body.milestoneCount, 0, 'the already-claimed threshold must not be granted a second time')

    const points = await prisma.userPoints.findUnique({ where: { userId: flusher.id } })
    assert.equal(points.points, 0)
  } finally {
    await prisma.reOrbitToiletDonationReward.delete({ where: { id: reward.id } })
  }
})
