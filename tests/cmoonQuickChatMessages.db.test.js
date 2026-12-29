// Real-Postgres coverage for the cMoon raid "quick chat" feature's server endpoints: admin CRUD
// on CMoonQuickChatMessage (server/api/admin/cmoon-quick-chat-messages*) and the player-facing
// read-only list (server/api/cmoon/quick-chat-messages.get.js). Mirrors the shape of
// tests/cmoonElementEndpoints.db.test.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test

let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const listGet = (await import('../server/api/admin/cmoon-quick-chat-messages.get.js')).default
  const create = (await import('../server/api/admin/cmoon-quick-chat-messages.post.js')).default
  const update = (await import('../server/api/admin/cmoon-quick-chat-messages/[id].put.js')).default
  const remove = (await import('../server/api/admin/cmoon-quick-chat-messages/[id].delete.js')).default
  const playerGet = (await import('../server/api/cmoon/quick-chat-messages.get.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/cmoon-quick-chat-messages', handler: listGet },
    { method: 'post', path: '/api/admin/cmoon-quick-chat-messages', handler: create },
    { method: 'put', path: '/api/admin/cmoon-quick-chat-messages/:id', handler: update },
    { method: 'delete', path: '/api/admin/cmoon-quick-chat-messages/:id', handler: remove },
    { method: 'get', path: '/api/cmoon/quick-chat-messages', handler: playerGet },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function deleteMessage(adminId, id) {
  await api.call('delete', `/api/admin/cmoon-quick-chat-messages/${id}`, { userId: adminId })
}

run('POST creates a message, listed by GET in sortOrder', async () => {
  const admin = await mkAdmin(prisma)
  const a = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'I need heals!', sortOrder: 2 } })
  const b = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'Nice!', sortOrder: 1 } })
  assert.equal(a.status, 200)
  assert.equal(b.status, 200)

  try {
    const list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    assert.equal(list.status, 200)
    const ids = list.body.messages.map(m => m.id)
    assert.ok(ids.indexOf(b.body.id) < ids.indexOf(a.body.id), 'lower sortOrder sorts first')
    const row = list.body.messages.find(m => m.id === a.body.id)
    assert.equal(row.text, 'I need heals!')
  } finally {
    await deleteMessage(admin.id, a.body.id)
    await deleteMessage(admin.id, b.body.id)
  }
})

run('POST rejects empty text and text over the length cap', async () => {
  const admin = await mkAdmin(prisma)
  const empty = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: '   ' } })
  assert.equal(empty.status, 400)

  const tooLong = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'x'.repeat(41) } })
  assert.equal(tooLong.status, 400)
})

run('POST requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: notAdmin.id, body: { text: 'Nope' } })
  assert.equal(res.status, 403)
})

run('PUT updates text/sortOrder in place; 404s for an unknown id', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'Watch out!' } })

  try {
    const updated = await api.call('put', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, {
      userId: admin.id, body: { text: 'Watch out!!', sortOrder: 5 },
    })
    assert.equal(updated.status, 200)

    const list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    const row = list.body.messages.find(m => m.id === created.body.id)
    assert.equal(row.text, 'Watch out!!')
    assert.equal(row.sortOrder, 5)

    const missing = await api.call('put', '/api/admin/cmoon-quick-chat-messages/nope', { userId: admin.id, body: { text: 'x' } })
    assert.equal(missing.status, 404)
  } finally {
    await deleteMessage(admin.id, created.body.id)
  }
})

run('DELETE removes the row; a second delete 404s', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'GG!' } })

  const del = await api.call('delete', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, { userId: admin.id })
  assert.equal(del.status, 200)

  const del2 = await api.call('delete', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, { userId: admin.id })
  assert.equal(del2.status, 404)
})

run('player GET lists every message, no admin gate, requires auth', async () => {
  const admin = await mkAdmin(prisma)
  const player = await mkUser(prisma)
  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'Need a rez!' } })

  try {
    const list = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: player.id })
    assert.equal(list.status, 200)
    assert.ok(list.body.messages.some(m => m.id === created.body.id && m.text === 'Need a rez!'))

    const unauthed = await api.call('get', '/api/cmoon/quick-chat-messages', {})
    assert.equal(unauthed.status, 401)
  } finally {
    await deleteMessage(admin.id, created.body.id)
  }
})

