// Real-Postgres (+ Redis, for the cToon mint queue grantRewardInTx enqueues onto) coverage for
// the prestige-exclusive rank ladder's multi-option reward-choice system
// (server/utils/cmoonPrestigeRankTiers.js's maybeRecordCMoonPrestigeRankReach/
// claimCMoonPrestigeRankReward, the admin CRUD endpoints, and the two player-facing endpoints),
// plus the prestige-cMoon exemption from claimAchievementReward's cross-cMoon
// TIER_ALREADY_CLAIMED guard (server/utils/achievements.js) that lets a player re-claim the
// universal ladder's reward after prestiging and re-climbing it from zero.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkBarePack, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api
let maybeRecordCMoonPrestigeRankReach, claimCMoonPrestigeRankReward, PrestigeRankClaimError
let provisionTierAcrossPrestigeCMoons, tierHolderCount, deleteTierAndProvisionedRows
let claimAchievementReward
let syncTierAcrossCMoons

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({
    maybeRecordCMoonPrestigeRankReach, claimCMoonPrestigeRankReward, PrestigeRankClaimError,
    provisionTierAcrossPrestigeCMoons, tierHolderCount, deleteTierAndProvisionedRows,
  } = await import('../server/utils/cmoonPrestigeRankTiers.js'))
  ;({ claimAchievementReward } = await import('../server/utils/achievements.js'))
  ;({ syncTierAcrossCMoons } = await import('../server/utils/cmoonRankTiers.js'))

  const tiersGetHandler = (await import('../server/api/admin/cmoon-prestige-rank-tiers.get.js')).default
  const tiersPostHandler = (await import('../server/api/admin/cmoon-prestige-rank-tiers.post.js')).default
  const tiersPutHandler = (await import('../server/api/admin/cmoon-prestige-rank-tiers/[id].put.js')).default
  const tiersDeleteHandler = (await import('../server/api/admin/cmoon-prestige-rank-tiers/[id].delete.js')).default
  const claimsGetHandler = (await import('../server/api/cmoon/[id]/prestige-rank-claims.get.js')).default
  const claimPostHandler = (await import('../server/api/cmoon/prestige-rank-claim.post.js')).default
  const progressGetHandler = (await import('../server/api/cmoon/[id]/prestige-rank-progress.get.js')).default

  api = await startApi([
    { method: 'get', path: '/api/admin/cmoon-prestige-rank-tiers', handler: tiersGetHandler },
    { method: 'post', path: '/api/admin/cmoon-prestige-rank-tiers', handler: tiersPostHandler },
    { method: 'put', path: '/api/admin/cmoon-prestige-rank-tiers/:id', handler: tiersPutHandler },
    { method: 'delete', path: '/api/admin/cmoon-prestige-rank-tiers/:id', handler: tiersDeleteHandler },
    { method: 'get', path: '/api/cmoon/:id/prestige-rank-claims', handler: claimsGetHandler },
    { method: 'post', path: '/api/cmoon/prestige-rank-claim', handler: claimPostHandler },
    { method: 'get', path: '/api/cmoon/:id/prestige-rank-progress', handler: progressGetHandler },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const tag = () => Math.random().toString(36).slice(2, 8)
// Unique, monotonically increasing sortOrder for every CMoonPrestigeRankTier/CMoonRankTier this
// file creates — both carry a global @@unique([sortOrder]), so random tags alone aren't enough.
let sortOrderCounter = 900000 + Math.floor(Math.random() * 90000)
const nextSortOrder = () => sortOrderCounter++

const mkCMoon = (over = {}) => prisma.cMoon.create({ data: { name: `cMoon ${tag()}`, color: '#336699', ...over } })
const mkAdmin = () => mkUser(prisma, { username: `admin_${tag()}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)
const mkBackground = (over = {}) => prisma.background.create({
  data: { label: `Bg ${tag()}`, filename: `bg-${tag()}.png`, imagePath: `/test/bg-${tag()}.png`, width: 10, height: 10, mimeType: 'image/png', ...over },
})
const mkAvatar = (over = {}) => prisma.avatar.create({
  data: { label: `Av ${tag()}`, filename: `av-${tag()}.png`, imagePath: `/test/av-${tag()}.png`, width: 10, height: 10, mimeType: 'image/png', ...over },
})
const mkPrestigeTier = (over = {}) => prisma.cMoonPrestigeRankTier.create({
  data: { name: `Tier ${tag()}`, sortOrder: nextSortOrder(), pointThreshold: 50, ...over },
})

// ── maybeRecordCMoonPrestigeRankReach ──────────────────────────────────────────────────────

run('maybeRecordCMoonPrestigeRankReach queues EVERY crossed tier at once, not just the highest, and advances currentCMoonPrestigeRankId to the highest', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const low = await mkPrestigeTier({ pointThreshold: 100 })
  const high = await mkPrestigeTier({ pointThreshold: 500 })
  await provisionTierAcrossPrestigeCMoons(low.id)
  await provisionTierAcrossPrestigeCMoons(high.id)

  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 600 } })

  const reached = await maybeRecordCMoonPrestigeRankReach(user.id)
  assert.equal(reached.length, 2, 'both thresholds crossed in one jump must both be queued, not skip-ahead to only the highest')

  const claims = await prisma.cMoonPrestigeRankClaim.findMany({ where: { userId: user.id } })
  assert.equal(claims.length, 2)
  assert.ok(claims.every(c => c.claimedAt === null), 'reaching a tier must only create a PENDING claim, never auto-claim it')

  const updated = await prisma.user.findUnique({ where: { id: user.id }, select: { currentCMoonPrestigeRankId: true } })
  const rank = await prisma.cMoonPrestigeRank.findUnique({ where: { id: updated.currentCMoonPrestigeRankId }, select: { tierId: true } })
  assert.equal(rank.tierId, high.id, 'currentCMoonPrestigeRankId must advance to the HIGHEST newly-reached tier')
})

run('maybeRecordCMoonPrestigeRankReach is a no-op for a member of a non-prestige cMoon', async () => {
  const normalCMoon = await mkCMoon()
  const tier = await mkPrestigeTier({ pointThreshold: 10 })
  await provisionTierAcrossPrestigeCMoons(tier.id)
  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: normalCMoon.id, cMoonPoints: 1000 } })

  const reached = await maybeRecordCMoonPrestigeRankReach(user.id)
  assert.deepEqual(reached, [])
  assert.equal(await prisma.cMoonPrestigeRankClaim.count({ where: { userId: user.id } }), 0)
})

run('calling maybeRecordCMoonPrestigeRankReach again after already reaching a tier does not create a duplicate pending claim', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const tier = await mkPrestigeTier({ pointThreshold: 50 })
  await provisionTierAcrossPrestigeCMoons(tier.id)
  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 100 } })

  await maybeRecordCMoonPrestigeRankReach(user.id)
  const second = await maybeRecordCMoonPrestigeRankReach(user.id)
  assert.deepEqual(second, [])
  assert.equal(await prisma.cMoonPrestigeRankClaim.count({ where: { userId: user.id, tierId: tier.id } }), 1)
})

// ── claimCMoonPrestigeRankReward ───────────────────────────────────────────────────────────

run('claimCMoonPrestigeRankReward grants a combination bundle (points + avatar + background + pack, and enqueues the cToon) and marks the claim claimed', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const tier = await mkPrestigeTier({ pointThreshold: 50 })
  const ctoon = await mkCtoon(prisma)
  const background = await mkBackground()
  const avatar = await mkAvatar()
  const pack = await mkBarePack(prisma)
  const option = await prisma.cMoonPrestigeRankOption.create({
    data: {
      tierId: tier.id, label: 'Combo Option', points: 250,
      ctoons: { create: [{ ctoonId: ctoon.id, quantity: 2 }] },
      avatars: { create: [{ avatarId: avatar.id }] },
      backgrounds: { create: [{ backgroundId: background.id }] },
      packs: { create: [{ packId: pack.id, quantity: 3 }] },
    },
  })
  await provisionTierAcrossPrestigeCMoons(tier.id)

  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 100 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)

  const result = await claimCMoonPrestigeRankReward(user.id, tier.id, option.id)
  assert.equal(result.label, 'Combo Option')
  assert.equal(result.points, 250)
  assert.deepEqual(result.ctoons, [{ name: ctoon.name, quantity: 2 }], 'the cToon mint job must be enqueued and reported back even though actual minting is async')

  const claim = await prisma.cMoonPrestigeRankClaim.findUnique({ where: { tierId_userId: { tierId: tier.id, userId: user.id } } })
  assert.equal(claim.optionId, option.id)
  assert.ok(claim.claimedAt, 'claimedAt must be set once claimed')

  const userPoints = await prisma.userPoints.findUnique({ where: { userId: user.id } })
  assert.equal(userPoints.points, 250)
  assert.ok(await prisma.userBackground.findUnique({ where: { userId_backgroundId: { userId: user.id, backgroundId: background.id } } }), 'background must be granted')
  assert.ok(await prisma.userAvatar.findUnique({ where: { userId_avatarId: { userId: user.id, avatarId: avatar.id } } }), 'avatar must be granted')
  assert.equal(await prisma.userPack.count({ where: { userId: user.id, packId: pack.id } }), 3, 'pack quantity must be granted as 3 separate sealed packs')
})

run('claimCMoonPrestigeRankReward throws NOT_REACHED if the tier was never reached', async () => {
  const tier = await mkPrestigeTier()
  const option = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'Opt', points: 10 } })
  const user = await mkUser(prisma)
  await assert.rejects(
    () => claimCMoonPrestigeRankReward(user.id, tier.id, option.id),
    (err) => err instanceof PrestigeRankClaimError && err.code === 'NOT_REACHED',
  )
})

run('claimCMoonPrestigeRankReward throws ALREADY_CLAIMED on a second claim attempt, even with a different (valid) option', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const tier = await mkPrestigeTier({ pointThreshold: 10 })
  const optionA = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'A', points: 10 } })
  const optionB = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'B', points: 20 } })
  await provisionTierAcrossPrestigeCMoons(tier.id)
  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 100 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)

  await claimCMoonPrestigeRankReward(user.id, tier.id, optionA.id)
  await assert.rejects(
    () => claimCMoonPrestigeRankReward(user.id, tier.id, optionB.id),
    (err) => err instanceof PrestigeRankClaimError && err.code === 'ALREADY_CLAIMED',
  )
})

run('claimCMoonPrestigeRankReward throws INVALID_OPTION for an option belonging to a DIFFERENT tier (anti-abuse)', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const tierA = await mkPrestigeTier({ pointThreshold: 10 })
  const tierB = await mkPrestigeTier({ pointThreshold: 10000 })
  const expensiveOption = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tierB.id, label: 'Expensive', points: 5000 } })
  await provisionTierAcrossPrestigeCMoons(tierA.id)
  await provisionTierAcrossPrestigeCMoons(tierB.id)
  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 10 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)

  await assert.rejects(
    () => claimCMoonPrestigeRankReward(user.id, tierA.id, expensiveOption.id),
    (err) => err instanceof PrestigeRankClaimError && err.code === 'INVALID_OPTION',
    'a cheap tier reach must not be usable to claim a different, harder-to-reach tier\'s option',
  )
})

// ── Admin CRUD endpoints ────────────────────────────────────────────────────────────────────

run('admin POST creates a tier with multiple reward options, each independently retrievable via GET with its claimCount', async () => {
  const admin = await mkAdmin()
  const ctoon = await mkCtoon(prisma)
  const body = {
    name: `Multi ${tag()}`, sortOrder: nextSortOrder(), pointThreshold: 777,
    options: [
      { label: 'Points Only', points: 100 },
      { label: 'cToon Bundle', ctoons: [{ ctoonId: ctoon.id, quantity: 2 }] },
    ],
  }
  const createRes = await api.call('post', '/api/admin/cmoon-prestige-rank-tiers', { userId: admin.id, body })
  assert.equal(createRes.status, 200, JSON.stringify(createRes.body))
  const tierId = createRes.body.id

  const listRes = await api.call('get', '/api/admin/cmoon-prestige-rank-tiers', { userId: admin.id })
  assert.equal(listRes.status, 200)
  const tier = listRes.body.tiers.find(t => t.id === tierId)
  assert.ok(tier)
  assert.equal(tier.options.length, 2)
  assert.ok(tier.options.every(o => o.claimCount === 0))
  const ctoonOpt = tier.options.find(o => o.label === 'cToon Bundle')
  assert.equal(ctoonOpt.ctoons[0].quantity, 2)
  assert.equal(ctoonOpt.ctoons[0].name, ctoon.name)
})

run('admin POST rejects an empty options array and a non-existent reward ref', async () => {
  const admin = await mkAdmin()
  const noOptions = await api.call('post', '/api/admin/cmoon-prestige-rank-tiers', {
    userId: admin.id, body: { name: `X ${tag()}`, sortOrder: nextSortOrder(), pointThreshold: 1, options: [] },
  })
  assert.equal(noOptions.status, 400)

  const badRef = await api.call('post', '/api/admin/cmoon-prestige-rank-tiers', {
    userId: admin.id,
    body: { name: `Y ${tag()}`, sortOrder: nextSortOrder(), pointThreshold: 1, options: [{ label: 'Bad', ctoons: [{ ctoonId: 'does-not-exist', quantity: 1 }] }] },
  })
  assert.equal(badRef.status, 400)
})

run('admin PUT blocks removing an option that a player has already claimed, but allows editing an untouched option\'s contents', async () => {
  const admin = await mkAdmin()
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const ctoonA = await mkCtoon(prisma)
  const ctoonB = await mkCtoon(prisma)
  const createRes = await api.call('post', '/api/admin/cmoon-prestige-rank-tiers', {
    userId: admin.id,
    body: {
      name: `Edit ${tag()}`, sortOrder: nextSortOrder(), pointThreshold: 50,
      options: [{ label: 'Claimed Option', points: 10 }, { label: 'Untouched Option', ctoons: [{ ctoonId: ctoonA.id, quantity: 1 }] }],
    },
  })
  const tierId = createRes.body.id
  const listRes = await api.call('get', '/api/admin/cmoon-prestige-rank-tiers', { userId: admin.id })
  const tier = listRes.body.tiers.find(t => t.id === tierId)
  const claimedOption = tier.options.find(o => o.label === 'Claimed Option')
  const untouchedOption = tier.options.find(o => o.label === 'Untouched Option')

  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 100 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)
  await claimCMoonPrestigeRankReward(user.id, tierId, claimedOption.id)

  // Try to remove the claimed option entirely (submit only the untouched one) — must 409.
  const blocked = await api.call('put', `/api/admin/cmoon-prestige-rank-tiers/${tierId}`, {
    userId: admin.id,
    body: { name: tier.name, sortOrder: tier.sortOrder, pointThreshold: tier.pointThreshold, options: [{ id: untouchedOption.id, label: 'Untouched Option', ctoons: [{ ctoonId: ctoonA.id, quantity: 1 }] }] },
  })
  assert.equal(blocked.status, 409)

  // Editing the UNTOUCHED option's own contents (while keeping the claimed one present) must succeed.
  const edited = await api.call('put', `/api/admin/cmoon-prestige-rank-tiers/${tierId}`, {
    userId: admin.id,
    body: {
      name: tier.name, sortOrder: tier.sortOrder, pointThreshold: tier.pointThreshold,
      options: [
        { id: claimedOption.id, label: 'Claimed Option', points: 10 },
        { id: untouchedOption.id, label: 'Untouched Option Renamed', ctoons: [{ ctoonId: ctoonB.id, quantity: 5 }] },
      ],
    },
  })
  assert.equal(edited.status, 200, JSON.stringify(edited.body))

  const after1 = await api.call('get', '/api/admin/cmoon-prestige-rank-tiers', { userId: admin.id })
  const refreshed = after1.body.tiers.find(t => t.id === tierId).options.find(o => o.id === untouchedOption.id)
  assert.equal(refreshed.label, 'Untouched Option Renamed')
  assert.equal(refreshed.ctoons[0].ctoonId, ctoonB.id)
  assert.equal(refreshed.ctoons[0].quantity, 5)
})

run('admin DELETE is blocked once any player has reached the tier, via both tierHolderCount and the endpoint itself', async () => {
  const admin = await mkAdmin()
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const tier = await mkPrestigeTier({ pointThreshold: 10 })
  await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'Opt', points: 5 } })
  await provisionTierAcrossPrestigeCMoons(tier.id)

  assert.equal(await tierHolderCount(tier.id), 0)
  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 10 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)
  assert.equal(await tierHolderCount(tier.id), 1, 'reaching a tier (even before claiming) must count as a holder')

  const deleteRes = await api.call('delete', `/api/admin/cmoon-prestige-rank-tiers/${tier.id}`, { userId: admin.id })
  assert.equal(deleteRes.status, 409)
  assert.ok(await prisma.cMoonPrestigeRankTier.findUnique({ where: { id: tier.id } }), 'the tier must still exist')

  const direct = await deleteTierAndProvisionedRows(tier.id)
  assert.equal(direct.ok, false)
  assert.equal(direct.holders, 1)
})

// ── Player-facing endpoints ─────────────────────────────────────────────────────────────────

run('GET prestige-rank-claims returns only the pending claims for the given cMoon\'s own mirrored tiers, with full option display data; empty for a non-member or non-prestige cMoon', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const otherPrestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const normalCMoon = await mkCMoon()
  const tier = await mkPrestigeTier({ pointThreshold: 20 })
  const avatar = await mkAvatar()
  await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'Pick Me', avatars: { create: [{ avatarId: avatar.id }] } } })
  await provisionTierAcrossPrestigeCMoons(tier.id)

  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 100 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)

  const ok = await api.call('get', `/api/cmoon/${prestigeCMoon.id}/prestige-rank-claims`, { userId: user.id })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.claims.length, 1)
  assert.equal(ok.body.claims[0].rankName, tier.name)
  assert.equal(ok.body.claims[0].options[0].label, 'Pick Me')
  assert.equal(ok.body.claims[0].options[0].avatars[0].label, avatar.label)

  const wrongCMoon = await api.call('get', `/api/cmoon/${otherPrestigeCMoon.id}/prestige-rank-claims`, { userId: user.id })
  assert.deepEqual(wrongCMoon.body.claims, [], 'a pending claim must only surface on the cMoon whose ladder it belongs to')

  const notPrestige = await mkUser(prisma)
  await prisma.user.update({ where: { id: notPrestige.id }, data: { cMoonId: normalCMoon.id } })
  const normalRes = await api.call('get', `/api/cmoon/${normalCMoon.id}/prestige-rank-claims`, { userId: notPrestige.id })
  assert.deepEqual(normalRes.body.claims, [])
})

run('GET prestige-rank-progress returns the FULL ladder (locked, reached, and claimed tiers alike) for a member of this prestige cMoon, and an empty ladder for a non-prestige cMoon', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const normalCMoon = await mkCMoon()
  const locked = await mkPrestigeTier({ pointThreshold: 1000 })
  const reached = await mkPrestigeTier({ pointThreshold: 10 })
  const claimedTier = await mkPrestigeTier({ pointThreshold: 5 })
  await prisma.cMoonPrestigeRankOption.create({ data: { tierId: locked.id, label: 'Locked Opt', points: 1 } })
  await prisma.cMoonPrestigeRankOption.create({ data: { tierId: reached.id, label: 'Reached Opt', points: 2 } })
  const claimedOption = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: claimedTier.id, label: 'Claimed Opt', points: 3 } })
  await provisionTierAcrossPrestigeCMoons(locked.id)
  await provisionTierAcrossPrestigeCMoons(reached.id)
  await provisionTierAcrossPrestigeCMoons(claimedTier.id)

  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 20 } })
  await maybeRecordCMoonPrestigeRankReach(user.id)
  await claimCMoonPrestigeRankReward(user.id, claimedTier.id, claimedOption.id)

  const res = await api.call('get', `/api/cmoon/${prestigeCMoon.id}/prestige-rank-progress`, { userId: user.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.isMember, true)
  assert.equal(res.body.isPrestigeCMoon, true)
  assert.equal(res.body.cMoonPoints, 20)
  assert.equal(res.body.tiers.length, 3, 'every tier mirrored onto this cMoon must be listed, not just the claimable one')

  const byId = Object.fromEntries(res.body.tiers.map(t => [t.id, t]))
  assert.equal(byId[locked.id].reached, false)
  assert.equal(byId[locked.id].claimed, false)
  assert.equal(byId[locked.id].options[0].label, 'Locked Opt')
  assert.equal(byId[reached.id].reached, true)
  assert.equal(byId[reached.id].claimed, false, 'reached but not yet claimed must be distinguishable from claimed')
  assert.equal(byId[claimedTier.id].reached, true)
  assert.equal(byId[claimedTier.id].claimed, true)
  assert.equal(byId[claimedTier.id].claimedOptionId, claimedOption.id)

  const normalRes = await api.call('get', `/api/cmoon/${normalCMoon.id}/prestige-rank-progress`, { userId: user.id })
  assert.equal(normalRes.status, 200)
  assert.equal(normalRes.body.isPrestigeCMoon, false)
  assert.deepEqual(normalRes.body.tiers, [])
})

run('GET prestige-rank-progress reports isMember false and cMoonPoints 0 for a non-member, but still lists the full ladder', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const otherCMoon = await mkCMoon()
  const tier = await mkPrestigeTier({ pointThreshold: 10 })
  await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'Opt', points: 1 } })
  await provisionTierAcrossPrestigeCMoons(tier.id)

  const outsider = await mkUser(prisma)
  await prisma.user.update({ where: { id: outsider.id }, data: { cMoonId: otherCMoon.id, cMoonPoints: 99999 } })

  const res = await api.call('get', `/api/cmoon/${prestigeCMoon.id}/prestige-rank-progress`, { userId: outsider.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.isMember, false)
  assert.equal(res.body.cMoonPoints, 0)
  assert.equal(res.body.tiers.length, 1)
  assert.equal(res.body.tiers[0].reached, false, 'a non-member has no claim row for this ladder regardless of their own cMoonPoints elsewhere')
})

run('POST prestige-rank-claim claims the reward over HTTP and returns 403/409/400 for NOT_REACHED/ALREADY_CLAIMED/INVALID_OPTION', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const tier = await mkPrestigeTier({ pointThreshold: 10 })
  const option = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: tier.id, label: 'HTTP Opt', points: 15 } })
  const secondTier = await mkPrestigeTier({ pointThreshold: 10 })
  await prisma.cMoonPrestigeRankOption.create({ data: { tierId: secondTier.id, label: 'Second Opt', points: 5 } })
  await provisionTierAcrossPrestigeCMoons(tier.id)
  await provisionTierAcrossPrestigeCMoons(secondTier.id)

  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: prestigeCMoon.id, cMoonPoints: 10 } })

  const tooEarly = await api.call('post', '/api/cmoon/prestige-rank-claim', { userId: user.id, body: { tierId: tier.id, optionId: option.id } })
  assert.equal(tooEarly.status, 403)

  await maybeRecordCMoonPrestigeRankReach(user.id)
  const ok = await api.call('post', '/api/cmoon/prestige-rank-claim', { userId: user.id, body: { tierId: tier.id, optionId: option.id } })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.label, 'HTTP Opt')

  const again = await api.call('post', '/api/cmoon/prestige-rank-claim', { userId: user.id, body: { tierId: tier.id, optionId: option.id } })
  assert.equal(again.status, 409)

  const otherTier = await mkPrestigeTier({ pointThreshold: 999999 })
  const otherOption = await prisma.cMoonPrestigeRankOption.create({ data: { tierId: otherTier.id, label: 'Other', points: 1 } })
  // secondTier is reached-but-unclaimed — using otherTier's option against it must be
  // INVALID_OPTION (400), not confused with the already-claimed `tier` above (409).
  const invalid = await api.call('post', '/api/cmoon/prestige-rank-claim', { userId: user.id, body: { tierId: secondTier.id, optionId: otherOption.id } })
  assert.equal(invalid.status, 400)
})

// ── Prestige exemption from claimAchievementReward's cross-cMoon TIER_ALREADY_CLAIMED guard ──

run('claimAchievementReward lets a player re-claim the SAME universal rank tier\'s reward after prestiging into a prestige cMoon and re-climbing it, but still blocks an ordinary cross-cMoon re-claim', async () => {
  // Unlike CMoonPrestigeRankTier (this file's own new, self-contained tables — Cascade all the
  // way down, so leftover rows never block an unrelated test's cleanup), CMoonRankTier is the
  // pre-existing UNIVERSAL ladder: syncTierAcrossCMoons provisions a CMoonRank + Achievement
  // onto EVERY cMoon that exists right now — not just the 3 made below, but also every cMoon
  // this file's OTHER tests left behind (mkCMoon() here is never cleaned up; harmless for them
  // since nothing else references those rows) — and Achievement.cMoonRankId is a Restrict FK.
  // Any OTHER test file that later creates a cMoon through the real admin endpoint (which
  // provisions every existing CMoonRankTier onto it too) and then tries to delete just its own
  // cMoon would hit that Restrict FK if this tier were left behind — so, uniquely for this one
  // test, everything it provisions, across ALL of those cMoons, must be torn down again before
  // it returns.
  const home = await mkCMoon()
  const prestigeDestination = await mkCMoon({ isPrestigeCMoon: true })
  const ordinarySecondCMoon = await mkCMoon()

  const rewardCtoon = await mkCtoon(prisma)
  const rankTier = await prisma.cMoonRankTier.create({
    data: {
      name: `Rank ${tag()}`, sortOrder: nextSortOrder(), pointThreshold: 50,
      rewardCtoons: { create: [{ ctoonId: rewardCtoon.id }] },
    },
  })
  try {
    await syncTierAcrossCMoonsAndRun(rankTier, home, prestigeDestination, ordinarySecondCMoon)
  } finally {
    // Achievement cascades away AchievementUser/AchievementClaim/AchievementClaimOption/
    // AchievementReward; CMoonRank.tierId is also Restrict, so it must go too (scoped to this
    // tier, across every cMoon it was provisioned onto — not just the 3 made above) before the
    // tier itself can be deleted. The cMoons themselves are left alone: cleaning those up isn't
    // this test's job, and this file's other tests leak them the same way.
    await prisma.achievement.deleteMany({ where: { cMoonRankTierId: rankTier.id } })
    await prisma.cMoonRank.deleteMany({ where: { tierId: rankTier.id } })
    await prisma.cMoonRankTier.delete({ where: { id: rankTier.id } })
  }
})

async function syncTierAcrossCMoonsAndRun(rankTier, home, prestigeDestination, ordinarySecondCMoon) {
  await syncTierAcrossCMoons(rankTier.id)

  const homeAchievement = await prisma.achievement.findFirstOrThrow({
    where: { cMoonRankTierId: rankTier.id, cMoonRank: { cMoonId: home.id } },
    include: { claimOptions: true },
  })
  const prestigeAchievement = await prisma.achievement.findFirstOrThrow({
    where: { cMoonRankTierId: rankTier.id, cMoonRank: { cMoonId: prestigeDestination.id } },
    include: { claimOptions: true },
  })
  const ordinaryAchievement = await prisma.achievement.findFirstOrThrow({
    where: { cMoonRankTierId: rankTier.id, cMoonRank: { cMoonId: ordinarySecondCMoon.id } },
    include: { claimOptions: true },
  })

  // Player A: reaches + claims the tier in their HOME cMoon, then prestiges (new cMoon,
  // cMoonPoints reset to 0, re-climbs back up to the SAME tier) and must be able to claim it
  // again in the prestige cMoon's own copy — the intended, repeatable payoff of prestiging.
  const playerA = await mkUser(prisma)
  await prisma.achievementUser.create({ data: { achievementId: homeAchievement.id, userId: playerA.id } })
  await claimAchievementReward(playerA.id, homeAchievement.id, homeAchievement.claimOptions[0].id)

  await prisma.achievementUser.create({ data: { achievementId: prestigeAchievement.id, userId: playerA.id } })
  const prestigeClaim = await claimAchievementReward(playerA.id, prestigeAchievement.id, prestigeAchievement.claimOptions[0].id)
  assert.ok(prestigeClaim, 'claiming the same tier again via a prestige cMoon\'s own copy must succeed')
  assert.equal(
    await prisma.achievementClaim.count({ where: { userId: playerA.id, achievement: { cMoonRankTierId: rankTier.id } } }),
    2,
    'both the home claim and the prestige re-claim must exist',
  )

  // Player B: same setup, but the SECOND cMoon is an ORDINARY (non-prestige) cMoon — this is
  // exactly the cMoon-hopping exploit the guard exists to close, and must still be blocked.
  const playerB = await mkUser(prisma)
  await prisma.achievementUser.create({ data: { achievementId: homeAchievement.id, userId: playerB.id } })
  await claimAchievementReward(playerB.id, homeAchievement.id, homeAchievement.claimOptions[0].id)

  await prisma.achievementUser.create({ data: { achievementId: ordinaryAchievement.id, userId: playerB.id } })
  await assert.rejects(
    () => claimAchievementReward(playerB.id, ordinaryAchievement.id, ordinaryAchievement.claimOptions[0].id),
    (err) => err.code === 'TIER_ALREADY_CLAIMED',
    'hopping between two ORDINARY cMoons must still be blocked from re-claiming the same tier',
  )
}
