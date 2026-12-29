// Real-Postgres coverage for server/api/czone/recyclon/recycle.post.js — the Henry Orbit's
// Recyclon "recycle" endpoint, which sends recycled copies to the Official account (there is no
// separate dedicated account any more). Exercises the circulation-floor gate, the
// ownership-transfer + isRecycled flag + audit trail, the per-donation reward, and the
// donation-milestone reward (including that a threshold only fires on its own multiples, not
// every donation).
//
// OFFICIAL_USERNAME is set to a per-file random value in before()/restored in after() so this
// file's Official-account fixture can never collide with another test file's own fixture or a
// real 'CartoonReOrbitOfficial' row left over from somewhere else.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'
import { DEFAULT_RECYCLON_CIRCULATION_FLOOR } from '../server/utils/recyclonRecycle.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official
const prevOfficialUsername = process.env.OFFICIAL_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const recycleHandler = (await import('../server/api/czone/recyclon/recycle.post.js')).default
  api = await startApi([{ method: 'post', path: '/api/czone/recyclon/recycle', handler: recycleHandler }])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.OFFICIAL_USERNAME = prevOfficialUsername
})

/** A cToon with `totalMinted` copies comfortably above the floor (recyclonRecycledCount defaults to 0). */
const mkEligibleCtoon = (over = {}) => mkCtoon(prisma, { totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR + 5, ...over })

run('rejects a recycle that would leave the floor or fewer copies in circulation', async () => {
  const recycler = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma, { totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR })
  const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

  const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
  assert.equal(res.status, 409)

  const after = await prisma.userCtoon.findUnique({ where: { id: uc.id } })
  assert.equal(after.userId, recycler.id, 'ownership must not change on a rejected recycle')
})

run('two concurrent recycles at the floor boundary cannot both succeed', async () => {
  // Exactly floor+1 in circulation: a single recycle is eligible, but two recycling at once must
  // never both land, or circulation would end one below the documented floor. The atomic
  // UPDATE...WHERE inside the transaction (not the pre-check outside it) is what has to catch
  // this.
  const ctoon = await mkCtoon(prisma, { totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR + 1 })
  const recyclerA = await mkUser(prisma)
  const recyclerB = await mkUser(prisma)
  const ucA = await mkUserCtoon(prisma, recyclerA.id, ctoon.id)
  const ucB = await mkUserCtoon(prisma, recyclerB.id, ctoon.id)

  const [resA, resB] = await Promise.all([
    api.call('post', '/api/czone/recyclon/recycle', { userId: recyclerA.id, body: { userCtoonId: ucA.id } }),
    api.call('post', '/api/czone/recyclon/recycle', { userId: recyclerB.id, body: { userCtoonId: ucB.id } })
  ])
  const statuses = [resA.status, resB.status].sort()
  assert.deepEqual(statuses, [200, 409])

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.recyclonRecycledCount, 1)
})

run('transfers ownership to the Official account, flags isRecycled, and writes the audit trail', async () => {
  const recycler = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()
  const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id, { mintNumber: 42 })

  const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
  assert.equal(res.status, 200)
  assert.equal(res.body.success, true)
  assert.equal(res.body.circulatingCount, DEFAULT_RECYCLON_CIRCULATION_FLOOR + 4)
  assert.equal(res.body.donationCount, 1)

  const movedCopy = await prisma.userCtoon.findUnique({ where: { id: uc.id } })
  assert.equal(movedCopy.userId, official.id)
  assert.equal(movedCopy.isRecycled, true)
  assert.equal(movedCopy.isFlushed, null, 'never flushed yet')
  assert.equal(movedCopy.isTradeable, false)

  const updatedCtoon = await prisma.ctoon.findUnique({ where: { id: ctoon.id } })
  assert.equal(updatedCtoon.recyclonRecycledCount, 1)
  assert.equal(updatedCtoon.totalMinted, DEFAULT_RECYCLON_CIRCULATION_FLOOR + 5, 'the real totalMinted high-water mark must never be decremented')

  const recycleLog = await prisma.recyclonRecycle.findUnique({ where: { userCtoonId: uc.id } })
  assert.ok(recycleLog)
  assert.equal(recycleLog.userId, recycler.id)
  assert.equal(recycleLog.mintNumber, 42)

  const ownerLog = await prisma.ctoonOwnerLog.findFirst({ where: { userCtoonId: uc.id, method: 'RECYCLON_RECYCLE' } })
  assert.ok(ownerLog)
  assert.equal(ownerLog.userId, official.id)
  assert.equal(ownerLog.counterpartyUserId, recycler.id)
})