run('POST with cMoonIds restricts a message; empty/omitted stays unrestricted', async () => {
  const admin = await mkAdmin(prisma)
  const t = Math.random().toString(36).slice(2, 8)
  const cmoonA = await prisma.cMoon.create({ data: { name: `QC A ${t}`, color: '#111111' } })
  const cmoonB = await prisma.cMoon.create({ data: { name: `QC B ${t}`, color: '#222222' } })

  const unrestricted = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'For everyone' } })
  const restricted = await api.call('post', '/api/admin/cmoon-quick-chat-messages', {
    userId: admin.id, body: { text: 'Team A only', cMoonIds: [cmoonA.id] },
  })
  assert.equal(unrestricted.status, 200)
  assert.equal(restricted.status, 200)

  try {
    const list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    const u = list.body.messages.find(m => m.id === unrestricted.body.id)
    const r = list.body.messages.find(m => m.id === restricted.body.id)
    assert.deepEqual(u.cMoonIds, [])
    assert.deepEqual(r.cMoonIds, [cmoonA.id])

    const badCMoon = await api.call('post', '/api/admin/cmoon-quick-chat-messages', {
      userId: admin.id, body: { text: 'Bad', cMoonIds: ['nope'] },
    })
    assert.equal(badCMoon.status, 400)

    const playerInA = await mkUser(prisma)
    await prisma.user.update({ where: { id: playerInA.id }, data: { cMoonId: cmoonA.id } })
    const playerInB = await mkUser(prisma)
    await prisma.user.update({ where: { id: playerInB.id }, data: { cMoonId: cmoonB.id } })
    const playerNoTeam = await mkUser(prisma)

    const listForA = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: playerInA.id })
    assert.ok(listForA.body.messages.some(m => m.id === unrestricted.body.id))
    assert.ok(listForA.body.messages.some(m => m.id === restricted.body.id))

    const listForB = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: playerInB.id })
    assert.ok(listForB.body.messages.some(m => m.id === unrestricted.body.id))
    assert.ok(!listForB.body.messages.some(m => m.id === restricted.body.id))

    const listForNoTeam = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: playerNoTeam.id })
    assert.ok(listForNoTeam.body.messages.some(m => m.id === unrestricted.body.id))
    assert.ok(!listForNoTeam.body.messages.some(m => m.id === restricted.body.id))
  } finally {
    await deleteMessage(admin.id, unrestricted.body.id)
    await deleteMessage(admin.id, restricted.body.id)
    await prisma.cMoon.deleteMany({ where: { id: { in: [cmoonA.id, cmoonB.id] } } })
  }
})

run('POST/PUT persist captainOnly; admin GET reflects it', async () => {
  const admin = await mkAdmin(prisma)
  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id, body: { text: 'Fall back!', captainOnly: true } })
  assert.equal(created.status, 200)

  try {
    let list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    let row = list.body.messages.find(m => m.id === created.body.id)
    assert.equal(row.captainOnly, true)

    const updated = await api.call('put', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, { userId: admin.id, body: { captainOnly: false } })
    assert.equal(updated.status, 200)
    list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    row = list.body.messages.find(m => m.id === created.body.id)
    assert.equal(row.captainOnly, false)
    assert.equal(row.text, 'Fall back!', 'omitting text on a captainOnly-only edit must not clear it')
  } finally {
    await deleteMessage(admin.id, created.body.id)
  }
})

run('player GET: a captainOnly message is hidden from a non-captain and shown to a captain of an assigned cMoon', async () => {
  const admin = await mkAdmin(prisma)
  const t = Math.random().toString(36).slice(2, 8)
  const cmoonA = await prisma.cMoon.create({ data: { name: `QC Captain A ${t}`, color: '#555555' } })
  const cmoonB = await prisma.cMoon.create({ data: { name: `QC Captain B ${t}`, color: '#666666' } })

  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', {
    userId: admin.id, body: { text: 'Focus the boss!', captainOnly: true, cMoonIds: [cmoonA.id] },
  })
  assert.equal(created.status, 200)

  try {
    const captainOfA = await mkUser(prisma)
    await prisma.user.update({ where: { id: captainOfA.id }, data: { cMoonId: cmoonA.id } })
    await prisma.cMoonCaptain.create({ data: { cMoonId: cmoonA.id, userId: captainOfA.id } })

    const memberOfA = await mkUser(prisma)
    await prisma.user.update({ where: { id: memberOfA.id }, data: { cMoonId: cmoonA.id } })

    const captainOfB = await mkUser(prisma)
    await prisma.user.update({ where: { id: captainOfB.id }, data: { cMoonId: cmoonB.id } })
    await prisma.cMoonCaptain.create({ data: { cMoonId: cmoonB.id, userId: captainOfB.id } })

    const listForCaptainA = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: captainOfA.id })
    assert.ok(listForCaptainA.body.messages.some(m => m.id === created.body.id), 'a captain of the assigned cMoon must see it')

    const listForMemberA = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: memberOfA.id })
    assert.ok(!listForMemberA.body.messages.some(m => m.id === created.body.id), 'a non-captain member of the assigned cMoon must NOT see it')

    const listForCaptainB = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: captainOfB.id })
    assert.ok(!listForCaptainB.body.messages.some(m => m.id === created.body.id), 'a captain of a DIFFERENT, unassigned cMoon must NOT see it')
  } finally {
    await deleteMessage(admin.id, created.body.id)
    await prisma.cMoon.deleteMany({ where: { id: { in: [cmoonA.id, cmoonB.id] } } })
  }
})

