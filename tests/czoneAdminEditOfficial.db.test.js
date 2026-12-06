// Real-Postgres coverage for admins editing the Official account's own cZone directly on its
// page (background + non-zero zones' toon placement) instead of through a dedicated admin panel
// — see server/api/czone/[username].get.js's own isAdminEditable comment and save.post.js's own
// targetUsername comment. Also covers the OFFICIAL_ONLY background visibility that lets an admin
// upload backgrounds only the Official account can ever use (server/api/admin/backgrounds.post.js
// / [id].patch.js auto-granting a UserBackground row).
//
// OFFICIAL_USERNAME is set to a per-file random value in before()/restored in after() so this
// file's Official-account fixture can never collide with another test file's own fixture or a
// real 'CartoonReOrbitOfficial' row left over from somewhere else (same convention as
// tests/czoneRecyclonView.db.test.js).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const czoneGet = (await import('../server/api/czone/[username].get.js')).default
  const czoneSave = (await import('../server/api/czone/save.post.js')).default
  const backgroundsAvailable = (await import('../server/api/czone/backgrounds-available.get.js')).default
  const backgroundsPost = (await import('../server/api/admin/backgrounds.post.js')).default
  const backgroundPatch = (await import('../server/api/admin/backgrounds/[id].patch.js')).default
  api = await startApi([
    { method: 'get', path: '/api/czone/:username', handler: czoneGet },
    { method: 'post', path: '/api/czone/save', handler: czoneSave },
    { method: 'get', path: '/api/czone/backgrounds-available', handler: backgroundsAvailable },
    { method: 'post', path: '/api/admin/backgrounds', handler: backgroundsPost },
    { method: 'patch', path: '/api/admin/backgrounds/:id', handler: backgroundPatch },
  ])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  delete process.env.OFFICIAL_USERNAME
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

// ── Minimal valid PNG builder ──────────────────────────────────────────────────────────────
// server/api/admin/backgrounds.post.js enforces an exact width/height via the real `image-size`
// package, so a 1x1 placeholder (fine for other upload tests) won't pass here. This hand-builds
// a real, valid grayscale PNG at whatever size is asked for — correct IHDR + a zlib-deflated
// all-zero bitmap + CRC32s, nothing fancy, just enough for image-size to read back the real
// width/height.
function crc32(buf) {
  if (!crc32.table) {
    const t = []
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
      t[n] = c >>> 0
    }
    crc32.table = t
  }
  let c = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) c = crc32.table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4); lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}
function makeTestPng(width, height) {
  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  const ihdrData = Buffer.alloc(13)
  ihdrData.writeUInt32BE(width, 0)
  ihdrData.writeUInt32BE(height, 4)
  ihdrData[8] = 8 // bit depth
  ihdrData[9] = 0 // color type: grayscale
  const ihdr = pngChunk('IHDR', ihdrData)
  const raw = Buffer.alloc((1 + width) * height) // filter-None rows of zero pixels
  const idat = pngChunk('IDAT', zlib.deflateSync(raw))
  const iend = pngChunk('IEND', Buffer.alloc(0))
  return Buffer.concat([sig, ihdr, idat, iend])
}

async function uploadBackground(adminId, { visibility, label } = {}) {
  const fd = new FormData()
  fd.append('image', new Blob([makeTestPng(510, 344)], { type: 'image/png' }), 'bg.png')
  if (visibility) fd.append('visibility', visibility)
  if (label) fd.append('label', label)
  const res = await fetch(`${api.base}/api/admin/backgrounds`, {
    method: 'POST',
    headers: { cookie: `testUser=${adminId}` },
    body: fd
  })
  const body = await res.json()
  return { status: res.status, body }
}

run('admin sees isAdminEditable:true and real UserCtoon ids on the Official account\'s zone 1', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const uc = await mkUserCtoon(prisma, official.id, ctoon.id)
  await prisma.cZone.upsert({
    where: { userId: official.id },
    update: { background: '', layoutData: { zones: [{ background: '', toons: [] }, { background: '', toons: [{ id: uc.id, x: 10, y: 10 }] }] } },
    create: { userId: official.id, background: '', layoutData: { zones: [{ background: '', toons: [] }, { background: '', toons: [{ id: uc.id, x: 10, y: 10 }] }] } }
  })

  const res = await api.call('get', `/api/czone/${official.username}`, { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.isAdminEditable, true)
  assert.equal(res.body.cZone.zones[1].toons[0].id, uc.id, 'admin gets the real UserCtoon id, not a synthetic token')
})