run('rejects a non-owner, a burned copy, and a self-locked copy', async () => {
  const owner = await mkUser(prisma)
  const stranger = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()

  const notMine = await mkUserCtoon(prisma, owner.id, ctoon.id)
  const notMineRes = await api.call('post', '/api/czone/recyclon/recycle', { userId: stranger.id, body: { userCtoonId: notMine.id } })
  assert.equal(notMineRes.status, 403)

  const burned = await mkUserCtoon(prisma, owner.id, ctoon.id, { burnedAt: new Date() })
  const burnedRes = await api.call('post', '/api/czone/recyclon/recycle', { userId: owner.id, body: { userCtoonId: burned.id } })
  assert.equal(burnedRes.status, 400)

  const locked = await mkUserCtoon(prisma, owner.id, ctoon.id, { lockedByUserId: owner.id })
  const lockedRes = await api.call('post', '/api/czone/recyclon/recycle', { userId: owner.id, body: { userCtoonId: locked.id } })
  assert.equal(lockedRes.status, 400)
})

run('rejects a copy with an active auction or a pending trade', async () => {
  const owner = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()

  const inAuction = await mkUserCtoon(prisma, owner.id, ctoon.id)
  await prisma.auction.create({
    data: { userCtoonId: inAuction.id, initialBet: 10, duration: 1, endAt: new Date(Date.now() + 86400000), status: 'ACTIVE', creatorId: owner.id }
  })
  const auctionRes = await api.call('post', '/api/czone/recyclon/recycle', { userId: owner.id, body: { userCtoonId: inAuction.id } })
  assert.equal(auctionRes.status, 400)

  const inTrade = await mkUserCtoon(prisma, owner.id, ctoon.id)
  const otherUser = await mkUser(prisma)
  const offer = await prisma.tradeOffer.create({ data: { initiatorId: owner.id, recipientId: otherUser.id, status: 'PENDING' } })
  await prisma.tradeOfferCtoon.create({ data: { tradeOfferId: offer.id, userCtoonId: inTrade.id, role: 'OFFERED' } })
  const tradeRes = await api.call('post', '/api/czone/recyclon/recycle', { userId: owner.id, body: { userCtoonId: inTrade.id } })
  assert.equal(tradeRes.status, 400)
})

run('grants the configured per-donation POINTS reward on every recycle', async () => {
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', perDonationRewardType: 'POINTS', perDonationRewardAmount: 50 },
    update: { perDonationRewardType: 'POINTS', perDonationRewardAmount: 50 }
  })
  try {
    const recycler = await mkUser(prisma, { points: 0 })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

    const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.perDonationReward, { type: 'POINTS', amount: 50 })

    const points = await prisma.userPoints.findUnique({ where: { userId: recycler.id } })
    assert.equal(points.points, 50)
  } finally {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { perDonationRewardType: 'NONE', perDonationRewardAmount: null } })
  }
})

run('a donation-milestone reward fires only on its own threshold multiples, not every donation', async () => {
  const reward = await prisma.reOrbitRecyclonDonationReward.create({
    data: { threshold: 2, rewardType: 'POINTS', amount: 100 }
  })
  try {
    const recycler = await mkUser(prisma, { points: 0 })
    const ctoonA = await mkEligibleCtoon()
    const ctoonB = await mkEligibleCtoon()
    const ucA = await mkUserCtoon(prisma, recycler.id, ctoonA.id)
    const ucB = await mkUserCtoon(prisma, recycler.id, ctoonB.id)

    const first = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: ucA.id } })
    assert.equal(first.status, 200)
    assert.equal(first.body.donationCount, 1)
    assert.equal(first.body.milestoneCount, 0)
    assert.equal((await prisma.userPoints.findUnique({ where: { userId: recycler.id } })).points, 0)

    const second = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: ucB.id } })
    assert.equal(second.status, 200)
    assert.equal(second.body.donationCount, 2)
    assert.equal(second.body.milestoneCount, 1)
    assert.equal((await prisma.userPoints.findUnique({ where: { userId: recycler.id } })).points, 100)

    const claim = await prisma.reOrbitRecyclonDonationClaim.findUnique({
      where: { userId_threshold_donationCount: { userId: recycler.id, threshold: 2, donationCount: 2 } }
    })
    assert.ok(claim)
  } finally {
    await prisma.reOrbitRecyclonDonationReward.delete({ where: { id: reward.id } })
  }
})

