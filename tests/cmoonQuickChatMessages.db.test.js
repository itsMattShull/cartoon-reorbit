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