run('player GET: an unrestricted captainOnly message is available to a captain of ANY cMoon, hidden from a non-captain', async () => {
  const admin = await mkAdmin(prisma)
  const t = Math.random().toString(36).slice(2, 8)
  const cmoon = await prisma.cMoon.create({ data: { name: `QC Captain Any ${t}`, color: '#777777' } })

  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', {
    userId: admin.id, body: { text: 'Hold the line!', captainOnly: true },
  })
  assert.equal(created.status, 200)

  try {
    const captain = await mkUser(prisma)
    await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: cmoon.id } })
    await prisma.cMoonCaptain.create({ data: { cMoonId: cmoon.id, userId: captain.id } })

    const member = await mkUser(prisma)
    await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })

    const noTeam = await mkUser(prisma)

    const listForCaptain = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: captain.id })
    assert.ok(listForCaptain.body.messages.some(m => m.id === created.body.id))

    const listForMember = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: member.id })
    assert.ok(!listForMember.body.messages.some(m => m.id === created.body.id))

    const listForNoTeam = await api.call('get', '/api/cmoon/quick-chat-messages', { userId: noTeam.id })
    assert.ok(!listForNoTeam.body.messages.some(m => m.id === created.body.id))
  } finally {
    await deleteMessage(admin.id, created.body.id)
    await prisma.cMoon.delete({ where: { id: cmoon.id } })
  }
})

run('PUT replaces cMoonIds when provided, leaves assignment alone when omitted', async () => {
  const admin = await mkAdmin(prisma)
  const t = Math.random().toString(36).slice(2, 8)
  const cmoonA = await prisma.cMoon.create({ data: { name: `QC PUT A ${t}`, color: '#333333' } })
  const cmoonB = await prisma.cMoon.create({ data: { name: `QC PUT B ${t}`, color: '#444444' } })
  const created = await api.call('post', '/api/admin/cmoon-quick-chat-messages', {
    userId: admin.id, body: { text: 'Flank left', cMoonIds: [cmoonA.id] },
  })

  try {
    // Omitting cMoonIds on a text-only edit must not clear the existing assignment.
    const textOnlyEdit = await api.call('put', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, {
      userId: admin.id, body: { text: 'Flank left!' },
    })
    assert.equal(textOnlyEdit.status, 200)
    let list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    let row = list.body.messages.find(m => m.id === created.body.id)
    assert.deepEqual(row.cMoonIds, [cmoonA.id])

    // Explicitly replacing with a different set swaps it.
    const replace = await api.call('put', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, {
      userId: admin.id, body: { cMoonIds: [cmoonB.id] },
    })
    assert.equal(replace.status, 200)
    list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    row = list.body.messages.find(m => m.id === created.body.id)
    assert.deepEqual(row.cMoonIds, [cmoonB.id])

    // Explicitly passing an empty array clears it back to unrestricted.
    const clear = await api.call('put', `/api/admin/cmoon-quick-chat-messages/${created.body.id}`, {
      userId: admin.id, body: { cMoonIds: [] },
    })
    assert.equal(clear.status, 200)
    list = await api.call('get', '/api/admin/cmoon-quick-chat-messages', { userId: admin.id })
    row = list.body.messages.find(m => m.id === created.body.id)
    assert.deepEqual(row.cMoonIds, [])
  } finally {
    await deleteMessage(admin.id, created.body.id)
    await prisma.cMoon.deleteMany({ where: { id: { in: [cmoonA.id, cmoonB.id] } } })
  }
})
