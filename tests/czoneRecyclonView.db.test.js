// Real-Postgres coverage for server/api/czone/[username].get.js's Henry Orbit's Recyclon
// derived zone-0 view: the Official account's own zone 0 shows the 40 most recently recycled,
// still-pending (isRecycled && isFlushed IS NULL) copies it owns, most recent first — never a
// flushed or non-recycled copy, and never affects any other account's own real zone-0 layout.
//
// OFFICIAL_USERNAME is set to a per-file random value in before()/restored in after() so this
// file's Official-account fixture can never collide with another test file's own fixture or a
// real 'CartoonReOrbitOfficial' row left over from somewhere else.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  // The endpoint's recentLogs query (server/api/czone/[username].get.js) has no WHERE clause at
  // all — correct in production, where RecyclonRecycle only ever holds rows for the one real
  // Official account — but this shared, never-truncated test database accumulates rows from every
  // past run of every recyclon test file, which would otherwise crowd out this run's own fixtures
  // in the global "most recent" ordering these tests assert on.
  await prisma.recyclonRecycle.deleteMany({})
  const handler = (await import('../server/api/czone/[username].get.js')).default
  api = await startApi([{ method: 'get', path: '/api/czone/:username', handler }])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  delete process.env.OFFICIAL_USERNAME
})

// Backdates the RecyclonRecycle row's recycledAt so ordering is deterministic in the test rather
// than racing real wall-clock time between inserts.
async function mkPendingRecycled(userId, ctoonId, recycledAt) {
  const uc = await mkUserCtoon(prisma, official.id, ctoonId, { isRecycled: true })
  await prisma.recyclonRecycle.create({ data: { userId, ctoonId, userCtoonId: uc.id, mintNumber: uc.mintNumber, recycledAt } })
  return uc
}

run('zone 0 shows only pending recycled copies, most recently recycled first', async () => {
  const recycler = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma)
  const now = Date.now()
  const older = await mkPendingRecycled(recycler.id, ctoon.id, new Date(now - 60000))
  const newer = await mkPendingRecycled(recycler.id, ctoon.id, new Date(now))

  // Never shown: already flushed, and the account's own ordinary (non-recycled) collection.
  const flushedUc = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true })
  await prisma.recyclonRecycle.create({ data: { userId: recycler.id, ctoonId: ctoon.id, userCtoonId: flushedUc.id, mintNumber: flushedUc.mintNumber } })
  await prisma.userCtoon.update({ where: { id: flushedUc.id }, data: { isFlushed: true } })
  const ordinary = await mkUserCtoon(prisma, official.id, ctoon.id)

  // Called with userId: official.id purely so the response carries real UserCtoon ids to assert
  // on (see the endpoint's own viewerIsOwner tokenization comment) — nobody actually signs in as
  // the Official system account in real usage.
  const res = await api.call('get', `/api/czone/${official.username}`, { userId: official.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.isReOrbitRecyclon, true)

  const zone0Ids = res.body.cZone.zones[0].toons.map(t => t.id)
  assert.deepEqual(zone0Ids, [newer.id, older.id], 'most recently recycled first, nothing flushed or ordinary included')
  for (const t of res.body.cZone.zones[0].toons) {
    assert.ok(Number.isInteger(t.x) && Number.isInteger(t.y), 'each entry gets a grid position')
    // Unlike a normally-placed toon, these entries have no placement-time snapshot to fall back
    // on (gridPlacement computes only {x, y}) -- without name/assetPath the client renders a blank
    // square even though the entry is really there (MyCzone.vue's <img> keys off toon.assetPath).
    assert.equal(t.name, ctoon.name)
    assert.equal(t.assetPath, ctoon.assetPath)
  }
  assert.ok(!zone0Ids.includes(flushedUc.id))
  assert.ok(!zone0Ids.includes(ordinary.id))
})

run('caps the display at 40 even when more pending copies exist', async () => {
  // The previous test's RecyclonRecycle rows stay in the table even once their UserCtoons are
  // flushed (flushing only clears isFlushed, it doesn't touch or backdate the audit-log row) —
  // and the endpoint's recentLogs query ranks by recycledAt with no WHERE at all, so a leftover
  // row from moments ago would still take a top-40 slot away from this test's own fixtures. Clear
  // the log table outright so only this test's 45 inserts are in play.
  await prisma.recyclonRecycle.deleteMany({})

  const recycler = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma)
  const now = Date.now()
  for (let i = 0; i < 45; i++) {
    await mkPendingRecycled(recycler.id, ctoon.id, new Date(now - i * 1000))
  }

  const res = await api.call('get', `/api/czone/${official.username}`, {})
  assert.equal(res.status, 200)
  assert.equal(res.body.cZone.zones[0].toons.length, 40)
})

run('a genuinely still-pending copy is never crowded out by newer RecyclonRecycle rows whose copies are no longer pending', async () => {
  // Reproduces a real report: a player's own recycled copy stopped showing on the Official
  // account's zone 0, despite never being flushed. RecyclonRecycle rows are a permanent audit
  // log -- they survive both "Empty" (only clears isFlushed) and the two ways a copy can leave
  // the Recyclon without an Empty (an admin manually scheduling it into a featured auction, or
  // the Official account sending it away in a trade -- both reset isRecycled/isFlushed to false,
  // see auctionOnlyRecycledFlag.db.test.js / tradeOwnership.db.test.js). If the query looked at
  // the globally most-recent RecyclonRecycle rows FIRST and only THEN checked which are still
  // pending, a flood of newer rows whose copies already left the Recyclon this way would push a
  // genuinely still-pending OLDER row out of the slice before that check ever ran.
  await prisma.recyclonRecycle.deleteMany({})
  const recycler = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma)
  const now = Date.now()

  const stillPending = await mkPendingRecycled(recycler.id, ctoon.id, new Date(now - 100000))

  // 45 newer RecyclonRecycle rows whose copies have since left the Recyclon without an Empty.
  for (let i = 0; i < 45; i++) {
    const uc = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: false })
    await prisma.recyclonRecycle.create({
      data: { userId: recycler.id, ctoonId: ctoon.id, userCtoonId: uc.id, mintNumber: uc.mintNumber, recycledAt: new Date(now - i * 1000) }
    })
  }

  const res = await api.call('get', `/api/czone/${official.username}`, { userId: official.id })
  assert.equal(res.status, 200)
  const zone0Ids = res.body.cZone.zones[0].toons.map(t => t.id)
  assert.ok(zone0Ids.includes(stillPending.id), 'the older, still-genuinely-pending copy must still appear')
})

run('an ordinary user\'s own zone 0 is untouched and isReOrbitRecyclon is false', async () => {
  const player = await mkUser(prisma)
  const ctoon = await mkCtoon(prisma)
  const uc = await mkUserCtoon(prisma, player.id, ctoon.id)
  await prisma.cZone.create({
    data: { userId: player.id, background: '', layoutData: { zones: [{ background: '', toons: [{ id: uc.id, x: 5, y: 5 }] }] } }
  })

  // Called AS the owner (userId set) — the endpoint only returns real UserCtoon ids to the
  // owner viewing their own cZone; a stranger gets a synthetic, position-stable token instead
  // (see the endpoint's own "recon vector for the trade-room exploit" comment), which is not
  // what this test is checking.
  const res = await api.call('get', `/api/czone/${player.username}`, { userId: player.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.isReOrbitRecyclon, false)
  assert.deepEqual(res.body.cZone.zones[0].toons.map(t => t.id), [uc.id])
})
