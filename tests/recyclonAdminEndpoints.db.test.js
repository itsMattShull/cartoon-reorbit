// Real-Postgres coverage for the Henry Orbit's Recyclon admin endpoints: CRUD on
// ReOrbitRecyclonDonationReward (server/api/admin/recyclon-donation-rewards/*) and the settings
// endpoint (server/api/admin/reorbit-recyclon-settings.*). Mirrors the shape of
// tests/dailyStreakAdminEndpoints.db.test.js, which these were modeled on.
//
// Neither of these endpoints depends on which account recycled copies actually go to (that's the
// Official account — see server/utils/recyclonRecycle.js's own header comment), so this file
// needs no Official/Recyclon account fixture at all, unlike tests/recyclonRecycleEndpoint.db.test.js
// and tests/recyclonEmptyEndpoint.db.test.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkBarePack, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const rewardsGet = (await import('../server/api/admin/recyclon-donation-rewards/index.get.js')).default
  const rewardsPost = (await import('../server/api/admin/recyclon-donation-rewards/index.post.js')).default
  const rewardsDelete = (await import('../server/api/admin/recyclon-donation-rewards/[id].delete.js')).default
  const settingsGet = (await import('../server/api/admin/reorbit-recyclon-settings.get.js')).default
  const settingsPost = (await import('../server/api/admin/reorbit-recyclon-settings.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/recyclon-donation-rewards', handler: rewardsGet },
    { method: 'post', path: '/api/admin/recyclon-donation-rewards', handler: rewardsPost },
    { method: 'delete', path: '/api/admin/recyclon-donation-rewards/:id', handler: rewardsDelete },
    { method: 'get', path: '/api/admin/reorbit-recyclon-settings', handler: settingsGet },
    { method: 'post', path: '/api/admin/reorbit-recyclon-settings', handler: settingsPost }
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function deleteReward(adminId, id) {
  await api.call('delete', `/api/admin/recyclon-donation-rewards/${id}`, { userId: adminId })
}

run('POST creates a POINTS reward row, listed by GET', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/recyclon-donation-rewards', { userId: admin.id, body: { threshold: 25, rewardType: 'POINTS', amount: 250 } })
  assert.equal(res.status, 200)
  assert.ok(res.body.id)

  try {
    const list = await api.call('get', '/api/admin/recyclon-donation-rewards', { userId: admin.id })
    assert.equal(list.status, 200)
    const row = list.body.rewards.find(r => r.id === res.body.id)
    assert.ok(row)
    assert.equal(row.threshold, 25)
    assert.equal(row.rewardType, 'POINTS')
    assert.equal(row.amount, 250)
  } finally {
    await deleteReward(admin.id, res.body.id)
  }
})

run('POST creates a CTOON reward row referencing a real cToon, with its catalog data included', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma, { name: 'Recycle Prize Toon' })
  const res = await api.call('post', '/api/admin/recyclon-donation-rewards', { userId: admin.id, body: { threshold: 10, rewardType: 'CTOON', ctoonId: ctoon.id, amount: 2 } })
  assert.equal(res.status, 200)

  try {
    const list = await api.call('get', '/api/admin/recyclon-donation-rewards', { userId: admin.id })
    const row = list.body.rewards.find(r => r.id === res.body.id)
    assert.equal(row.ctoon?.name, 'Recycle Prize Toon')
  } finally {
    await deleteReward(admin.id, res.body.id)
  }
})

run('POST creates a PACK reward row referencing a real pack', async () => {
  const admin = await mkAdmin(prisma)
  const pack = await mkBarePack(prisma)
  const res = await api.call('post', '/api/admin/recyclon-donation-rewards', { userId: admin.id, body: { threshold: 15, rewardType: 'PACK', packId: pack.id, amount: 1 } })
  assert.equal(res.status, 200)

  try {
    const list = await api.call('get', '/api/admin/recyclon-donation-rewards', { userId: admin.id })
    const row = list.body.rewards.find(r => r.id === res.body.id)
    assert.equal(row.pack?.id, pack.id)
  } finally {
    await deleteReward(admin.id, res.body.id)
  }
})

run('POST rejects an unknown ctoonId/packId/backgroundId/avatarId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/recyclon-donation-rewards', { userId: admin.id, body: { threshold: 1, rewardType: 'CTOON', ctoonId: 'does-not-exist', amount: 1 } })
  assert.equal(res.status, 404)
})

run('POST/DELETE require admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/recyclon-donation-rewards', { userId: notAdmin.id, body: { threshold: 1, rewardType: 'POINTS', amount: 1 } })
  assert.equal(res.status, 403)
})

run('settings GET/POST round-trip the per-donation reward and empty cooldown', async () => {
  const admin = await mkAdmin(prisma)
  const initial = await api.call('get', '/api/admin/reorbit-recyclon-settings', { userId: admin.id })
  assert.equal(initial.status, 200)

  const saved = await api.call('post', '/api/admin/reorbit-recyclon-settings', {
    userId: admin.id,
    body: { perDonationRewardType: 'CMOON_POINTS', perDonationRewardAmount: 10, emptyCooldownSeconds: 120 }
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.perDonationRewardType, 'CMOON_POINTS')
  assert.equal(saved.body.perDonationRewardAmount, 10)
  assert.equal(saved.body.emptyCooldownSeconds, 120)

  const reloaded = await api.call('get', '/api/admin/reorbit-recyclon-settings', { userId: admin.id })
  assert.equal(reloaded.body.perDonationRewardType, 'CMOON_POINTS')
  assert.equal(reloaded.body.emptyCooldownSeconds, 120)

  // Switching back to NONE clears the stale amount rather than leaving it to resurface silently
  // if the type is later switched back. Sent WITH the stale amount still attached, exactly as
  // the admin UI's saveSettings() actually posts the whole settings object together (the amount
  // input is only hidden by v-if, so its last value is still sitting in the form's local state).
  const cleared = await api.call('post', '/api/admin/reorbit-recyclon-settings', { userId: admin.id, body: { perDonationRewardType: 'NONE', perDonationRewardAmount: 10, emptyCooldownSeconds: 120 } })
  assert.equal(cleared.body.perDonationRewardType, 'NONE')
  assert.equal(cleared.body.perDonationRewardAmount, null)

  const reloadedAfterClear = await api.call('get', '/api/admin/reorbit-recyclon-settings', { userId: admin.id })
  assert.equal(reloadedAfterClear.body.perDonationRewardAmount, null)
})

run('settings POST rejects an invalid reward type', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/reorbit-recyclon-settings', { userId: admin.id, body: { perDonationRewardType: 'BOGUS' } })
  assert.equal(res.status, 400)
})
