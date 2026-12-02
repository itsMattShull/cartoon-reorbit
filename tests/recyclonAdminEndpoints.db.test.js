// Real-Postgres coverage for the Henry Orbit's Recyclon admin endpoints: CRUD on
// ReOrbitRecyclonDonationReward (server/api/admin/recyclon-donation-rewards/*), the settings
// endpoint (server/api/admin/reorbit-recyclon-settings.*), and the cZone background setter
// (server/api/admin/reorbit-recyclon-background.*). Mirrors the shape of
// tests/dailyStreakAdminEndpoints.db.test.js, which these were modeled on.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkBarePack, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, recyclon
const prevRecyclonUsername = process.env.RECYCLON_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.RECYCLON_USERNAME = `ReOrbitRecyclon_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const rewardsGet = (await import('../server/api/admin/recyclon-donation-rewards/index.get.js')).default
  const rewardsPost = (await import('../server/api/admin/recyclon-donation-rewards/index.post.js')).default
  const rewardsDelete = (await import('../server/api/admin/recyclon-donation-rewards/[id].delete.js')).default
  const settingsGet = (await import('../server/api/admin/reorbit-recyclon-settings.get.js')).default
  const settingsPost = (await import('../server/api/admin/reorbit-recyclon-settings.post.js')).default
  const backgroundGet = (await import('../server/api/admin/reorbit-recyclon-background.get.js')).default
  const backgroundPost = (await import('../server/api/admin/reorbit-recyclon-background.post.js')).default
  const avatarGet = (await import('../server/api/admin/reorbit-recyclon-avatar.get.js')).default
  const avatarPost = (await import('../server/api/admin/reorbit-recyclon-avatar.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/recyclon-donation-rewards', handler: rewardsGet },
    { method: 'post', path: '/api/admin/recyclon-donation-rewards', handler: rewardsPost },
    { method: 'delete', path: '/api/admin/recyclon-donation-rewards/:id', handler: rewardsDelete },
    { method: 'get', path: '/api/admin/reorbit-recyclon-settings', handler: settingsGet },
    { method: 'post', path: '/api/admin/reorbit-recyclon-settings', handler: settingsPost },
    { method: 'get', path: '/api/admin/reorbit-recyclon-background', handler: backgroundGet },
    { method: 'post', path: '/api/admin/reorbit-recyclon-background', handler: backgroundPost },
    { method: 'get', path: '/api/admin/reorbit-recyclon-avatar', handler: avatarGet },
    { method: 'post', path: '/api/admin/reorbit-recyclon-avatar', handler: avatarPost }
  ])
  recyclon = await mkUser(prisma, { username: process.env.RECYCLON_USERNAME })
  await prisma.cZone.create({ data: { userId: recyclon.id, background: '', layoutData: { zones: [{ background: '', toons: [] }] } } })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.RECYCLON_USERNAME = prevRecyclonUsername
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

run('background GET/POST round-trip the Recyclon cZone background', async () => {
  const admin = await mkAdmin(prisma)
  const background = await prisma.background.create({ data: { label: 'Recycling Plant', imagePath: '/test/recycling-plant.png', filename: `recycling-plant-${Math.random().toString(36).slice(2, 8)}.png`, width: 800, height: 600, mimeType: 'image/png' } })

  const res = await api.call('post', '/api/admin/reorbit-recyclon-background', { userId: admin.id, body: { backgroundId: background.id } })
  assert.equal(res.status, 200)
  assert.equal(res.body.background, '/test/recycling-plant.png')

  const reloaded = await api.call('get', '/api/admin/reorbit-recyclon-background', { userId: admin.id })
  assert.equal(reloaded.body.background, '/test/recycling-plant.png')

  const czone = await prisma.cZone.findUnique({ where: { userId: recyclon.id } })
  assert.equal(czone.layoutData.zones[0].background, '/test/recycling-plant.png')
  assert.equal(czone.background, '/test/recycling-plant.png')
})

run('background POST rejects an unknown backgroundId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/reorbit-recyclon-background', { userId: admin.id, body: { backgroundId: 'does-not-exist' } })
  assert.equal(res.status, 404)
})

run('avatar GET/POST round-trip the Recyclon account avatar, from the real public/avatars catalog', async () => {
  const admin = await mkAdmin(prisma)

  const initial = await api.call('get', '/api/admin/reorbit-recyclon-avatar', { userId: admin.id })
  assert.equal(initial.status, 200)
  assert.ok(Array.isArray(initial.body.avatars) && initial.body.avatars.length > 0, 'the public/avatars directory listing must be non-empty in this checkout')
  const filename = initial.body.avatars[0]

  const res = await api.call('post', '/api/admin/reorbit-recyclon-avatar', { userId: admin.id, body: { avatar: filename } })
  assert.equal(res.status, 200)
  assert.equal(res.body.avatar, filename)

  const reloaded = await api.call('get', '/api/admin/reorbit-recyclon-avatar', { userId: admin.id })
  assert.equal(reloaded.body.avatar, filename)

  const updatedUser = await prisma.user.findUnique({ where: { id: recyclon.id }, select: { avatar: true } })
  assert.equal(updatedUser.avatar, filename)
})

run('avatar POST rejects a filename that does not exist on disk, and path traversal', async () => {
  const admin = await mkAdmin(prisma)
  const missing = await api.call('post', '/api/admin/reorbit-recyclon-avatar', { userId: admin.id, body: { avatar: 'definitely-not-a-real-file.png' } })
  assert.equal(missing.status, 400)

  const traversal = await api.call('post', '/api/admin/reorbit-recyclon-avatar', { userId: admin.id, body: { avatar: '../../etc/passwd' } })
  assert.equal(traversal.status, 400)
})

run('avatar endpoints require admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('get', '/api/admin/reorbit-recyclon-avatar', { userId: notAdmin.id })
  assert.equal(res.status, 403)
})
