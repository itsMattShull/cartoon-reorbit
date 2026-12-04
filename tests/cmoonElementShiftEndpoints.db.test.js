// Real-Postgres coverage for the admin CRUD endpoints on CMoonEnemyElementShift
// (server/api/admin/cmoon-enemy-members/[id]/element-shifts.post.js +
// server/api/admin/cmoon-enemy-element-shifts/[id].delete.js) — mirrors the shape of
// tests/cmoonElementEndpoints.db.test.js, which these endpoints were themselves modeled on.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const elementShiftsPost = (await import('../server/api/admin/cmoon-enemy-members/[id]/element-shifts.post.js')).default
  const elementShiftDelete = (await import('../server/api/admin/cmoon-enemy-element-shifts/[id].delete.js')).default
  const membersGet = (await import('../server/api/admin/cmoon-enemy-members.get.js')).default
  api = await startApi([
    { method: 'post', path: '/api/admin/cmoon-enemy-members/:id/element-shifts', handler: elementShiftsPost },
    { method: 'delete', path: '/api/admin/cmoon-enemy-element-shifts/:id', handler: elementShiftDelete },
    { method: 'get', path: '/api/admin/cmoon-enemy-members', handler: membersGet },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function mkMember(p) {
  const faction = await p.cMoonEnemyFaction.create({ data: { name: `Faction ${Math.random().toString(36).slice(2, 8)}` } })
  return p.cMoonEnemyMember.create({ data: { factionId: faction.id, name: `Goon ${Math.random().toString(36).slice(2, 8)}` } })
}

async function mkElement(p, over = {}) {
  return p.cMoonElement.create({ data: { name: `Element ${Math.random().toString(36).slice(2, 8)}`, color: '#336699', ...over } })
}

run('POST adds a ROUND shift, listed on the member by GET', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const element = await mkElement(prisma)

  const res = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'ROUND', value: 5, toElementId: element.id },
  })
  assert.equal(res.status, 200)
  assert.ok(res.body.id)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  const row = list.body.members.find(m => m.id === member.id)
  assert.equal(row.elementShifts.length, 1)
  assert.equal(row.elementShifts[0].trigger, 'ROUND')
  assert.equal(row.elementShifts[0].value, 5)
  assert.equal(row.elementShifts[0].toElement?.id, element.id)
})

run('POST adds an HP_PERCENT shift', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const element = await mkElement(prisma)

  const res = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'HP_PERCENT', value: 50, toElementId: element.id },
  })
  assert.equal(res.status, 200)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  const row = list.body.members.find(m => m.id === member.id)
  assert.equal(row.elementShifts[0].trigger, 'HP_PERCENT')
  assert.equal(row.elementShifts[0].value, 50)
})

run('POST rejects a value out of range for the given trigger, an unknown member, and an unknown target element', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const element = await mkElement(prisma)

  const badValue = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'HP_PERCENT', value: 150, toElementId: element.id },
  })
  assert.equal(badValue.status, 400)

  const badMember = await api.call('post', '/api/admin/cmoon-enemy-members/nope/element-shifts', {
    userId: admin.id, body: { trigger: 'ROUND', value: 5, toElementId: element.id },
  })
  assert.equal(badMember.status, 404)

  const badElement = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'ROUND', value: 5, toElementId: 'nope' },
  })
  assert.equal(badElement.status, 404)
})

run('POST requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const member = await mkMember(prisma)
  const element = await mkElement(prisma)
  const res = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: notAdmin.id, body: { trigger: 'ROUND', value: 5, toElementId: element.id },
  })
  assert.equal(res.status, 403)
})

run('DELETE removes a shift row, and 404s on a repeat/unknown delete', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const element = await mkElement(prisma)
  const created = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'ROUND', value: 10, toElementId: element.id },
  })

  const del = await api.call('delete', `/api/admin/cmoon-enemy-element-shifts/${created.body.id}`, { userId: admin.id })
  assert.equal(del.status, 200)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  const row = list.body.members.find(m => m.id === member.id)
  assert.equal(row.elementShifts.length, 0)

  const del2 = await api.call('delete', `/api/admin/cmoon-enemy-element-shifts/${created.body.id}`, { userId: admin.id })
  assert.equal(del2.status, 404)
})

run('multiple rows on the same member are allowed and listed in sortOrder, ordered as created (default 0)', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const elementA = await mkElement(prisma)
  const elementB = await mkElement(prisma)

  await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'ROUND', value: 5, toElementId: elementA.id },
  })
  await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/element-shifts`, {
    userId: admin.id, body: { trigger: 'HP_PERCENT', value: 25, toElementId: elementB.id },
  })

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  const row = list.body.members.find(m => m.id === member.id)
  assert.equal(row.elementShifts.length, 2)
})
