// Real-Postgres coverage for the cMoon Element feature's server endpoints: admin CRUD on
// CMoonElement + its matchup rows (server/api/admin/cmoon-elements*) and the player-facing
// pick-your-own-element pair (server/api/cmoon/elements.get.js + choose-element.post.js).
// Mirrors the shape of tests/dailyStreakAdminEndpoints.db.test.js, which these admin endpoints
// were themselves modeled on.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const elementsGet = (await import('../server/api/admin/cmoon-elements.get.js')).default
  const elementsPost = (await import('../server/api/admin/cmoon-elements.post.js')).default
  const elementPut = (await import('../server/api/admin/cmoon-elements/[id].put.js')).default
  const elementDelete = (await import('../server/api/admin/cmoon-elements/[id].delete.js')).default
  const matchupsPost = (await import('../server/api/admin/cmoon-elements/[id]/matchups.post.js')).default
  const matchupDelete = (await import('../server/api/admin/cmoon-element-matchups/[id].delete.js')).default
  const playerElementsGet = (await import('../server/api/cmoon/elements.get.js')).default
  const chooseElement = (await import('../server/api/cmoon/choose-element.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/cmoon-elements', handler: elementsGet },
    { method: 'post', path: '/api/admin/cmoon-elements', handler: elementsPost },
    { method: 'put', path: '/api/admin/cmoon-elements/:id', handler: elementPut },
    { method: 'delete', path: '/api/admin/cmoon-elements/:id', handler: elementDelete },
    { method: 'post', path: '/api/admin/cmoon-elements/:id/matchups', handler: matchupsPost },
    { method: 'delete', path: '/api/admin/cmoon-element-matchups/:id', handler: matchupDelete },
    { method: 'get', path: '/api/cmoon/elements', handler: playerElementsGet },
    { method: 'post', path: '/api/cmoon/choose-element', handler: chooseElement },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function deleteElement(adminId, id) {
  await api.call('delete', `/api/admin/cmoon-elements/${id}`, { userId: adminId })
}

run('POST creates an element, listed by GET with an empty matchup list and zero usage', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/cmoon-elements', {
    userId: admin.id, body: { name: `Fire ${Math.random().toString(36).slice(2, 8)}`, color: '#e74c3c', playerChoice: true, sortOrder: 1 },
  })
  assert.equal(res.status, 200)
  assert.ok(res.body.id)

  try {
    const list = await api.call('get', '/api/admin/cmoon-elements', { userId: admin.id })
    assert.equal(list.status, 200)
    const row = list.body.elements.find(e => e.id === res.body.id)
    assert.ok(row)
    assert.equal(row.color, '#e74c3c')
    assert.equal(row.playerChoice, true)
    assert.deepEqual(row.matchups, [])
    assert.equal(row.playerUsageCount, 0)
    assert.equal(row.enemyMemberUsageCount, 0)
  } finally {
    await deleteElement(admin.id, res.body.id)
  }
})

run('POST rejects a duplicate name and an invalid color', async () => {
  const admin = await mkAdmin(prisma)
  const name = `Water ${Math.random().toString(36).slice(2, 8)}`
  const first = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name, color: '#3498db' } })
  assert.equal(first.status, 200)

  try {
    const dupe = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name, color: '#2ecc71' } })
    assert.equal(dupe.status, 409)

    const badColor = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `${name}-2`, color: 'not-a-color' } })
    assert.equal(badColor.status, 400)
  } finally {
    await deleteElement(admin.id, first.body.id)
  }
})

run('POST requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/cmoon-elements', { userId: notAdmin.id, body: { name: 'Nope', color: '#000000' } })
  assert.equal(res.status, 403)
})

run('PUT updates an element in place; 404s for an unknown id', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `Earth ${Math.random().toString(36).slice(2, 8)}`, color: '#8b4513' } })

  try {
    const updated = await api.call('put', `/api/admin/cmoon-elements/${created.body.id}`, {
      userId: admin.id, body: { name: `Earth-renamed-${Math.random().toString(36).slice(2, 8)}`, color: '#654321', playerChoice: true, sortOrder: 9 },
    })
    assert.equal(updated.status, 200)

    const list = await api.call('get', '/api/admin/cmoon-elements', { userId: admin.id })
    const row = list.body.elements.find(e => e.id === created.body.id)
    assert.equal(row.color, '#654321')
    assert.equal(row.playerChoice, true)
    assert.equal(row.sortOrder, 9)

    const missing = await api.call('put', '/api/admin/cmoon-elements/nope', { userId: admin.id, body: { name: 'x', color: '#000' } })
    assert.equal(missing.status, 404)
  } finally {
    await deleteElement(admin.id, created.body.id)
  }
})