run('recyclonCMoonPointsCountTowardPrestige off blocks CMOON_POINTS rewards entirely for a recycler currently in a Prestige cMoon', async () => {
  const prestigeCMoon = await prisma.cMoon.create({
    data: { name: `Prestige cMoon ${Math.random().toString(36).slice(2, 8)}`, color: '#336699', isPrestigeCMoon: true }
  })
  const reward = await prisma.reOrbitRecyclonDonationReward.create({ data: { threshold: 1, rewardType: 'CMOON_POINTS', amount: 25 } })
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', perDonationRewardType: 'CMOON_POINTS', perDonationRewardAmount: 10, recyclonCMoonPointsCountTowardPrestige: false },
    update: { perDonationRewardType: 'CMOON_POINTS', perDonationRewardAmount: 10, recyclonCMoonPointsCountTowardPrestige: false }
  })
  try {
    const recycler = await mkUser(prisma)
    await prisma.user.update({ where: { id: recycler.id }, data: { cMoonId: prestigeCMoon.id } })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

    const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    // Neither the per-donation reward nor the threshold-1 milestone reward granted anything —
    // both are CMOON_POINTS and the recycler is in a Prestige cMoon with the toggle off.
    assert.equal(res.body.perDonationReward, null)
    assert.equal(res.body.milestoneCount, 1, 'the milestone still fires/claims — only its CMOON_POINTS payout is withheld')

    const scoreLogs = await prisma.cMoonScoreLog.findMany({ where: { userId: recycler.id } })
    assert.deepEqual(scoreLogs, [], 'no CMoonScoreLog row at all — neither the per-donation nor the milestone reward may grant cMoon points here')
  } finally {
    await prisma.reOrbitRecyclonDonationReward.delete({ where: { id: reward.id } })
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { perDonationRewardType: 'NONE', perDonationRewardAmount: null, recyclonCMoonPointsCountTowardPrestige: true } })
  }
})

run('recyclonCMoonPointsCountTowardPrestige off does NOT block CMOON_POINTS rewards for a recycler in an ordinary (non-prestige) cMoon', async () => {
  const cmoon = await prisma.cMoon.create({ data: { name: `Ordinary cMoon ${Math.random().toString(36).slice(2, 8)}`, color: '#336699' } })
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', perDonationRewardType: 'CMOON_POINTS', perDonationRewardAmount: 10, recyclonCMoonPointsCountTowardPrestige: false },
    update: { perDonationRewardType: 'CMOON_POINTS', perDonationRewardAmount: 10, recyclonCMoonPointsCountTowardPrestige: false }
  })
  try {
    const recycler = await mkUser(prisma)
    await prisma.user.update({ where: { id: recycler.id }, data: { cMoonId: cmoon.id } })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

    const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.perDonationReward, { type: 'CMOON_POINTS', amount: 10 })

    const scoreLog = await prisma.cMoonScoreLog.findFirst({ where: { userId: recycler.id, category: 'RECYCLON_RECYCLE' } })
    assert.ok(scoreLog, 'an ordinary cMoon is unaffected by this toggle — only Prestige cMoon membership gates it')
  } finally {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { perDonationRewardType: 'NONE', perDonationRewardAmount: null, recyclonCMoonPointsCountTowardPrestige: true } })
  }
})

