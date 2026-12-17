// Real-Postgres coverage for the standalone "Upload Avatar" admin tool
// (server/api/admin/avatar-catalog/*), which manages the whole Avatar catalog regardless of
// which page created a row, and for the new PUBLIC visibility tier that lets a player pick an
// avatar with no UserAvatar ownership row (server/api/avatars.get.js,
// server/api/auth/set-avatar.post.js) — mirroring the existing Background/BackgroundVisibility
// PUBLIC pattern.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, TINY_PNG
const rand = () => randomUUID().slice(0, 8)

const mkAdmin = (p) => mkUser(p, { username: `admin_${rand()}` }).then(u =>
  p.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

function mkAvatar(p, over = {}) {
  const t = rand()
  return p.avatar.create({
    data: { filename: `test-avatar-${t}.png`, imagePath: `/avatars/test-avatar-${t}.png`, width: 256, height: 256, mimeType: 'image/png', ...over }
  })
}

async function uploadAvatarAs(adminId, { label, visibility } = {}) {
  const fd = new FormData()
  fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'a.png')
  if (label) fd.append('label', label)
  if (visibility) fd.append('visibility', visibility)
  const res = await fetch(`${api.base}/api/admin/avatar-catalog`, { method: 'POST', headers: { cookie: `testUser=${adminId}` }, body: fd })
  const body = await res.json()
  return { status: res.status, body }
}

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())

  // server/api/avatars.get.js and server/api/auth/set-avatar.post.js rely on Nitro's build-time
  // auto-import of these h3 helpers (unlike every admin handler above, which imports them
  // explicitly) — stub them as globals so importing those two files directly here works the
  // same way it does under Nitro.
  const { defineEventHandler, readBody, createError } = await import('h3')
  Object.assign(globalThis, { defineEventHandler, readBody, createError })

  const h = async (rel) => (await import(rel)).default
  api = await startApi([
    { method: 'get', path: '/api/admin/avatar-catalog', handler: await h('../server/api/admin/avatar-catalog/index.get.js') },
    { method: 'post', path: '/api/admin/avatar-catalog', handler: await h('../server/api/admin/avatar-catalog/index.post.js') },
    { method: 'patch', path: '/api/admin/avatar-catalog/:id', handler: await h('../server/api/admin/avatar-catalog/[id].patch.js') },
    { method: 'delete', path: '/api/admin/avatar-catalog/:id', handler: await h('../server/api/admin/avatar-catalog/[id].delete.js') },
    { method: 'get', path: '/api/admin/avatar-catalog/:id/usage', handler: await h('../server/api/admin/avatar-catalog/[id]/usage.get.js') },
    { method: 'get', path: '/api/avatars', handler: await h('../server/api/avatars.get.js') },
    { method: 'post', path: '/api/auth/set-avatar', handler: await h('../server/api/auth/set-avatar.post.js') }
  ])
  await mkdir(path.resolve('public/avatars'), { recursive: true })
  const sharp = (await import('sharp')).default
  TINY_PNG = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer()
})

after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

// ── GET /api/admin/avatar-catalog: lists every visibility, unlike avatars.get.js ──────────

run('lists avatars of every visibility, newest first', async () => {
  const admin = await mkAdmin(prisma)
  const pub = await mkAvatar(prisma, { visibility: 'PUBLIC' })
  const normal = await mkAvatar(prisma, { visibility: 'NORMAL' })
  const codeOnly = await mkAvatar(prisma, { visibility: 'CODE_ONLY' })
  const official = await mkAvatar(prisma, { visibility: 'OFFICIAL_ONLY' })

  const res = await api.call('get', '/api/admin/avatar-catalog', { userId: admin.id })
  assert.equal(res.status, 200)
  const ids = res.body.map(a => a.id)
  for (const a of [pub, normal, codeOnly, official]) assert.ok(ids.includes(a.id))
})

run('is refused to a non-admin', async () => {
  const user = await mkUser(prisma)
  const res = await api.call('get', '/api/admin/avatar-catalog', { userId: user.id })
  assert.equal(res.status, 403)
})

// ── POST /api/admin/avatar-catalog: 3-way visibility on create ────────────────────────────

run('creates a PUBLIC avatar by default', async () => {
  const admin = await mkAdmin(prisma)
  const { status, body } = await uploadAvatarAs(admin.id, { label: 'Default' })
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.visibility, 'PUBLIC')
  await unlink(path.resolve('public/avatars', body.filename)).catch(() => {})
})

run('creates a NORMAL (prize-only) avatar when visibility=prize-only', async () => {
  const admin = await mkAdmin(prisma)
  const { status, body } = await uploadAvatarAs(admin.id, { visibility: 'prize-only' })
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.visibility, 'NORMAL')
  await unlink(path.resolve('public/avatars', body.filename)).catch(() => {})
})

run('creates a CODE_ONLY avatar when visibility=code-only', async () => {
  const admin = await mkAdmin(prisma)
  const { status, body } = await uploadAvatarAs(admin.id, { visibility: 'code-only' })
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.visibility, 'CODE_ONLY')
  await unlink(path.resolve('public/avatars', body.filename)).catch(() => {})
})