run('matchups: add-one/remove-one, self-matchup and duplicate are rejected', async () => {
  const admin = await mkAdmin(prisma)
  const fire = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `Fire2 ${Math.random().toString(36).slice(2, 8)}`, color: '#e74c3c' } })
  const water = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `Water2 ${Math.random().toString(36).slice(2, 8)}`, color: '#3498db' } })

  try {
    const selfMatch = await api.call('post', `/api/admin/cmoon-elements/${fire.body.id}/matchups`, {
      userId: admin.id, body: { otherElementId: fire.body.id, kind: 'WEAK_TO', value: 150 },
    })
    assert.equal(selfMatch.status, 400)

    const added = await api.call('post', `/api/admin/cmoon-elements/${fire.body.id}/matchups`, {
      userId: admin.id, body: { otherElementId: water.body.id, kind: 'WEAK_TO', value: 150 },
    })
    assert.equal(added.status, 200)
    assert.ok(added.body.id)

    const list = await api.call('get', '/api/admin/cmoon-elements', { userId: admin.id })
    const row = list.body.elements.find(e => e.id === fire.body.id)
    assert.equal(row.matchups.length, 1)
    assert.equal(row.matchups[0].otherElementId, water.body.id)
    assert.equal(row.matchups[0].kind, 'WEAK_TO')
    assert.equal(row.matchups[0].value, 150)

    const dupe = await api.call('post', `/api/admin/cmoon-elements/${fire.body.id}/matchups`, {
      userId: admin.id, body: { otherElementId: water.body.id, kind: 'WEAK_TO', value: 200 },
    })
    assert.equal(dupe.status, 409)

    const removed = await api.call('delete', `/api/admin/cmoon-element-matchups/${added.body.id}`, { userId: admin.id })
    assert.equal(removed.status, 200)

    const after = await api.call('get', '/api/admin/cmoon-elements', { userId: admin.id })
    const rowAfter = after.body.elements.find(e => e.id === fire.body.id)
    assert.equal(rowAfter.matchups.length, 0)
  } finally {
    await deleteElement(admin.id, fire.body.id)
    await deleteElement(admin.id, water.body.id)
  }
})

run('DELETE reports usage counts and clears references (onDelete: SetNull) rather than blocking', async () => {
  const admin = await mkAdmin(prisma)
  const player = await mkUser(prisma)
  const element = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `Wind ${Math.random().toString(36).slice(2, 8)}`, color: '#95a5a6', playerChoice: true } })

  const faction = await prisma.cMoonEnemyFaction.create({ data: { name: `Faction ${Math.random().toString(36).slice(2, 8)}` } })
  const member = await prisma.cMoonEnemyMember.create({ data: { factionId: faction.id, name: 'Gust Goon', elementId: element.body.id } })
  await prisma.user.update({ where: { id: player.id }, data: { chosenElementId: element.body.id } })

  const del = await api.call('delete', `/api/admin/cmoon-elements/${element.body.id}`, { userId: admin.id })
  assert.equal(del.status, 200)
  assert.equal(del.body.playerUsageCount, 1)
  assert.equal(del.body.enemyMemberUsageCount, 1)

  const refreshedMember = await prisma.cMoonEnemyMember.findUnique({ where: { id: member.id } })
  assert.equal(refreshedMember.elementId, null)
  const refreshedPlayer = await prisma.user.findUnique({ where: { id: player.id } })
  assert.equal(refreshedPlayer.chosenElementId, null)

  const del2 = await api.call('delete', `/api/admin/cmoon-elements/${element.body.id}`, { userId: admin.id })
  assert.equal(del2.status, 404)
})

run('player GET only lists playerChoice elements; choose-element enforces that gate and round-trips', async () => {
  const admin = await mkAdmin(prisma)
  const player = await mkUser(prisma)
  const choosable = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `Lightning ${Math.random().toString(36).slice(2, 8)}`, color: '#f1c40f', playerChoice: true } })
  const notChoosable = await api.call('post', '/api/admin/cmoon-elements', { userId: admin.id, body: { name: `Shadow ${Math.random().toString(36).slice(2, 8)}`, color: '#2c3e50', playerChoice: false } })

  try {
    const list = await api.call('get', '/api/cmoon/elements', { userId: player.id })
    assert.equal(list.status, 200)
    assert.ok(list.body.elements.some(e => e.id === choosable.body.id))
    assert.ok(!list.body.elements.some(e => e.id === notChoosable.body.id))

    const rejected = await api.call('post', '/api/cmoon/choose-element', { userId: player.id, body: { elementId: notChoosable.body.id } })
    assert.equal(rejected.status, 403)

    const chosen = await api.call('post', '/api/cmoon/choose-element', { userId: player.id, body: { elementId: choosable.body.id } })
    assert.equal(chosen.status, 200)
    let refreshed = await prisma.user.findUnique({ where: { id: player.id } })
    assert.equal(refreshed.chosenElementId, choosable.body.id)

    const cleared = await api.call('post', '/api/cmoon/choose-element', { userId: player.id, body: { elementId: null } })
    assert.equal(cleared.status, 200)
    refreshed = await prisma.user.findUnique({ where: { id: player.id } })
    assert.equal(refreshed.chosenElementId, null)
  } finally {
    await deleteElement(admin.id, choosable.body.id)
    await deleteElement(admin.id, notChoosable.body.id)
  }
})

run('choose-element requires auth', async () => {
  const res = await api.call('post', '/api/cmoon/choose-element', { body: { elementId: null } })
  assert.equal(res.status, 401)
})
