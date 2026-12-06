// Real-Postgres + Redis coverage for server/api/czone/recyclon/empty.post.js — "Empty" sets
// UserCtoon.isFlushed true on every currently-pending (isRecycled && isFlushed IS NULL) copy
// owned by the Official account, and the per-user cooldown that throttles it. There is no cZone
// layoutData involved any more (see recyclonRecycle.js's own header comment on why).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, official
const prevOfficialUsername = process.env.OFFICIAL_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.OFFICIAL_USERNAME = `CartoonReOrbitOfficial_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const emptyHandler = (await import('../server/api/czone/recyclon/empty.post.js')).default
  api = await startApi([{ method: 'post', path: '/api/czone/recyclon/empty', handler: emptyHandler }])
  official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', emptyCooldownSeconds: 60 },
    update: { emptyCooldownSeconds: 60 }
  })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.OFFICIAL_USERNAME = prevOfficialUsername
})

run('flushes every pending recycled copy, leaves everything else untouched', async () => {
  const ctoon = await mkCtoon(prisma)
  const pending1 = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true })
  const pending2 = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true })
  const alreadyFlushed = await mkUserCtoon(prisma, official.id, ctoon.id, { isRecycled: true, isFlushed: true })
  // The Official account's own ordinary (non-recycled) collection must never be touched.
  const ordinary = await mkUserCtoon(prisma, official.id, ctoon.id)

  const player = await mkUser(prisma)
  const res = await api.call('post', '/api/czone/recyclon/empty', { userId: player.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.success, true)

  const [p1, p2, af, ord] = await Promise.all([
    prisma.userCtoon.findUnique({ where: { id: pending1.id } }),
    prisma.userCtoon.findUnique({ where: { id: pending2.id } }),
    prisma.userCtoon.findUnique({ where: { id: alreadyFlushed.id } }),
    prisma.userCtoon.findUnique({ where: { id: ordinary.id } })
  ])
  assert.equal(p1.isFlushed, true)
  assert.equal(p2.isFlushed, true)
  assert.equal(af.isFlushed, true, 'already-flushed stays flushed (idempotent)')
  assert.equal(ord.isFlushed, null, 'a non-recycled copy is never touched')
  assert.equal(ord.isRecycled, false)
})

run('throttles a second empty from the same player within the configured cooldown', async () => {
  const player = await mkUser(prisma)

  const first = await api.call('post', '/api/czone/recyclon/empty', { userId: player.id })
  assert.equal(first.status, 200)

  const second = await api.call('post', '/api/czone/recyclon/empty', { userId: player.id })
  assert.equal(second.status, 429)

  // A different player is never throttled by someone else's cooldown.
  const otherPlayer = await mkUser(prisma)
  const third = await api.call('post', '/api/czone/recyclon/empty', { userId: otherPlayer.id })
  assert.equal(third.status, 200)
})

run('returns the configured empty sound path on success, null when none is set', async () => {
  const player = await mkUser(prisma)
  const noSound = await api.call('post', '/api/czone/recyclon/empty', { userId: player.id })
  assert.equal(noSound.status, 200)
  assert.equal(noSound.body.soundPath, null)

  await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { emptySoundPath: '/reorbit-recyclon/empty.mp3' } })
  try {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { emptyCooldownSeconds: 0 } })
    const player2 = await mkUser(prisma)
    const withSound = await api.call('post', '/api/czone/recyclon/empty', { userId: player2.id })
    assert.equal(withSound.status, 200)
    assert.equal(withSound.body.soundPath, '/reorbit-recyclon/empty.mp3')
  } finally {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { emptySoundPath: null, emptyCooldownSeconds: 60 } })
  }
})

run('a cooldown of 0 disables throttling entirely', async () => {
  await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { emptyCooldownSeconds: 0 } })
  try {
    const player = await mkUser(prisma)
    const first = await api.call('post', '/api/czone/recyclon/empty', { userId: player.id })
    assert.equal(first.status, 200)
    const second = await api.call('post', '/api/czone/recyclon/empty', { userId: player.id })
    assert.equal(second.status, 200)
  } finally {
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { emptyCooldownSeconds: 60 } })
  }
})
