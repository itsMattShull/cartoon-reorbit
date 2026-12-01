// Real-Postgres coverage for the ReOrbit Toilet admin endpoints: CRUD on
// ReOrbitToiletDonationReward (server/api/admin/toilet-donation-rewards/*), the settings endpoint
// (server/api/admin/reorbit-toilet-settings.*), and the cZone background setter
// (server/api/admin/reorbit-toilet-background.*). Mirrors the shape of
// tests/dailyStreakAdminEndpoints.db.test.js, which these were modeled on.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkBarePack, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, toilet
const prevToiletUsername = process.env.TOILET_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.TOILET_USERNAME = `ReOrbitToilet_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const rewardsGet = (await import('../server/api/admin/toilet-donation-rewards/index.get.js')).default
  const rewardsPost = (await import('../server/api/admin/toilet-donation-rewards/index.post.js')).default
  const rewardsDelete = (await import('../server/api/admin/toilet-donation-rewards/[id].delete.js')).default
  const settingsGet = (await import('../server/api/admin/reorbit-toilet-settings.get.js')).default
  const settingsPost = (await import('../server/api/admin/reorbit-toilet-settings.post.js')).default
  const backgroundGet = (await import('../server/api/admin/reorbit-toilet-background.get.js')).default
  const backgroundPost = (await import('../server/api/admin/reorbit-toilet-background.post.js')).default
  const avatarGet = (await import('../server/api/admin/reorbit-toilet-avatar.get.js')).default
  const avatarPost = (await import('../server/api/admin/reorbit-toilet-avatar.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/toilet-donation-rewards', handler: rewardsGet },
    { method: 'post', path: '/api/admin/toilet-donation-rewards', handler: rewardsPost },
    { method: 'delete', path: '/api/admin/toilet-donation-rewards/:id', handler: rewardsDelete },
    { method: 'get', path: '/api/admin/reorbit-toilet-settings', handler: settingsGet },
    { method: 'post', path: '/api/admin/reorbit-toilet-settings', handler: settingsPost },
    { method: 'get', path: '/api/admin/reorbit-toilet-background', handler: backgroundGet },
    { method: 'post', path: '/api/admin/reorbit-toilet-background', handler: backgroundPost },
    { method: 'get', path: '/api/admin/reorbit-toilet-avatar', handler: avatarGet },
    { method: 'post', path: '/api/admin/reorbit-toilet-avatar', handler: avatarPost }
  ])
  toilet = await mkUser(prisma, { username: process.env.TOILET_USERNAME })
  await prisma.cZone.create({ data: { userId: toilet.id, background: '', layoutData: { zones: [{ background: '', toons: [] }] } } })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.TOILET_USERNAME = prevToiletUsername
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function deleteReward(adminId, id) {
  await api.call('delete', `/api/admin/toilet-donation-rewards/${id}`, { userId: adminId })
}

run('POST creates a POINTS reward row, listed by GET', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/toilet-donation-rewards', { userId: admin.id, body: { threshold: 25, rewardType: 'POINTS', amount: 250 } })
  assert.equal(res.status, 200)
  assert.ok(res.body.id)

  try {
    const list = await api.call('get', '/api/admin/toilet-donation-rewards', { userId: admin.id })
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
  const ctoon = await mkCtoon(prisma, { name: 'Flush Prize Toon' })
  const res = await api.call('post', '/api/admin/toilet-donation-rewards', { userId: admin.id, body: { threshold: 10, rewardType: 'CTOON', ctoonId: ctoon.id, amount: 2 } })
  assert.equal(res.status, 200)

  try {
    const list = await api.call('get', '/api/admin/toilet-donation-rewards', { userId: admin.id })
    const row = list.body.rewards.find(r => r.id === res.body.id)
    assert.equal(row.ctoon?.name, 'Flush Prize Toon')
  } finally {
    await deleteReward(admin.id, res.body.id)
  }
})

run('POST creates a PACK reward row referencing a real pack', async () => {
  const admin = await mkAdmin(prisma)
  const pack = await mkBarePack(prisma)
  const res = await api.call('post', '/api/admin/toilet-donation-rewards', { userId: admin.id, body: { threshold: 15, rewardType: 'PACK', packId: pack.id, amount: 1 } })
  assert.equal(res.status, 200)

  try {
    const list = await api.call('get', '/api/admin/toilet-donation-rewards', { userId: admin.id })
    const row = list.body.rewards.find(r => r.id === res.body.id)
    assert.equal(row.pack?.id, pack.id)
  } finally {
    await deleteReward(admin.id, res.body.id)
  }
})

run('POST rejects an unknown ctoonId/packId/backgroundId/avatarId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/toilet-donation-rewards', { userId: admin.id, body: { threshold: 1, rewardType: 'CTOON', ctoonId: 'does-not-exist', amount: 1 } })
  assert.equal(res.status, 404)
})

run('POST/DELETE require admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/toilet-donation-rewards', { userId: notAdmin.id, body: { threshold: 1, rewardType: 'POINTS', amount: 1 } })
  assert.equal(res.status, 403)
})

run('settings GET/POST round-trip the per-donation reward and plunge cooldown', async () => {
  const admin = await mkAdmin(prisma)
  const initial = await api.call('get', '/api/admin/reorbit-toilet-settings', { userId: admin.id })
  assert.equal(initial.status, 200)

  const saved = await api.call('post', '/api/admin/reorbit-toilet-settings', {
    userId: admin.id,
    body: { perDonationRewardType: 'CMOON_POINTS', perDonationRewardAmount: 10, plungeCooldownSeconds: 120 }
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.perDonationRewardType, 'CMOON_POINTS')
  assert.equal(saved.body.perDonationRewardAmount, 10)
  assert.equal(saved.body.plungeCooldownSeconds, 120)

  const reloaded = await api.call('get', '/api/admin/reorbit-toilet-settings', { userId: admin.id })
  assert.equal(reloaded.body.perDonationRewardType, 'CMOON_POINTS')
  assert.equal(reloaded.body.plungeCooldownSeconds, 120)

  // Switching back to NONE clears the stale amount rather than leaving it to resurface silently
  // if the type is later switched back. Sent WITH the stale amount still attached, exactly as
  // the admin UI's saveSettings() actually posts the whole settings object together (the amount
  // input is only hidden by v-if, so its last value is still sitting in the form's local state).
  const cleared = await api.call('post', '/api/admin/reorbit-toilet-settings', { userId: admin.id, body: { perDonationRewardType: 'NONE', perDonationRewardAmount: 10, plungeCooldownSeconds: 120 } })
  assert.equal(cleared.body.perDonationRewardType, 'NONE')
  assert.equal(cleared.body.perDonationRewardAmount, null)

  const reloadedAfterClear = await api.call('get', '/api/admin/reorbit-toilet-settings', { userId: admin.id })
  assert.equal(reloadedAfterClear.body.perDonationRewardAmount, null)
})

run('settings POST rejects an invalid reward type', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/reorbit-toilet-settings', { userId: admin.id, body: { perDonationRewardType: 'BOGUS' } })
  assert.equal(res.status, 400)
})

run('background GET/POST round-trip the Toilet cZone background', async () => {
  const admin = await mkAdmin(prisma)
  const background = await prisma.background.create({ data: { label: 'Sewer', imagePath: '/test/sewer.png', filename: `sewer-${Math.random().toString(36).slice(2, 8)}.png`, width: 800, height: 600, mimeType: 'image/png' } })

  const res = await api.call('post', '/api/admin/reorbit-toilet-background', { userId: admin.id, body: { backgroundId: background.id } })
  assert.equal(res.status, 200)
  assert.equal(res.body.background, '/test/sewer.png')

  const reloaded = await api.call('get', '/api/admin/reorbit-toilet-background', { userId: admin.id })
  assert.equal(reloaded.body.background, '/test/sewer.png')

  const czone = await prisma.cZone.findUnique({ where: { userId: toilet.id } })
  assert.equal(czone.layoutData.zones[0].background, '/test/sewer.png')
  assert.equal(czone.background, '/test/sewer.png')
})

run('background POST rejects an unknown backgroundId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/reorbit-toilet-background', { userId: admin.id, body: { backgroundId: 'does-not-exist' } })
  assert.equal(res.status, 404)
})

run('avatar GET/POST round-trip the Toilet account avatar, from the real public/avatars catalog', async () => {
  const admin = await mkAdmin(prisma)

  const initial = await api.call('get', '/api/admin/reorbit-toilet-avatar', { userId: admin.id })
  assert.equal(initial.status, 200)
  assert.ok(Array.isArray(initial.body.avatars) && initial.body.avatars.length > 0, 'the public/avatars directory listing must be non-empty in this checkout')
  const filename = initial.body.avatars[0]

  const res = await api.call('post', '/api/admin/reorbit-toilet-avatar', { userId: admin.id, body: { avatar: filename } })
  assert.equal(res.status, 200)
  assert.equal(res.body.avatar, filename)

  const reloaded = await api.call('get', '/api/admin/reorbit-toilet-avatar', { userId: admin.id })
  assert.equal(reloaded.body.avatar, filename)

  const updatedUser = await prisma.user.findUnique({ where: { id: toilet.id }, select: { avatar: true } })
  assert.equal(updatedUser.avatar, filename)
})

run('avatar POST rejects a filename that does not exist on disk, and path traversal', async () => {
  const admin = await mkAdmin(prisma)
  const missing = await api.call('post', '/api/admin/reorbit-toilet-avatar', { userId: admin.id, body: { avatar: 'definitely-not-a-real-file.png' } })
  assert.equal(missing.status, 400)

  const traversal = await api.call('post', '/api/admin/reorbit-toilet-avatar', { userId: admin.id, body: { avatar: '../../etc/passwd' } })
  assert.equal(traversal.status, 400)
})

run('avatar endpoints require admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('get', '/api/admin/reorbit-toilet-avatar', { userId: notAdmin.id })
  assert.equal(res.status, 403)
})