// ── PATCH /api/admin/avatar-catalog/:id ────────────────────────────────────────────────────

run('updates label and visibility', async () => {
  const admin = await mkAdmin(prisma)
  const avatar = await mkAvatar(prisma, { visibility: 'NORMAL', label: 'Old' })
  const res = await api.call('patch', `/api/admin/avatar-catalog/${avatar.id}`, {
    userId: admin.id, body: { label: 'New', visibility: 'PUBLIC' }
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.label, 'New')
  assert.equal(res.body.visibility, 'PUBLIC')
})

run('rejects an invalid visibility value', async () => {
  const admin = await mkAdmin(prisma)
  const avatar = await mkAvatar(prisma)
  const res = await api.call('patch', `/api/admin/avatar-catalog/${avatar.id}`, { userId: admin.id, body: { visibility: 'NOPE' } })
  assert.equal(res.status, 400)
})

// ── DELETE /api/admin/avatar-catalog/:id: blocked while used as a reward ──────────────────

run('delete is blocked while the avatar is assigned as a reward, and succeeds once it is not', async () => {
  const admin = await mkAdmin(prisma)
  const avatar = await mkAvatar(prisma)
  await prisma.cMoonPvpReward.create({ data: { context: 'MATCH_WIN', rewardType: 'AVATAR', avatarId: avatar.id } })

  const blockedUsage = await api.call('get', `/api/admin/avatar-catalog/${avatar.id}/usage`, { userId: admin.id })
  assert.equal(blockedUsage.status, 200)
  assert.equal(blockedUsage.body.blocked, true)
  assert.equal(blockedUsage.body.cMoonPvpRewardCount, 1)

  const blockedDelete = await api.call('delete', `/api/admin/avatar-catalog/${avatar.id}`, { userId: admin.id })
  assert.equal(blockedDelete.status, 409)
  assert.ok(await prisma.avatar.findUnique({ where: { id: avatar.id } }), 'not deleted while in use')

  await prisma.cMoonPvpReward.deleteMany({ where: { avatarId: avatar.id } })

  const usage = await api.call('get', `/api/admin/avatar-catalog/${avatar.id}/usage`, { userId: admin.id })
  assert.equal(usage.body.blocked, false)

  const del = await api.call('delete', `/api/admin/avatar-catalog/${avatar.id}`, { userId: admin.id })
  assert.equal(del.status, 200, JSON.stringify(del.body))
  assert.equal(await prisma.avatar.findUnique({ where: { id: avatar.id } }), null)
})

run('deleting an avatar removes owners (UserAvatar) along with it', async () => {
  const admin = await mkAdmin(prisma)
  const user = await mkUser(prisma)
  const avatar = await mkAvatar(prisma)
  await prisma.userAvatar.create({ data: { userId: user.id, avatarId: avatar.id } })

  const res = await api.call('delete', `/api/admin/avatar-catalog/${avatar.id}`, { userId: admin.id })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(await prisma.userAvatar.count({ where: { avatarId: avatar.id } }), 0)
})

// ── PUBLIC tier: selectable by anyone, no ownership row needed ────────────────────────────

run('/api/avatars lists a PUBLIC catalog avatar for a logged-out caller, but not NORMAL/CODE_ONLY ones', async () => {
  const pub = await mkAvatar(prisma, { visibility: 'PUBLIC' })
  const normal = await mkAvatar(prisma, { visibility: 'NORMAL' })
  await writeFile(path.resolve('public/avatars', pub.filename), TINY_PNG)
  await writeFile(path.resolve('public/avatars', normal.filename), TINY_PNG)
  try {
    const res = await api.call('get', '/api/avatars')
    assert.equal(res.status, 200)
    assert.ok(res.body.includes(pub.filename))
    assert.ok(!res.body.includes(normal.filename))
  } finally {
    await unlink(path.resolve('public/avatars', pub.filename)).catch(() => {})
    await unlink(path.resolve('public/avatars', normal.filename)).catch(() => {})
  }
})

run('set-avatar accepts a PUBLIC avatar with no ownership row, but refuses an unowned NORMAL one', async () => {
  const user = await mkUser(prisma)
  const pub = await mkAvatar(prisma, { visibility: 'PUBLIC' })
  const normal = await mkAvatar(prisma, { visibility: 'NORMAL' })
  await writeFile(path.resolve('public/avatars', pub.filename), TINY_PNG)
  await writeFile(path.resolve('public/avatars', normal.filename), TINY_PNG)
  try {
    const ok = await api.call('post', '/api/auth/set-avatar', { userId: user.id, body: { avatar: pub.filename } })
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).avatar, pub.filename)

    const refused = await api.call('post', '/api/auth/set-avatar', { userId: user.id, body: { avatar: normal.filename } })
    assert.equal(refused.status, 403)
  } finally {
    await unlink(path.resolve('public/avatars', pub.filename)).catch(() => {})
    await unlink(path.resolve('public/avatars', normal.filename)).catch(() => {})
  }
})
