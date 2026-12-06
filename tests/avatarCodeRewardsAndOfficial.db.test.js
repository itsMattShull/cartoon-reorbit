// Real-Postgres coverage for the two avatar features added alongside the Empty-button sound
// work: (1) avatars as a ClaimCode reward type (mirroring the existing background-reward wiring
// in server/utils/codeRedemption.js, server/api/admin/codes.post.js/.put.js), with a per-avatar
// "code only" visibility toggle that hides it from the other reward pickers
// (server/api/admin/avatars.get.js) while keeping it listed for codes
// (server/api/admin/list-avatars.get.js); and (2) the admin-only "Official account avatar" picker
// in the Recyclon settings panel (choose an existing avatar, or upload a custom OFFICIAL_ONLY
// one), mirroring the existing OFFICIAL_ONLY Background pattern.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, unlink, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official, TINY_PNG
const prevOfficialUsername = process.env.OFFICIAL_USERNAME
const rand = () => randomUUID().slice(0, 8)

const mkAdmin = (p) => mkUser(p, { username: `admin_${rand()}` }).then(u =>
  p.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

function mkAvatar(prisma, over = {}) {
  const t = rand()
  return prisma.avatar.create({
    data: { filename: `test-avatar-${t}.png`, imagePath: `/avatars/test-avatar-${t}.png`, width: 256, height: 256, mimeType: 'image/png', ...over }
  })
}

async function mkCode({ maxClaims = 100, avatarIds = [] } = {}) {
  const code = `AV${rand()}`
  await prisma.claimCode.create({
    data: { code, maxClaims, rewards: { create: [{ points: 0, avatars: { create: avatarIds.map(avatarId => ({ avatarId })) } }] } }
  })
  return code
}

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${rand()}`
  ;({ prisma } = await boot())
  const redeemHandler = (await import('../server/api/redeem.post.js')).default
  const avatarsGet = (await import('../server/api/admin/avatars.get.js')).default
  const avatarsPost = (await import('../server/api/admin/avatars.post.js')).default
  const listAvatarsGet = (await import('../server/api/admin/list-avatars.get.js')).default
  const offAvGet = (await import('../server/api/admin/reorbit-recyclon-official-avatar.get.js')).default
  const offAvPost = (await import('../server/api/admin/reorbit-recyclon-official-avatar.post.js')).default
  const offAvUpload = (await import('../server/api/admin/reorbit-recyclon-official-avatar-upload.post.js')).default
  api = await startApi([
    { method: 'post', path: '/api/redeem', handler: redeemHandler },
    { method: 'get', path: '/api/admin/avatars', handler: avatarsGet },
    { method: 'post', path: '/api/admin/avatars', handler: avatarsPost },
    { method: 'get', path: '/api/admin/list-avatars', handler: listAvatarsGet },
    { method: 'get', path: '/api/admin/reorbit-recyclon-official-avatar', handler: offAvGet },
    { method: 'post', path: '/api/admin/reorbit-recyclon-official-avatar', handler: offAvPost },
    { method: 'post', path: '/api/admin/reorbit-recyclon-official-avatar-upload', handler: offAvUpload },
  ])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
  await mkdir(path.resolve('public/avatars'), { recursive: true })
  const sharp = (await import('sharp')).default
  TINY_PNG = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer()
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.OFFICIAL_USERNAME = prevOfficialUsername
})

// ── Avatars as a ClaimCode reward ──────────────────────────────────────────────────────────

run('redeeming a code with an avatar reward grants UserAvatar (sourceCodeId set) and returns it', async () => {
  const avatar = await mkAvatar(prisma, { label: 'Test Avatar' })
  const code = await mkCode({ avatarIds: [avatar.id] })
  const user = await mkUser(prisma)

  const res = await api.call('post', '/api/redeem', { userId: user.id, body: { code } })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.avatars.length, 1)
  assert.equal(res.body.avatars[0].id, avatar.id)
  assert.equal(res.body.avatars[0].label, 'Test Avatar')

  const owned = await prisma.userAvatar.findUnique({ where: { userId_avatarId: { userId: user.id, avatarId: avatar.id } } })
  assert.ok(owned, 'UserAvatar row was created')
  const claim = await prisma.claim.findFirst({ where: { userId: user.id } })
  assert.equal(owned.sourceCodeId, claim.codeId)
})

run('the same avatar referenced by two reward batches is only granted once', async () => {
  const avatar = await mkAvatar(prisma)
  const code = `AV${rand()}`
  await prisma.claimCode.create({
    data: {
      code, maxClaims: 10,
      rewards: { create: [
        { points: 0, avatars: { create: [{ avatarId: avatar.id }] } },
        { points: 0, avatars: { create: [{ avatarId: avatar.id }] } }
      ] }
    }
  })
  const user = await mkUser(prisma)
  const res = await api.call('post', '/api/redeem', { userId: user.id, body: { code } })
  assert.equal(res.status, 200)
  assert.equal(res.body.avatars.length, 1)
  assert.equal(await prisma.userAvatar.count({ where: { userId: user.id, avatarId: avatar.id } }), 1)
})

run('a code already redeemed cannot be redeemed again, and no second grant happens', async () => {
  const avatar = await mkAvatar(prisma)
  const code = await mkCode({ avatarIds: [avatar.id] })
  const user = await mkUser(prisma)
  await api.call('post', '/api/redeem', { userId: user.id, body: { code } })
  const second = await api.call('post', '/api/redeem', { userId: user.id, body: { code } })
  assert.equal(second.status, 400)
  assert.equal(await prisma.userAvatar.count({ where: { userId: user.id, avatarId: avatar.id } }), 1)
})

// ── Visibility toggle: NORMAL vs CODE_ONLY vs OFFICIAL_ONLY ────────────────────────────────

run('avatars.get.js (the other reward pickers) lists NORMAL avatars only, never CODE_ONLY/OFFICIAL_ONLY', async () => {
  const admin = await mkAdmin(prisma)
  const normalAv = await mkAvatar(prisma, { visibility: 'NORMAL' })
  const codeOnlyAv = await mkAvatar(prisma, { visibility: 'CODE_ONLY' })
  const officialAv = await mkAvatar(prisma, { visibility: 'OFFICIAL_ONLY' })

  const res = await api.call('get', '/api/admin/avatars', { userId: admin.id })
  assert.equal(res.status, 200)
  const ids = res.body.map(a => a.id)
  assert.ok(ids.includes(normalAv.id))
  assert.ok(!ids.includes(codeOnlyAv.id))
  assert.ok(!ids.includes(officialAv.id))
})

run('list-avatars.get.js (the code-reward picker) lists CODE_ONLY avatars only', async () => {
  const admin = await mkAdmin(prisma)
  const normalAv = await mkAvatar(prisma, { visibility: 'NORMAL' })
  const codeOnlyAv = await mkAvatar(prisma, { visibility: 'CODE_ONLY' })
  const officialAv = await mkAvatar(prisma, { visibility: 'OFFICIAL_ONLY' })

  const res = await api.call('get', '/api/admin/list-avatars', { userId: admin.id })
  assert.equal(res.status, 200)
  const ids = res.body.map(a => a.id)
  assert.ok(!ids.includes(normalAv.id))
  assert.ok(ids.includes(codeOnlyAv.id))
  assert.ok(!ids.includes(officialAv.id))
})

// ── avatars.post.js: the "code only" upload toggle ─────────────────────────────────────────

async function uploadAvatarAs(adminId, { codeOnly } = {}) {
  const fd = new FormData()
  fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'a.png')
  if (codeOnly) fd.append('codeOnly', 'true')
  const res = await fetch(`${api.base}/api/admin/avatars`, { method: 'POST', headers: { cookie: `testUser=${adminId}` }, body: fd })
  const body = await res.json()
  return { status: res.status, body }
}

run('uploading with codeOnly unset creates a NORMAL avatar; codeOnly=true creates a CODE_ONLY one', async () => {
  const admin = await mkAdmin(prisma)
  const normal = await uploadAvatarAs(admin.id)
  assert.equal(normal.status, 200)
  assert.equal((await prisma.avatar.findUnique({ where: { id: normal.body.id } })).visibility, 'NORMAL')

  const codeOnly = await uploadAvatarAs(admin.id, { codeOnly: true })
  assert.equal(codeOnly.status, 200)
  assert.equal((await prisma.avatar.findUnique({ where: { id: codeOnly.body.id } })).visibility, 'CODE_ONLY')

  await unlink(path.resolve('public/avatars', normal.body.filename)).catch(() => {})
  await unlink(path.resolve('public/avatars', codeOnly.body.filename)).catch(() => {})
})

// ── Official account avatar: choose existing / upload exclusive ───────────────────────────

run('official-avatar GET returns the current avatar and the available-to-pick list', async () => {
  const admin = await mkAdmin(prisma)
  const freeFilename = `free-${rand()}.png`
  await (await import('node:fs/promises')).writeFile(path.resolve('public/avatars', freeFilename), TINY_PNG)
  try {
    const res = await api.call('get', '/api/admin/reorbit-recyclon-official-avatar', { userId: admin.id })
    assert.equal(res.status, 200)
    assert.ok(res.body.available.some(a => a.filename === freeFilename), 'a free filesystem avatar is offered')
  } finally {
    await unlink(path.resolve('public/avatars', freeFilename)).catch(() => {})
  }
})

run('official-avatar POST sets an existing free avatar directly; rejects an unowned restricted one', async () => {
  const admin = await mkAdmin(prisma)
  const freeFilename = `free-${rand()}.png`
  await (await import('node:fs/promises')).writeFile(path.resolve('public/avatars', freeFilename), TINY_PNG)
  try {
    const ok = await api.call('post', '/api/admin/reorbit-recyclon-official-avatar', { userId: admin.id, body: { avatar: freeFilename } })
    assert.equal(ok.status, 200)
    assert.equal((await prisma.user.findUnique({ where: { id: official.id } })).avatar, freeFilename)

    // A restricted Avatar row Official does not own is refused, same as set-avatar.post.js —
    // its file must actually exist on disk first, or the earlier fs.access check (also mirrored
    // from set-avatar.post.js) would refuse it for that reason instead.
    const restricted = await mkAvatar(prisma)
    await (await import('node:fs/promises')).writeFile(path.resolve('public/avatars', restricted.filename), TINY_PNG)
    try {
      const refused = await api.call('post', '/api/admin/reorbit-recyclon-official-avatar', { userId: admin.id, body: { avatar: restricted.filename } })
      assert.equal(refused.status, 403)
    } finally {
      await unlink(path.resolve('public/avatars', restricted.filename)).catch(() => {})
    }
  } finally {
    await unlink(path.resolve('public/avatars', freeFilename)).catch(() => {})
  }
})

run('official-avatar POST rejects path traversal', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/reorbit-recyclon-official-avatar', { userId: admin.id, body: { avatar: '../../etc/passwd' } })
  assert.equal(res.status, 400)
})

run('official-avatar-upload creates an OFFICIAL_ONLY avatar, auto-grants it, and sets it as current', async () => {
  const admin = await mkAdmin(prisma)
  const fd = new FormData()
  fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'official.png')
  fd.append('label', 'Exclusive')
  const res = await fetch(`${api.base}/api/admin/reorbit-recyclon-official-avatar-upload`, {
    method: 'POST', headers: { cookie: `testUser=${admin.id}` }, body: fd
  })
  const body = await res.json()
  assert.equal(res.status, 200, JSON.stringify(body))

  const created = await prisma.avatar.findUnique({ where: { filename: body.avatar } })
  assert.equal(created.visibility, 'OFFICIAL_ONLY')
  assert.equal(created.label, 'Exclusive')

  const owned = await prisma.userAvatar.findUnique({ where: { userId_avatarId: { userId: official.id, avatarId: created.id } } })
  assert.ok(owned, 'Official auto-owns the new OFFICIAL_ONLY avatar')

  const officialRow = await prisma.user.findUnique({ where: { id: official.id } })
  assert.equal(officialRow.avatar, body.avatar)

  // It never leaks into any of the other reward pickers.
  const forOtherRewards = await prisma.avatar.findMany({ where: { visibility: 'NORMAL' } })
  assert.ok(!forOtherRewards.some(a => a.id === created.id))

  await unlink(path.resolve('public/avatars', body.avatar)).catch(() => {})
})
