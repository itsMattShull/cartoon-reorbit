// Real-Postgres coverage for the cZone favorite count shown next to the star toggle
// (server/api/czone/[username].get.js's favoriteCount, confirmed visible to everyone including the
// owner). Exercises the real favorite/unfavorite endpoints against the real FavoriteCzone table
// rather than mocking the count.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const czoneGet = (await import('../server/api/czone/[username].get.js')).default
  const favoritePost = (await import('../server/api/czone/favorites/[username].post.js')).default
  const favoriteDelete = (await import('../server/api/czone/favorites/[username].delete.js')).default
  api = await startApi([
    { method: 'get', path: '/api/czone/:username', handler: czoneGet },
    { method: 'post', path: '/api/czone/favorites/:username', handler: favoritePost },
    { method: 'delete', path: '/api/czone/favorites/:username', handler: favoriteDelete }
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

run('favoriteCount reflects the real FavoriteCzone row count, visible to a visitor and the owner alike', async () => {
  const owner = await mkUser(prisma)
  const fan1 = await mkUser(prisma)
  const fan2 = await mkUser(prisma)
  const stranger = await mkUser(prisma)

  let res = await api.call('get', `/api/czone/${owner.username}`, { userId: stranger.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.favoriteCount, 0, 'starts at zero with no favorites')
  assert.equal(res.body.isFavorited, false)

  assert.equal((await api.call('post', `/api/czone/favorites/${owner.username}`, { userId: fan1.id })).status, 200)
  assert.equal((await api.call('post', `/api/czone/favorites/${owner.username}`, { userId: fan2.id })).status, 200)

  res = await api.call('get', `/api/czone/${owner.username}`, { userId: stranger.id })
  assert.equal(res.body.favoriteCount, 2, 'counts both favorites for a visitor who has not favorited')
  assert.equal(res.body.isFavorited, false)

  res = await api.call('get', `/api/czone/${owner.username}`, { userId: fan1.id })
  assert.equal(res.body.favoriteCount, 2, 'the fan sees the same total count')
  assert.equal(res.body.isFavorited, true, 'and their own viewer-relative favorited flag')

  res = await api.call('get', `/api/czone/${owner.username}`, { userId: owner.id })
  assert.equal(res.body.favoriteCount, 2, 'the owner sees the count on their own zone too')

  assert.equal((await api.call('delete', `/api/czone/favorites/${owner.username}`, { userId: fan1.id })).status, 200)

  res = await api.call('get', `/api/czone/${owner.username}`, { userId: stranger.id })
  assert.equal(res.body.favoriteCount, 1, 'drops back down after an unfavorite')
})

run('favoriting one zone does not affect another user\'s favoriteCount', async () => {
  const ownerA = await mkUser(prisma)
  const ownerB = await mkUser(prisma)
  const fan = await mkUser(prisma)

  await api.call('post', `/api/czone/favorites/${ownerA.username}`, { userId: fan.id })

  const resA = await api.call('get', `/api/czone/${ownerA.username}`, { userId: fan.id })
  const resB = await api.call('get', `/api/czone/${ownerB.username}`, { userId: fan.id })
  assert.equal(resA.body.favoriteCount, 1)
  assert.equal(resB.body.favoriteCount, 0)
})
