// Real-Postgres coverage for per-zone cZone border/glow cosmetics — a player equipping a
// DIFFERENT cMoon-affinity border/glow (or none) on each of their cZone zones instead of one
// account-wide choice (see server/utils/czoneZoneCosmetic.js's own header comment). Covers both
// the equip endpoints (server/api/czone/border.post.js, glow.post.js) with an optional
// zoneIndex, and the public GET endpoint's (server/api/czone/[username].get.js) per-zone
// resolution: an untouched zone inherits the account-wide default, a zone the player has
// explicitly picked something for (even "None") shows its own choice instead.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test

let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const borderHandler = (await import('../server/api/czone/border.post.js')).default
  const glowHandler = (await import('../server/api/czone/glow.post.js')).default
  const zoneHandler = (await import('../server/api/czone/[username].get.js')).default
  const saveHandler = (await import('../server/api/czone/save.post.js')).default
  api = await startApi([
    { method: 'post', path: '/api/czone/border', handler: borderHandler },
    { method: 'post', path: '/api/czone/glow', handler: glowHandler },
    { method: 'get', path: '/api/czone/:username', handler: zoneHandler },
    { method: 'post', path: '/api/czone/save', handler: saveHandler },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

// A CMoon with a border AND a glow the given user owns (UserCMoonBorder/UserCMoonGlow rows with
// no CZoneEffect, so resolveBorderStyle/resolveGlowStyle fall back to this cMoon's own `color`).
async function mkCMoonWithCosmetics(userId, { color = '#ff0000' } = {}) {
  const cMoon = await prisma.cMoon.create({
    data: { name: `cm_${Math.random().toString(36).slice(2, 10)}`, color }
  })
  await prisma.userCMoonBorder.create({ data: { userId, cMoonId: cMoon.id } })
  await prisma.userCMoonGlow.create({ data: { userId, cMoonId: cMoon.id } })
  return cMoon
}

const getZone = async (username) => {
  const res = await api.call('get', `/api/czone/${username}`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body
}

run('zoneIndex omitted keeps the existing account-wide equip behavior', async () => {
  const user = await mkUser(prisma)
  const cMoon = await mkCMoonWithCosmetics(user.id)

  const res = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id } })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.equippedBorderCMoonId, cMoon.id)

  const updated = await prisma.user.findUnique({ where: { id: user.id } })
  assert.equal(updated.equippedBorderCMoonId, cMoon.id)
  assert.equal(updated.equippedGlowCMoonId, null)

  // No CZone row was ever created by a global-only equip — this player has never touched the
  // per-zone picker.
  const cZone = await prisma.cZone.findUnique({ where: { userId: user.id } })
  assert.equal(cZone, null)
})

run('equipping a border for one zoneIndex only touches that zone, leaving the account default and other zones alone', async () => {
  const user = await mkUser(prisma)
  const cMoonA = await mkCMoonWithCosmetics(user.id, { color: '#111111' })
  const cMoonB = await mkCMoonWithCosmetics(user.id, { color: '#222222' })

  // Account-wide default stays whatever it already was equipped to.
  await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoonA.id } })
  // Zone 1 gets its OWN different border.
  const res = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoonB.id, zoneIndex: 1 } })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.zoneIndex, 1)
  assert.equal(res.body.borderCMoonId, cMoonB.id)

  // The account-wide field is untouched by the zone-scoped write.
  const updatedUser = await prisma.user.findUnique({ where: { id: user.id } })
  assert.equal(updatedUser.equippedBorderCMoonId, cMoonA.id)

  const data = await getZone(user.username)
  // Zone 0 never got its own pick — inherits the account-wide default (cMoonA).
  assert.equal(data.cZone.zones[0].borderCMoonId, cMoonA.id)
  assert.equal(data.cZone.zones[0].border.cMoonId, cMoonA.id)
  // Zone 1 shows its own explicit pick (cMoonB), not the inherited default.
  assert.equal(data.cZone.zones[1].borderCMoonId, cMoonB.id)
  assert.equal(data.cZone.zones[1].border.cMoonId, cMoonB.id)
})

