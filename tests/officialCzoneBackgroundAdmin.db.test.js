// Real-Postgres coverage for the Official account's cZone-background admin endpoints
// (server/api/admin/official-czone-background.get.js / .post.js). Nobody ever logs in as the
// Official account, so the normal player Build-mode background picker (CzoneEdit.vue ->
// POST /api/czone) can never be used to set this -- these admin-only endpoints exist so the
// background can still be changed. Mirrors tests/recyclonAdminEndpoints.db.test.js's shape.
//
// OFFICIAL_USERNAME is set to a per-file random value in before()/restored in after() so this
// file's Official-account fixture can never collide with another test file's own fixture or a
// real 'CartoonReOrbitOfficial' row left over from somewhere else (same convention as
// tests/czoneRecyclonView.db.test.js).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const get = (await import('../server/api/admin/official-czone-background.get.js')).default
  const post = (await import('../server/api/admin/official-czone-background.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/official-czone-background', handler: get },
    { method: 'post', path: '/api/admin/official-czone-background', handler: post }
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

let bgCounter = 0
function mkBackground(prisma, over = {}) {
  bgCounter += 1
  return prisma.background.create({
    data: {
      label: `Test Background ${bgCounter}`,
      imagePath: `/backgrounds/test-${bgCounter}.png`,
      filename: `test-${bgCounter}-${Math.random().toString(36).slice(2, 8)}.png`,
      width: 800,
      height: 600,
      mimeType: 'image/png',
      ...over
    }
  })
}

run('GET returns an empty background when the Official account has no cZone yet', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('get', '/api/admin/official-czone-background', { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.background, '')
})

run('POST sets the background, GET round-trips it, and both CZone.background and layoutData.zones[0].background land in sync', async () => {
  const admin = await mkAdmin(prisma)
  const bg = await mkBackground(prisma)

  const res = await api.call('post', '/api/admin/official-czone-background', { userId: admin.id, body: { backgroundId: bg.id } })
  assert.equal(res.status, 200)
  assert.equal(res.body.background, bg.imagePath)

  const reloaded = await api.call('get', '/api/admin/official-czone-background', { userId: admin.id })
  assert.equal(reloaded.body.background, bg.imagePath)

  const row = await prisma.cZone.findUnique({ where: { userId: official.id } })
  assert.equal(row.background, bg.imagePath)
  assert.equal(row.layoutData.zones[0].background, bg.imagePath)
})

run('POST preserves zone-0 toons and every other zone already in layoutData', async () => {
  const admin = await mkAdmin(prisma)
  const firstBg = await mkBackground(prisma)
  const secondBg = await mkBackground(prisma)

  await prisma.cZone.upsert({
    where: { userId: official.id },
    update: {
      background: firstBg.imagePath,
      layoutData: {
        zones: [
          { background: firstBg.imagePath, toons: [{ id: 'some-user-ctoon-id', x: 1, y: 2 }] },
          { background: 'untouched-zone-1-bg.png', toons: [{ id: 'other-toon', x: 3, y: 4 }] }
        ]
      }
    },
    create: {
      userId: official.id,
      background: firstBg.imagePath,
      layoutData: {
        zones: [
          { background: firstBg.imagePath, toons: [{ id: 'some-user-ctoon-id', x: 1, y: 2 }] },
          { background: 'untouched-zone-1-bg.png', toons: [{ id: 'other-toon', x: 3, y: 4 }] }
        ]
      }
    }
  })

  const res = await api.call('post', '/api/admin/official-czone-background', { userId: admin.id, body: { backgroundId: secondBg.id } })
  assert.equal(res.status, 200)

  const row = await prisma.cZone.findUnique({ where: { userId: official.id } })
  assert.equal(row.layoutData.zones[0].background, secondBg.imagePath)
  assert.deepEqual(row.layoutData.zones[0].toons, [{ id: 'some-user-ctoon-id', x: 1, y: 2 }])
  assert.deepEqual(row.layoutData.zones[1], { background: 'untouched-zone-1-bg.png', toons: [{ id: 'other-toon', x: 3, y: 4 }] })
})

run('POST rejects an unknown backgroundId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/official-czone-background', { userId: admin.id, body: { backgroundId: 'does-not-exist' } })
  assert.equal(res.status, 400)
})

run('POST rejects a missing backgroundId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/official-czone-background', { userId: admin.id, body: {} })
  assert.equal(res.status, 400)
})

run('GET/POST require admin', async () => {
  const notAdmin = await mkUser(prisma)
  const bg = await mkBackground(prisma)
  const getRes = await api.call('get', '/api/admin/official-czone-background', { userId: notAdmin.id })
  assert.equal(getRes.status, 403)
  const postRes = await api.call('post', '/api/admin/official-czone-background', { userId: notAdmin.id, body: { backgroundId: bg.id } })
  assert.equal(postRes.status, 403)
})
