// Real-Postgres coverage for GlobalGameConfig.cMoonCaptainDisplayHomeTeamEnabled (default on) —
// a captain who's prestiged away from their captained ("home") cMoon (see
// tests/cmoonCaptainPrestige.db.test.js's own header for the preserveCaptaincy mechanic that
// creates this mismatch) should display EVERYWHERE — cZone, cMoon Enemy Raid and PvP participant
// cards — as still captaining and wearing the identity of their home team, not the prestige cMoon
// they actually belong to now. See resolveCaptainDisplayCMoonId in server/utils/cmoon.js, the one
// resolver every one of those surfaces calls, and this toggle's own schema comment.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, reassignUserCMoon, resolveCaptainDisplayCMoonId, invalidateGlobalConfigCache

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ reassignUserCMoon, resolveCaptainDisplayCMoonId, invalidateGlobalConfigCache } = await import('../server/utils/cmoon.js'))
  const czoneGet = (await import('../server/api/czone/[username].get.js')).default
  api = await startApi([
    { method: 'get', path: '/api/czone/:username', handler: czoneGet },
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
const setConfig = async (data) => {
  // Explicit on both branches — the singleton row persists across test runs against the same
  // DB, so an `update` that only sets the fields it cares about would leave
  // cMoonCaptainDisplayHomeTeamEnabled at whatever a PREVIOUS run last left it as.
  const fields = { cMoonEnabled: true, cMoonCaptainDisplayHomeTeamEnabled: true, ...data }
  const config = await prisma.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', ...fields },
    update: fields,
  })
  // getGlobalConfig() (used internally by czone/[username].get.js) caches for 30s in-process —
  // without invalidating, an earlier test's config in this same run can still be served stale.
  invalidateGlobalConfigCache()
  return config
}

// A captain who's prestiged away: home cMoon keeps their CMoonCaptain row (preserveCaptaincy),
// their own cMoonId now points to a different ("away") cMoon.
async function mkPrestigedCaptain() {
  const home = await mkCMoon({ name: `Home ${tag()}` })
  const away = await mkCMoon({ name: `Away ${tag()}`, isPrestigeCMoon: true })
  const captain = await mkAdmin()
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })
  await reassignUserCMoon(captain.id, away.id, { preserveCaptaincy: true })
  return { home, away, captain }
}

run('resolveCaptainDisplayCMoonId: returns the home cMoon id for a prestiged captain when the toggle is on (default)', async () => {
  const config = await setConfig({})
  const { home, away, captain } = await mkPrestigedCaptain()
  const result = await resolveCaptainDisplayCMoonId(captain.id, away.id, config)
  assert.equal(result, home.id)
})

run('resolveCaptainDisplayCMoonId: returns null when the toggle is off', async () => {
  const config = await setConfig({ cMoonCaptainDisplayHomeTeamEnabled: false })
  const { away, captain } = await mkPrestigedCaptain()
  const result = await resolveCaptainDisplayCMoonId(captain.id, away.id, config)
  assert.equal(result, null)
})

run('resolveCaptainDisplayCMoonId: returns null for an ordinary captain of their own current cMoon (no mismatch)', async () => {
  const config = await setConfig({})
  const home = await mkCMoon()
  const captain = await mkAdmin()
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })
  const result = await resolveCaptainDisplayCMoonId(captain.id, home.id, config)
  assert.equal(result, null)
})

run('resolveCaptainDisplayCMoonId: returns null for a user who captains nothing', async () => {
  const config = await setConfig({})
  const cMoon = await mkCMoon()
  const user = await mkUser(prisma)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId: cMoon.id } })
  const result = await resolveCaptainDisplayCMoonId(user.id, cMoon.id, config)
  assert.equal(result, null)
})

run('cZone: a prestiged captain displays their home team\'s identity and "Captain" label when the toggle is on', async () => {
  await setConfig({})
  const { home, away, captain } = await mkPrestigedCaptain()
  const viewer = await mkUser(prisma)

  const res = await api.call('get', `/api/czone/${captain.username}`, { userId: viewer.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.cMoon.id, home.id, 'shows the HOME (captained) cMoon, not the prestige one actually belonged to')
  assert.equal(res.body.cMoon.name, home.name)
  assert.equal(res.body.cMoonRankName, 'Captain')
  assert.notEqual(res.body.cMoon.id, away.id)
})

run('cZone: the same prestiged captain reverts to their real current (prestige) cMoon once the toggle is off', async () => {
  await setConfig({ cMoonCaptainDisplayHomeTeamEnabled: false })
  const { away, captain } = await mkPrestigedCaptain()
  const viewer = await mkUser(prisma)

  const res = await api.call('get', `/api/czone/${captain.username}`, { userId: viewer.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.cMoon.id, away.id, 'with the toggle off, today\'s behavior (current cMoon) is unchanged')
  assert.notEqual(res.body.cMoonRankName, 'Captain')
})

run('cZone: an ordinary (non-prestiged) captain still shows their own current team and "Captain" label regardless of the toggle', async () => {
  await setConfig({})
  const home = await mkCMoon()
  const captain = await mkAdmin()
  await prisma.user.update({ where: { id: captain.id }, data: { cMoonId: home.id } })
  await prisma.cMoonCaptain.create({ data: { cMoonId: home.id, userId: captain.id } })
  const viewer = await mkUser(prisma)

  const res = await api.call('get', `/api/czone/${captain.username}`, { userId: viewer.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.cMoon.id, home.id)
  assert.equal(res.body.cMoonRankName, 'Captain')
})
