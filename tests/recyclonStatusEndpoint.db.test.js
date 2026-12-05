// Real-Postgres coverage for server/api/czone/recyclon/status.get.js — the player-facing
// "what do I get for recycling, and how much have I recycled" view surfaced from My cWorld's
// Recyclon button. Exercises lifetime donationCount, the flat per-donation reward, per-threshold
// milestone progress, and the caller's own recycle history (never another player's).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'
import { DEFAULT_RECYCLON_CIRCULATION_FLOOR } from '../server/utils/recyclonRecycle.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const statusHandler = (await import('../server/api/czone/recyclon/status.get.js')).default
  api = await startApi([{ method: 'get', path: '/api/czone/recyclon/status', handler: statusHandler }])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

run('rejects an unauthenticated caller', async () => {
  const res = await api.call('get', '/api/czone/recyclon/status', {})
  assert.equal(res.status, 401)
})

run('a player with no recycles yet gets a zeroed, empty-history response', async () => {
  const player = await mkUser(prisma)
  const res = await api.call('get', '/api/czone/recyclon/status', { userId: player.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.donationCount, 0)
  assert.equal(res.body.perDonationReward, null)
  assert.deepEqual(res.body.history, [])
  assert.equal(res.body.circulationFloor, DEFAULT_RECYCLON_CIRCULATION_FLOOR)
})

run('reports lifetime donationCount and only the caller\'s own history, newest first', async () => {
  const player = await mkUser(prisma)
  const otherPlayer = await mkUser(prisma)
  const ctoonA = await mkCtoon(prisma, { name: 'Older Recycle' })
  const ctoonB = await mkCtoon(prisma, { name: 'Newer Recycle' })

  const ucA = await mkUserCtoon(prisma, player.id, ctoonA.id, { mintNumber: 1 })
  await prisma.recyclonRecycle.create({
    data: { userId: player.id, ctoonId: ctoonA.id, userCtoonId: ucA.id, mintNumber: 1, recycledAt: new Date(Date.now() - 60000) }
  })
  const ucB = await mkUserCtoon(prisma, player.id, ctoonB.id, { mintNumber: 2 })
  await prisma.recyclonRecycle.create({
    data: { userId: player.id, ctoonId: ctoonB.id, userCtoonId: ucB.id, mintNumber: 2 }
  })

  // Another player's recycle must never leak into this player's history or count.
  const ctoonC = await mkCtoon(prisma)
  const ucC = await mkUserCtoon(prisma, otherPlayer.id, ctoonC.id, { mintNumber: 9 })
  await prisma.recyclonRecycle.create({ data: { userId: otherPlayer.id, ctoonId: ctoonC.id, userCtoonId: ucC.id, mintNumber: 9 } })

  const res = await api.call('get', '/api/czone/recyclon/status', { userId: player.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.donationCount, 2)
  assert.equal(res.body.history.length, 2)
  assert.equal(res.body.history[0].ctoon.name, 'Newer Recycle', 'most recently recycled first')
  assert.equal(res.body.history[1].ctoon.name, 'Older Recycle')
  assert.equal(res.body.history[0].mintNumber, 2)
})

run('surfaces the configured flat per-donation reward', async () => {
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', perDonationRewardType: 'POINTS', perDonationRewardAmount: 15 },
    update: { perDonationRewardType: 'POINTS', perDonationRewardAmount: 15 }
  })
  try {
    const player = await mkUser(prisma)
    const res = await api.call('get', '/api/czone/recyclon/status', { userId: player.id })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.perDonationReward, { type: 'POINTS', amount: 15 })
  } finally {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { perDonationRewardType: 'NONE', perDonationRewardAmount: null } })
  }
})

run('groups milestone reward rows by threshold and reports this player\'s own progress toward each', async () => {
  const rewardA = await prisma.reOrbitRecyclonDonationReward.create({ data: { threshold: 5, rewardType: 'POINTS', amount: 200 } })
  const rewardB = await prisma.reOrbitRecyclonDonationReward.create({ data: { threshold: 5, rewardType: 'POINTS', amount: 999 } })
  try {
    const player = await mkUser(prisma)
    for (let i = 0; i < 12; i++) {
      const ctoon = await mkCtoon(prisma)
      const uc = await mkUserCtoon(prisma, player.id, ctoon.id, { mintNumber: i + 1 })
      await prisma.recyclonRecycle.create({ data: { userId: player.id, ctoonId: ctoon.id, userCtoonId: uc.id, mintNumber: i + 1 } })
    }

    const res = await api.call('get', '/api/czone/recyclon/status', { userId: player.id })
    assert.equal(res.status, 200)
    assert.equal(res.body.donationCount, 12)
    assert.equal(res.body.milestones.length, 1, 'both reward rows at threshold 5 collapse into one milestone entry')
    const m = res.body.milestones[0]
    assert.equal(m.threshold, 5)
    assert.equal(m.rewards.length, 2)
    // 12 recycles / threshold 5 -> reached twice (at 5 and 10), 2/5 progress toward the next at 15.
    assert.equal(m.timesReached, 2)
    assert.equal(m.progress, 2)
    assert.equal(m.remaining, 3)
  } finally {
    await prisma.reOrbitRecyclonDonationReward.deleteMany({ where: { id: { in: [rewardA.id, rewardB.id] } } })
  }
})
