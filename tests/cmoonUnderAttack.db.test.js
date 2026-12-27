// Real-Postgres coverage for the admin-toggleable, purely cosmetic CMoon.underAttack flag (see
// its own schema comment): defaults off, is settable via both the create and edit admin
// endpoints, shows up in the admin list, and reaches the PUBLIC /api/cmoons?view=nav endpoint
// that CMoonNav.vue reads to decide whether to render the fire effect.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api
const cmoonIds = []

function mkCMoon(over = {}) {
  const t = randomUUID().slice(0, 8)
  return prisma.cMoon.create({ data: { name: `Team ${t}`, color: '#336699', ...over } }).then(c => {
    cmoonIds.push(c.id)
    return c
  })
}

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  // The public /api/cmoons endpoint early-returns an empty list while cMoon is disabled
  // (GlobalGameConfig.cMoonEnabled defaults false) — turn it on so ?view=nav actually reflects
  // what's seeded here, same as a real site with cMoon live.
  await prisma.globalGameConfig.upsert({ where: { id: 'singleton' }, create: { id: 'singleton', cMoonEnabled: true }, update: { cMoonEnabled: true } })
  const adminCreate = (await import('../server/api/admin/cmoons.post.js')).default
  const adminUpdate = (await import('../server/api/admin/cmoons/[id].put.js')).default
  const adminList = (await import('../server/api/admin/cmoons.get.js')).default
  const publicList = (await import('../server/api/cmoons.get.js')).default

  api = await startApi([
    { method: 'post', path: '/api/admin/cmoons', handler: adminCreate },
    { method: 'put', path: '/api/admin/cmoons/:id', handler: adminUpdate },
    { method: 'get', path: '/api/admin/cmoons', handler: adminList },
    { method: 'get', path: '/api/cmoons', handler: publicList },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) {
    await prisma.cMoon.deleteMany({ where: { id: { in: cmoonIds } } })
    await prisma.$disconnect()
  }
})

run('defaults to false when omitted on create, and true can be set explicitly', async () => {
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })

  const t = randomUUID().slice(0, 8)
  const defaulted = await api.call('post', '/api/admin/cmoons', { userId: admin.id, body: { name: `Default ${t}`, color: '#336699' } })
  assert.equal(defaulted.status, 200)
  cmoonIds.push(defaulted.body.id)
  const defaultedRow = await prisma.cMoon.findUnique({ where: { id: defaulted.body.id } })
  assert.equal(defaultedRow.underAttack, false)

  const flagged = await api.call('post', '/api/admin/cmoons', { userId: admin.id, body: { name: `Flagged ${t}`, color: '#336699', underAttack: true } })
  assert.equal(flagged.status, 200)
  cmoonIds.push(flagged.body.id)
  const flaggedRow = await prisma.cMoon.findUnique({ where: { id: flagged.body.id } })
  assert.equal(flaggedRow.underAttack, true)
})

run('can be toggled on and back off via the edit endpoint, independent of other fields', async () => {
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  const cmoon = await mkCMoon()

  const on = await api.call('put', `/api/admin/cmoons/${cmoon.id}`, { userId: admin.id, body: { underAttack: true } })
  assert.equal(on.status, 200)
  assert.equal((await prisma.cMoon.findUnique({ where: { id: cmoon.id } })).underAttack, true)

  const off = await api.call('put', `/api/admin/cmoons/${cmoon.id}`, { userId: admin.id, body: { underAttack: false } })
  assert.equal(off.status, 200)
  assert.equal((await prisma.cMoon.findUnique({ where: { id: cmoon.id } })).underAttack, false)

  // Omitting the field on a later edit leaves whatever it was, same null-safe-default convention
  // as every other boolean flag on this endpoint.
  await api.call('put', `/api/admin/cmoons/${cmoon.id}`, { userId: admin.id, body: { underAttack: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}`, { userId: admin.id, body: { name: cmoon.name } })
  assert.equal((await prisma.cMoon.findUnique({ where: { id: cmoon.id } })).underAttack, true)
})

run('shows on the admin list and reaches the public nav endpoint CMoonNav.vue reads', async () => {
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  const cmoon = await mkCMoon({ underAttack: true, showOnNav: true })
  const other = await mkCMoon({ underAttack: false, showOnNav: true })

  const list = await api.call('get', '/api/admin/cmoons', { userId: admin.id })
  assert.equal(list.status, 200)
  assert.equal(list.body.cmoons.find(c => c.id === cmoon.id).underAttack, true)
  assert.equal(list.body.cmoons.find(c => c.id === other.id).underAttack, false)

  const nav = await api.call('get', '/api/cmoons?view=nav')
  assert.equal(nav.status, 200)
  assert.equal(nav.body.cmoons.find(c => c.id === cmoon.id).underAttack, true)
  assert.equal(nav.body.cmoons.find(c => c.id === other.id).underAttack, false)
})
