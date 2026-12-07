// Real-DB test for the new fields server/api/collections.get.js ships for the My Collection UI:
// `canRecycle` (drives the "Recycle-eligible only" filter toggle) and `isOgGtoon` (drives the new
// OG gToons tab). canRecycle mirrors server/api/ctoon/modal.get.js's own composite definition
// exactly (owner's copy, not burned, not locked, circulating count above the configured floor) —
// this test exercises that composite directly against a real Postgres row rather than trusting
// the mirrored logic matches by inspection.
//
// Skipped unless OWNERSHIP_TEST_DB is set:
//   OWNERSHIP_TEST_DB=postgresql://... REDIS_HOST=127.0.0.1 REDIS_PORT=6379 \
//     node --test tests/collectionsCanRecycleAndOgGtoon.db.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test

let prisma, api, handler

async function setup() {
  if (!prisma) {
    ;({ prisma } = await boot())
    ;({ default: handler } = await import('../server/api/collections.get.js'))
    api = await startApi([{ method: 'get', path: '/api/collections', handler }])
  }
  return { prisma, api }
}

run('canRecycle: above the floor and unlocked is recyclable; below the floor, locked, or burned is not', async () => {
  const { prisma, api } = await setup()
  const user = await mkUser(prisma)

  // Reset to the default floor (400) so this test is independent of whatever another test/run left behind.
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    update: { circulationFloor: 400 },
    create: { id: 'singleton', circulationFloor: 400 }
  })

  const eligibleCtoon = await mkCtoon(prisma, { totalMinted: 500, recyclonRecycledCount: 0 })
  const belowFloorCtoon = await mkCtoon(prisma, { totalMinted: 100, recyclonRecycledCount: 0 })
  const ogCtoon = await mkCtoon(prisma, { totalMinted: 500, recyclonRecycledCount: 0, isOgGtoon: true })

  const eligible = await mkUserCtoon(prisma, user.id, eligibleCtoon.id)
  const belowFloor = await mkUserCtoon(prisma, user.id, belowFloorCtoon.id)
  const locked = await mkUserCtoon(prisma, user.id, eligibleCtoon.id, { lockedByUserId: user.id })
  const burned = await mkUserCtoon(prisma, user.id, eligibleCtoon.id, { burnedAt: new Date() })
  const ogCopy = await mkUserCtoon(prisma, user.id, ogCtoon.id)

  const { status, body } = await api.call('get', '/api/collections', { userId: user.id })
  assert.equal(status, 200)

  const byId = new Map(body.map(row => [row.id, row]))

  assert.equal(byId.get(eligible.id).canRecycle, true, 'above the floor and unlocked: recyclable')
  assert.equal(byId.get(eligible.id).isLocked, false)

  assert.equal(byId.get(belowFloor.id).canRecycle, false, 'below the floor: not recyclable')

  assert.equal(byId.get(locked.id).canRecycle, false, 'locked: not recyclable even though above the floor')
  assert.equal(byId.get(locked.id).isLocked, true)

  assert.equal(byId.get(burned.id).canRecycle, false, 'burned: not recyclable even though above the floor')

  assert.equal(byId.get(ogCopy.id).isOgGtoon, true, 'OG gToon flag passes through for the new tab')
  assert.equal(byId.get(ogCopy.id).canRecycle, true, 'OG gToons use the same eligibility rule as any other cToon')
})

run('canRecycle respects a non-default configured circulation floor', async () => {
  const { prisma, api } = await setup()
  const user = await mkUser(prisma)

  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    update: { circulationFloor: 50 },
    create: { id: 'singleton', circulationFloor: 50 }
  })

  const ctoon = await mkCtoon(prisma, { totalMinted: 100, recyclonRecycledCount: 0 })
  const copy = await mkUserCtoon(prisma, user.id, ctoon.id)

  const { body } = await api.call('get', '/api/collections', { userId: user.id })
  const row = body.find(r => r.id === copy.id)
  assert.equal(row.canRecycle, true, '100 in circulation is above a floor of 50')

  // Restore the default so other tests in this run/file aren't affected by this floor.
  await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { circulationFloor: 400 } })
})
