// Real-Postgres coverage for the per-player cMoon rank admin tool:
// server/api/admin/cmoon-rank-player.{get,post}.js — lets an admin look up one player and set
// their current cMoon rank directly (User.currentCMoonRankId), bypassing the normal
// points-threshold progression. Mirrors the shape of tests/dailyStreakPlayerAdminEndpoints.db.test.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const playerGet = (await import('../server/api/admin/cmoon-rank-player.get.js')).default
  const playerPost = (await import('../server/api/admin/cmoon-rank-player.post.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/cmoon-rank-player', handler: playerGet },
    { method: 'post', path: '/api/admin/cmoon-rank-player', handler: playerPost },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const tag = () => Math.random().toString(36).slice(2, 8)
const mkAdmin = (p) => mkUser(p, { username: `admin_${tag()}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)
const mkCMoon = (over = {}) => prisma.cMoon.create({ data: { name: `cMoon ${tag()}`, color: '#336699', ...over } })
const mkRank = (cMoonId, sortOrder, over = {}) => prisma.cMoonRank.create({
  data: { cMoonId, name: `Rank ${tag()}`, sortOrder, ...over }
})

// ── cmoon-rank-player GET ───────────────────────────────────────────────────────────────────
run('GET requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('get', `/api/admin/cmoon-rank-player?userId=${notAdmin.id}`, { userId: notAdmin.id })
  assert.equal(res.status, 403)
})

run('GET 400s with no userId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('get', '/api/admin/cmoon-rank-player', { userId: admin.id })
  assert.equal(res.status, 400)
})

run('GET 404s for an unknown user', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('get', '/api/admin/cmoon-rank-player?userId=nope', { userId: admin.id })
  assert.equal(res.status, 404)
})

run('GET returns an empty rank list for a player with no cMoon', async () => {
  const admin = await mkAdmin(prisma)
  const target = await mkUser(prisma)
  const res = await api.call('get', `/api/admin/cmoon-rank-player?userId=${target.id}`, { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.cMoon, null)
  assert.deepEqual(res.body.ranks, [])
  assert.equal(res.body.currentCMoonRank, null)
})

run('GET returns the member\'s cMoon, points, current rank, and that cMoon\'s own rank ladder in sortOrder', async () => {
  const admin = await mkAdmin(prisma)
  const cmoon = await mkCMoon()
  const rankLow = await mkRank(cmoon.id, 0, { name: 'Recruit' })
  const rankHigh = await mkRank(cmoon.id, 1, { name: 'Veteran' })
  const target = await mkUser(prisma)
  await prisma.user.update({ where: { id: target.id }, data: { cMoonId: cmoon.id, cMoonPoints: 50, currentCMoonRankId: rankLow.id } })

  const res = await api.call('get', `/api/admin/cmoon-rank-player?userId=${target.id}`, { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.cMoon.id, cmoon.id)
  assert.equal(res.body.cMoonPoints, 50)
  assert.equal(res.body.currentCMoonRank.id, rankLow.id)
  assert.deepEqual(res.body.ranks.map(r => r.id), [rankLow.id, rankHigh.id])
})

// ── cmoon-rank-player POST ──────────────────────────────────────────────────────────────────
run('POST requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const target = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/cmoon-rank-player', { userId: notAdmin.id, body: { userId: target.id, rankId: null } })
  assert.equal(res.status, 403)
})

run('POST 404s for an unknown user', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/cmoon-rank-player', { userId: admin.id, body: { userId: 'nope', rankId: null } })
  assert.equal(res.status, 404)
})

run('POST 400s for a player with no cMoon', async () => {
  const admin = await mkAdmin(prisma)
  const target = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/cmoon-rank-player', { userId: admin.id, body: { userId: target.id, rankId: null } })
  assert.equal(res.status, 400)
})

run('POST rejects a rankId that belongs to a different cMoon', async () => {
  const admin = await mkAdmin(prisma)
  const cmoonA = await mkCMoon()
  const cmoonB = await mkCMoon()
  const rankOnB = await mkRank(cmoonB.id, 0)
  const target = await mkUser(prisma)
  await prisma.user.update({ where: { id: target.id }, data: { cMoonId: cmoonA.id } })

  const res = await api.call('post', '/api/admin/cmoon-rank-player', { userId: admin.id, body: { userId: target.id, rankId: rankOnB.id } })
  assert.equal(res.status, 400)

  const fresh = await prisma.user.findUnique({ where: { id: target.id }, select: { currentCMoonRankId: true } })
  assert.equal(fresh.currentCMoonRankId, null)
})

run('POST sets the rank, resets the Discord role-grant cursor, and writes an AdminChangeLog row', async () => {
  const admin = await mkAdmin(prisma)
  const cmoon = await mkCMoon()
  const rank = await mkRank(cmoon.id, 0, { name: 'Sergeant' })
  const target = await mkUser(prisma)
  await prisma.user.update({
    where: { id: target.id },
    data: { cMoonId: cmoon.id, cMoonRankRoleGrantedAt: new Date() }
  })

  const res = await api.call('post', '/api/admin/cmoon-rank-player', { userId: admin.id, body: { userId: target.id, rankId: rank.id } })
  assert.equal(res.status, 200)
  assert.equal(res.body.currentCMoonRank.id, rank.id)
  assert.equal(res.body.currentCMoonRank.name, 'Sergeant')

  const fresh = await prisma.user.findUnique({ where: { id: target.id }, select: { currentCMoonRankId: true, cMoonRankRoleGrantedAt: true } })
  assert.equal(fresh.currentCMoonRankId, rank.id)
  assert.equal(fresh.cMoonRankRoleGrantedAt, null)

  const logRow = await prisma.adminChangeLog.findFirst({
    where: { area: 'CMoonRank', key: 'currentCMoonRankId', targetUserId: target.id },
    orderBy: { createdAt: 'desc' }
  })
  assert.ok(logRow, 'expected an AdminChangeLog row for this edit')
  assert.equal(logRow.userId, admin.id)
  assert.equal(logRow.targetUsername, target.username)
  assert.equal(logRow.prevValue, null)
  assert.equal(logRow.newValue, 'Sergeant')
})

run('POST with rankId null clears a currently-set rank', async () => {
  const admin = await mkAdmin(prisma)
  const cmoon = await mkCMoon()
  const rank = await mkRank(cmoon.id, 0)
  const target = await mkUser(prisma)
  await prisma.user.update({ where: { id: target.id }, data: { cMoonId: cmoon.id, currentCMoonRankId: rank.id } })

  const res = await api.call('post', '/api/admin/cmoon-rank-player', { userId: admin.id, body: { userId: target.id, rankId: null } })
  assert.equal(res.status, 200)
  assert.equal(res.body.currentCMoonRank, null)

  const fresh = await prisma.user.findUnique({ where: { id: target.id }, select: { currentCMoonRankId: true } })
  assert.equal(fresh.currentCMoonRankId, null)
})

run('POST never touches cMoonPoints', async () => {
  const admin = await mkAdmin(prisma)
  const cmoon = await mkCMoon()
  const rank = await mkRank(cmoon.id, 0)
  const target = await mkUser(prisma)
  await prisma.user.update({ where: { id: target.id }, data: { cMoonId: cmoon.id, cMoonPoints: 123 } })

  await api.call('post', '/api/admin/cmoon-rank-player', { userId: admin.id, body: { userId: target.id, rankId: rank.id } })

  const fresh = await prisma.user.findUnique({ where: { id: target.id }, select: { cMoonPoints: true } })
  assert.equal(fresh.cMoonPoints, 123)
})
