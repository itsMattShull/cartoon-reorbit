// Real-Postgres + Redis coverage for server/api/czone/toilet/plunge.post.js — clearing the
// ReOrbit Toilet account's cZone display, and the per-user cooldown that throttles it.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, toilet
const prevToiletUsername = process.env.TOILET_USERNAME

before(async () => {
  if (skipUnlessDb) return
  process.env.TOILET_USERNAME = `ReOrbitToilet_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  const plungeHandler = (await import('../server/api/czone/toilet/plunge.post.js')).default
  api = await startApi([{ method: 'post', path: '/api/czone/toilet/plunge', handler: plungeHandler }])
  toilet = await mkUser(prisma, { username: process.env.TOILET_USERNAME })
  await prisma.reOrbitToiletConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', plungeCooldownSeconds: 60 },
    update: { plungeCooldownSeconds: 60 }
  })
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.TOILET_USERNAME = prevToiletUsername
})

run('clears every zone of the Toilet cZone display', async () => {
  await prisma.cZone.upsert({
    where: { userId: toilet.id },
    create: {
      userId: toilet.id, background: '',
      layoutData: { zones: [{ background: 'bg1.png', toons: [{ id: 'uc1', x: 10, y: 10 }] }, { background: 'bg2.png', toons: [{ id: 'uc2', x: 20, y: 20 }] }] }
    },
    update: {
      layoutData: { zones: [{ background: 'bg1.png', toons: [{ id: 'uc1', x: 10, y: 10 }] }, { background: 'bg2.png', toons: [{ id: 'uc2', x: 20, y: 20 }] }] }
    }
  })

  const player = await mkUser(prisma)
  const res = await api.call('post', '/api/czone/toilet/plunge', { userId: player.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.success, true)

  const czone = await prisma.cZone.findUnique({ where: { userId: toilet.id } })
  assert.equal(czone.layoutData.zones.length, 2, 'zone count/backgrounds are preserved')
  assert.equal(czone.layoutData.zones[0].background, 'bg1.png')
  assert.deepEqual(czone.layoutData.zones[0].toons, [])
  assert.deepEqual(czone.layoutData.zones[1].toons, [])
})

run('throttles a second plunge from the same player within the configured cooldown', async () => {
  await prisma.cZone.upsert({
    where: { userId: toilet.id },
    create: { userId: toilet.id, background: '', layoutData: { zones: [{ background: '', toons: [] }] } },
    update: {}
  })
  const player = await mkUser(prisma)

  const first = await api.call('post', '/api/czone/toilet/plunge', { userId: player.id })
  assert.equal(first.status, 200)

  const second = await api.call('post', '/api/czone/toilet/plunge', { userId: player.id })
  assert.equal(second.status, 429)

  // A different player is never throttled by someone else's cooldown.
  const otherPlayer = await mkUser(prisma)
  const third = await api.call('post', '/api/czone/toilet/plunge', { userId: otherPlayer.id })
  assert.equal(third.status, 200)
})

run('a cooldown of 0 disables throttling entirely', async () => {
  await prisma.reOrbitToiletConfig.update({ where: { id: 'singleton' }, data: { plungeCooldownSeconds: 0 } })
  try {
    const player = await mkUser(prisma)
    const first = await api.call('post', '/api/czone/toilet/plunge', { userId: player.id })
    assert.equal(first.status, 200)
    const second = await api.call('post', '/api/czone/toilet/plunge', { userId: player.id })
    assert.equal(second.status, 200)
  } finally {
    await prisma.reOrbitToiletConfig.update({ where: { id: 'singleton' }, data: { plungeCooldownSeconds: 60 } })
  }
})
