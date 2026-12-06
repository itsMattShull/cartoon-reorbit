// Real-Postgres coverage for the "a captain keeps captaining their home cMoon through prestige"
// feature: reassignUserCMoon's new `preserveCaptaincy` option (passed by cmoonPrestige.js's
// prestigeUser — see that file's own comment on the call site) skips the usual "clean up this
// user's orphaned CMoonCaptain row for the cMoon they just left" step, but only when a caller
// deliberately opts in. Every other caller (admin reassignment via
// server/api/admin/users/[id]/update-cmoon.post.js, the captain-placement flow in
// cmoons/[id].put.js, an accepted CMoonChangeRequest, Balance Teams) must keep cleaning up
// captaincy exactly as before — a captain moved by any of those (including a brand-new captain
// placed onto a prestige-flagged cMoon) must show no trace of whatever cMoon they belonged to
// previously.
//
// Also covers server/api/cmoon/[id].get.js's captainMembers query: a captain whose cMoonId has
// moved elsewhere (preserveCaptaincy case) must still appear in that cMoon's "Top Ranking
// Members" list, labeled Captain — not just in the bare `captains` username array.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, reassignUserCMoon

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ reassignUserCMoon } = await import('../server/utils/cmoon.js'))
  const updateCmoonHandler = (await import('../server/api/admin/users/[id]/update-cmoon.post.js')).default
  const cmoonPageHandler = (await import('../server/api/cmoon/[id].get.js')).default
  api = await startApi([
    { method: 'post', path: '/api/admin/users/:id/update-cmoon', handler: updateCmoonHandler },
    { method: 'get', path: '/api/cmoon/:id', handler: cmoonPageHandler },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const tag = () => Math.random().toString(36).slice(2, 8)
const mkCMoon = (over = {}) => prisma.cMoon.create({ data: { name: `cMoon ${tag()}`, color: '#336699', ...over } })
const mkAdmin = () => mkUser(prisma, { username: `admin_${tag()}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)
const captainOf = (userId, cMoonId) => prisma.cMoonCaptain.findUnique({ where: { cMoonId_userId: { cMoonId, userId } } })

run('preserveCaptaincy: true keeps the CMoonCaptain row for the cMoon a captain just left', async () => {
  const home = await mkCMoon()
  const away = await mkCMoon()
  const captain = await mkAdmin()
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })

  await reassignUserCMoon(captain.id, away.id, { preserveCaptaincy: true })

  const moved = await prisma.user.findUnique({ where: { id: captain.id }, select: { cMoonId: true } })
  assert.equal(moved.cMoonId, away.id, 'the move itself must still happen normally')
  assert.ok(await captainOf(captain.id, home.id), 'the captaincy of the HOME cMoon must survive the move')
})

run('without preserveCaptaincy (the default), moving a captain away cleans up their old captaincy — same as before', async () => {
  const home = await mkCMoon()
  const away = await mkCMoon()
  const captain = await mkAdmin()
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })

  await reassignUserCMoon(captain.id, away.id)

  assert.equal(await captainOf(captain.id, home.id), null, 'the old captaincy must be cleaned up by default')
})

run('admin reassignment (the HTTP path every other caller uses) still strips old captaincy — a captain placed onto a new cMoon shows no trace of the old one', async () => {
  const home = await mkCMoon()
  const prestigeDestination = await mkCMoon({ isPrestigeCMoon: true })
  const captain = await mkAdmin()
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })

  const res = await api.call('post', `/api/admin/users/${captain.id}/update-cmoon`, {
    userId: (await mkAdmin()).id,
    body: { cMoonId: prestigeDestination.id },
  })
  assert.equal(res.status, 200)
  assert.equal(await captainOf(captain.id, home.id), null, 'moving a captain via the normal admin path must still drop their old captaincy')
})

run('cMoon page: a captain who prestiged away still shows up in Top Ranking Members as Captain, not just the bare captains list', async () => {
  const home = await mkCMoon()
  const away = await mkCMoon()
  const captain = await mkAdmin()
  const viewer = await mkUser(prisma)
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })

  await reassignUserCMoon(captain.id, away.id, { preserveCaptaincy: true })

  const res = await api.call('get', `/api/cmoon/${home.id}`, { userId: viewer.id })
  assert.equal(res.status, 200)
  assert.ok(res.body.captains.includes(captain.username), 'the bare captains array already worked before this change')
  const topRow = res.body.topRankMembers.find(m => m.username === captain.username)
  assert.ok(topRow, 'a captain whose cMoonId moved away must still appear in Top Ranking Members on their home cMoon\'s page')
  assert.equal(topRow.rankName, 'Captain')
})