run('a CMOON_POINTS-only milestone still writes its claim row (nothing lands in the grantRewardInTx bundle)', async () => {
  const cmoon = await prisma.cMoon.create({ data: { name: `Recycle cMoon ${Math.random().toString(36).slice(2, 8)}`, color: '#336699' } })
  const reward = await prisma.reOrbitRecyclonDonationReward.create({ data: { threshold: 1, rewardType: 'CMOON_POINTS', amount: 25 } })
  try {
    const recycler = await mkUser(prisma)
    await prisma.user.update({ where: { id: recycler.id }, data: { cMoonId: cmoon.id } })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

    const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.equal(res.body.milestoneCount, 1)

    const claim = await prisma.reOrbitRecyclonDonationClaim.findUnique({
      where: { userId_threshold_donationCount: { userId: recycler.id, threshold: 1, donationCount: 1 } }
    })
    assert.ok(claim, 'the claim row must exist even though no CTOON/PACK/POINTS/background/avatar reward landed in the bundle')

    const scoreLog = await prisma.cMoonScoreLog.findFirst({ where: { userId: recycler.id, category: 'RECYCLON_DONATION_MILESTONE' } })
    assert.ok(scoreLog)
    assert.equal(scoreLog.points, 25)
  } finally {
    await prisma.reOrbitRecyclonDonationReward.delete({ where: { id: reward.id } })
  }
})

run('an admin-configured circulationFloor overrides DEFAULT_RECYCLON_CIRCULATION_FLOOR, both raising and lowering it', async () => {
  // Lowered floor (50, well below the 400 default): a cToon that would be ineligible under the
  // default floor becomes recycle-eligible once the config row raises/lowers it this far.
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', circulationFloor: 50 },
    update: { circulationFloor: 50 }
  })
  try {
    const recycler = await mkUser(prisma)
    const ctoon = await mkCtoon(prisma, { totalMinted: 51 })
    const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

    const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200, 'must be eligible under the lowered floor of 50, even though 51 is far below the 400 default')
    assert.equal(res.body.circulatingCount, 50)

    // Raised floor (same config row, now 1000): a cToon sitting exactly at that floor is rejected.
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { circulationFloor: 1000 } })
    const ctoon2 = await mkCtoon(prisma, { totalMinted: 1000 })
    const uc2 = await mkUserCtoon(prisma, recycler.id, ctoon2.id)
    const res2 = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc2.id } })
    assert.equal(res2.status, 409, 'exactly at the raised floor of 1000 must be rejected, even though 1000 is far above the 400 default')
  } finally {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { circulationFloor: DEFAULT_RECYCLON_CIRCULATION_FLOOR } })
  }
})

run('rejects a cross-site request (no CSRF defense bypass)', async () => {
  const recycler = await mkUser(prisma)
  const ctoon = await mkEligibleCtoon()
  const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

  const res = await fetch(`${api.base}/api/czone/recyclon/recycle`, {
    method: 'POST',
    headers: { cookie: `testUser=${recycler.id}`, 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ userCtoonId: uc.id })
  })
  assert.equal(res.status, 403)

  const after = await prisma.userCtoon.findUnique({ where: { id: uc.id } })
  assert.equal(after.userId, recycler.id, 'a cross-site request must never move the cToon')
})

run('a milestone threshold already claimed for this donationCount (e.g. a concurrent recycle won the race) is not granted again', async () => {
  const reward = await prisma.reOrbitRecyclonDonationReward.create({
    data: { threshold: 1, rewardType: 'POINTS', amount: 100 }
  })
  try {
    const recycler = await mkUser(prisma, { points: 0 })
    const ctoon = await mkEligibleCtoon()
    const uc = await mkUserCtoon(prisma, recycler.id, ctoon.id)

    // Simulate a concurrent recycle transaction that already won this exact (userId, threshold,
    // donationCount) claim an instant before this one runs — this is the row the fix's unique
    // constraint is supposed to make the second transaction lose against.
    await prisma.reOrbitRecyclonDonationClaim.create({ data: { userId: recycler.id, threshold: 1, donationCount: 1 } })

    const res = await api.call('post', '/api/czone/recyclon/recycle', { userId: recycler.id, body: { userCtoonId: uc.id } })
    assert.equal(res.status, 200)
    assert.equal(res.body.donationCount, 1)
    assert.equal(res.body.milestoneCount, 0, 'the already-claimed threshold must not be granted a second time')

    const points = await prisma.userPoints.findUnique({ where: { userId: recycler.id } })
    assert.equal(points.points, 0)
  } finally {
    await prisma.reOrbitRecyclonDonationReward.delete({ where: { id: reward.id } })
  }
})