run('a non-admin stranger sees isAdminEditable:false and a synthetic (non-real) id on the same zone', async () => {
  const stranger = await mkUser(prisma)
  const res = await api.call('get', `/api/czone/${official.username}`, { userId: stranger.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.isAdminEditable, false)
  const row = await prisma.cZone.findUnique({ where: { userId: official.id } })
  const realId = row.layoutData.zones[1].toons[0].id
  assert.notEqual(res.body.cZone.zones[1].toons[0].id, realId, 'a non-admin visitor never gets the real id back')
})

run('an admin can save the Official account\'s background and zone-1 toon placement via targetUsername', async () => {
  const admin = await mkAdmin(prisma)
  const ctoon = await mkCtoon(prisma)
  const uc = await mkUserCtoon(prisma, official.id, ctoon.id)

  const res = await api.call('post', '/api/czone/save', {
    userId: admin.id,
    body: {
      targetUsername: official.username,
      zones: [
        { background: '', toons: [] },
        { background: '/backgrounds/space.png', toons: [{ id: uc.id, x: 5, y: 5 }] }
      ]
    }
  })
  assert.equal(res.status, 200)

  const row = await prisma.cZone.findUnique({ where: { userId: official.id } })
  assert.equal(row.layoutData.zones[1].background, '/backgrounds/space.png')
  assert.equal(row.layoutData.zones[1].toons[0].id, uc.id)
})

run('a non-admin cannot save onto the Official account via targetUsername', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/czone/save', {
    userId: notAdmin.id,
    body: { targetUsername: official.username, zones: [{ background: '', toons: [] }] }
  })
  assert.equal(res.status, 403)
})

run('even an admin cannot save onto an arbitrary OTHER account via targetUsername', async () => {
  const admin = await mkAdmin(prisma)
  const someoneElse = await mkUser(prisma)
  const res = await api.call('post', '/api/czone/save', {
    userId: admin.id,
    body: { targetUsername: someoneElse.username, zones: [{ background: '', toons: [] }] }
  })
  assert.equal(res.status, 403)
})

run('official-only background upload grants the Official account ownership, and shows up for an admin browsing on its behalf but not for anyone else', async () => {
  const admin = await mkAdmin(prisma)
  const uploaded = await uploadBackground(admin.id, { visibility: 'official-only', label: 'Exclusive Skyline' })
  assert.equal(uploaded.status, 200)

  const grant = await prisma.userBackground.findUnique({
    where: { userId_backgroundId: { userId: official.id, backgroundId: uploaded.body.id } }
  })
  assert.ok(grant, 'the Official account owns the new background')

  const asAdminForOfficial = await api.call('get', '/api/czone/backgrounds-available', { userId: admin.id })
  // Without targetUsername this just lists the ADMIN's own backgrounds, which never include an
  // OFFICIAL_ONLY row they weren't granted themselves.
  assert.ok(!asAdminForOfficial.body.some(b => b.id === uploaded.body.id))

  const res = await fetch(`${api.base}/api/czone/backgrounds-available?targetUsername=${encodeURIComponent(official.username)}`, {
    headers: { cookie: `testUser=${admin.id}` }
  })
  const list = await res.json()
  assert.equal(res.status, 200)
  assert.ok(list.some(b => b.id === uploaded.body.id), 'the Official account\'s own browse includes the exclusive background')

  const otherPlayer = await mkUser(prisma)
  const asOther = await api.call('get', '/api/czone/backgrounds-available', { userId: otherPlayer.id })
  assert.ok(!asOther.body.some(b => b.id === uploaded.body.id), 'an ordinary player never sees it')
})

run('a non-admin cannot browse the Official account\'s backgrounds via targetUsername', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await fetch(`${api.base}/api/czone/backgrounds-available?targetUsername=${encodeURIComponent(official.username)}`, {
    headers: { cookie: `testUser=${notAdmin.id}` }
  })
  assert.equal(res.status, 403)
})

run('editing an existing background to OFFICIAL_ONLY also grants it to the Official account', async () => {
  const admin = await mkAdmin(prisma)
  const uploaded = await uploadBackground(admin.id, { visibility: 'public', label: 'Will become exclusive' })
  assert.equal(uploaded.status, 200)

  let grant = await prisma.userBackground.findUnique({
    where: { userId_backgroundId: { userId: official.id, backgroundId: uploaded.body.id } }
  })
  assert.equal(grant, null, 'not granted while still PUBLIC')

  const patched = await api.call('patch', `/api/admin/backgrounds/${uploaded.body.id}`, {
    userId: admin.id,
    body: { visibility: 'OFFICIAL_ONLY' }
  })
  assert.equal(patched.status, 200)

  grant = await prisma.userBackground.findUnique({
    where: { userId_backgroundId: { userId: official.id, backgroundId: uploaded.body.id } }
  })
  assert.ok(grant, 'granted the moment it becomes OFFICIAL_ONLY')
})