run('equipping a glow for a zone clears that SAME zone\'s border, without touching other zones', async () => {
  const user = await mkUser(prisma)
  const cMoon = await mkCMoonWithCosmetics(user.id)

  await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 0 } })
  await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 1 } })

  const res = await api.call('post', '/api/czone/glow', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 0 } })
  assert.equal(res.status, 200, JSON.stringify(res.body))

  const data = await getZone(user.username)
  assert.equal(data.cZone.zones[0].borderCMoonId, null, 'zone 0\'s border was cleared by its own glow equip')
  assert.equal(data.cZone.zones[0].glowCMoonId, cMoon.id)
  assert.equal(data.cZone.zones[1].borderCMoonId, cMoon.id, 'zone 1 is untouched')
  assert.equal(data.cZone.zones[1].glowCMoonId, null)
})

run('explicitly un-equipping a zone shows "None" even while the account-wide default is still set', async () => {
  const user = await mkUser(prisma)
  const cMoon = await mkCMoonWithCosmetics(user.id)

  await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id } }) // account-wide default
  await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 0 } }) // zone 0 picks it too
  const res = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: null, zoneIndex: 0 } }) // then explicitly clears zone 0
  assert.equal(res.status, 200, JSON.stringify(res.body))

  const data = await getZone(user.username)
  assert.equal(data.cZone.zones[0].borderCMoonId, null)
  assert.equal(data.cZone.zones[0].border, null)
  // Zone 1 (never touched) still inherits the account-wide default.
  assert.equal(data.cZone.zones[1].borderCMoonId, cMoon.id)
})

run('equipping a cMoon the player has not earned a border for is rejected, for both global and zone-scoped equips', async () => {
  const user = await mkUser(prisma)
  const notOwned = await prisma.cMoon.create({ data: { name: `cm_${Math.random().toString(36).slice(2, 10)}`, color: '#333333' } })

  const globalRes = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: notOwned.id } })
  assert.equal(globalRes.status, 403)

  const zoneRes = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: notOwned.id, zoneIndex: 0 } })
  assert.equal(zoneRes.status, 403)
})

run('an out-of-range zoneIndex is rejected', async () => {
  const user = await mkUser(prisma)
  const cMoon = await mkCMoonWithCosmetics(user.id)

  // Default czoneCount is 3 (no GlobalGameConfig row, no additionalCzones) -> valid indexes 0..2.
  const tooHigh = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 3 } })
  assert.equal(tooHigh.status, 400)

  const negative = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: -1 } })
  assert.equal(negative.status, 400)

  const nonInteger = await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 1.5 } })
  assert.equal(nonInteger.status, 400)
})

run('a zone-scoped equip creates the CZone row from scratch when the player has never saved a layout', async () => {
  const user = await mkUser(prisma)
  const cMoon = await mkCMoonWithCosmetics(user.id)
  assert.equal(await prisma.cZone.findUnique({ where: { userId: user.id } }), null)

  const res = await api.call('post', '/api/czone/glow', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 2 } })
  assert.equal(res.status, 200, JSON.stringify(res.body))

  const cZone = await prisma.cZone.findUnique({ where: { userId: user.id } })
  assert.ok(cZone, 'CZone row was created')
  assert.equal(cZone.layoutData.zones.length, 3)
  assert.equal(cZone.layoutData.zones[2].glowCMoonId, cMoon.id)
  // The padded-in zones below the target index are untouched placeholders.
  assert.equal(cZone.layoutData.zones[0].glowCMoonId, undefined)
})

run('an ordinary layout save (background/toons only) never wipes a zone\'s own border/glow override', async () => {
  const user = await mkUser(prisma)
  const cMoon = await mkCMoonWithCosmetics(user.id)

  await api.call('post', '/api/czone/border', { userId: user.id, body: { cMoonId: cMoon.id, zoneIndex: 0 } })

  // save.post.js's own body shape: an array of { background, toons } per zone, nothing about
  // cosmetics — this is exactly what the Background-tab "Save" button sends after a player just
  // changes a background or moves a toon.
  const res = await api.call('post', '/api/czone/save', {
    userId: user.id,
    body: { zones: [{ background: 'some-bg.png', toons: [] }, { background: '', toons: [] }, { background: '', toons: [] }] }
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))

  const cZone = await prisma.cZone.findUnique({ where: { userId: user.id } })
  assert.equal(cZone.layoutData.zones[0].background, 'some-bg.png')
  assert.equal(cZone.layoutData.zones[0].borderCMoonId, cMoon.id, 'the zone\'s own border survived an unrelated layout save')
})
