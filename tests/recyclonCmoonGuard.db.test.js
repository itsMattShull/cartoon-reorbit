// Real-Postgres coverage: the ReOrbit Recyclon system account must never be able to join, or be
// placed into, a cMoon — both the self-serve join path (selectCMoonForUser, used by
// POST /api/cmoon/select) and the admin/system placement path (reassignUserCMoon, used by
// POST /api/admin/users/[id]/update-cmoon and every other admin-driven cMoon move) must refuse it.
//
// RECYCLON_USERNAME is set to a per-file random value in before()/restored in after() so this
// file's "Recyclon" fixture can never collide with another test file's own fixture or a real
// 'ReOrbitRecyclon' row left over from somewhere else.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, cmoon, recyclon
const prevRecyclonUsername = process.env.RECYCLON_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.RECYCLON_USERNAME = `ReOrbitRecyclon_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const { invalidateGlobalConfigCache } = await import('../server/utils/cmoon.js')
  const selectHandler = (await import('../server/api/cmoon/select.post.js')).default
  const updateCmoonHandler = (await import('../server/api/admin/users/[id]/update-cmoon.post.js')).default
  api = await startApi([
    { method: 'post', path: '/api/cmoon/select', handler: selectHandler },
    { method: 'post', path: '/api/admin/users/:id/update-cmoon', handler: updateCmoonHandler }
  ])

  await prisma.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonEnabled: true },
    update: { cMoonEnabled: true }
  })
  invalidateGlobalConfigCache()

  cmoon = await prisma.cMoon.create({ data: { name: `Recyclon Guard cMoon ${Math.random().toString(36).slice(2, 8)}`, color: '#336699' } })
  // One shared fixture, reused (never actually moved) across every test below — its username
  // must be EXACTLY process.env.RECYCLON_USERNAME for the guards under test to recognize it, and
  // username is unique, so there can only ever be one such row at a time.
  recyclon = await mkUser(prisma, { username: process.env.RECYCLON_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.RECYCLON_USERNAME = prevRecyclonUsername
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

run('the Recyclon account cannot self-select into a cMoon', async () => {
  const res = await api.call('post', '/api/cmoon/select', { userId: recyclon.id, body: { cMoonId: cmoon.id } })
  assert.equal(res.status, 403)

  const after = await prisma.user.findUnique({ where: { id: recyclon.id }, select: { cMoonId: true } })
  assert.equal(after.cMoonId, null)
})

run('an admin direct-assign cannot place the Recyclon account into a cMoon', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', `/api/admin/users/${recyclon.id}/update-cmoon`, { userId: admin.id, body: { cMoonId: cmoon.id } })
  assert.equal(res.status, 400)

  const after = await prisma.user.findUnique({ where: { id: recyclon.id }, select: { cMoonId: true } })
  assert.equal(after.cMoonId, null)
})

run('clearing the Recyclon account out of a cMoon (newCMoonId: null) is unaffected — it is never IN one to begin with', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', `/api/admin/users/${recyclon.id}/update-cmoon`, { userId: admin.id, body: { cMoonId: null } })
  assert.equal(res.status, 200)

  const after = await prisma.user.findUnique({ where: { id: recyclon.id }, select: { cMoonId: true } })
  assert.equal(after.cMoonId, null)
})

run('sanity: an ordinary user CAN join through the same path', async () => {
  const player = await mkUser(prisma)
  const res = await api.call('post', '/api/cmoon/select', { userId: player.id, body: { cMoonId: cmoon.id } })
  assert.equal(res.status, 200)

  const after = await prisma.user.findUnique({ where: { id: player.id }, select: { cMoonId: true } })
  assert.equal(after.cMoonId, cmoon.id)
})
