// Saving the OG gToons "Queue Join Announcement Channel ID" through the real admin endpoint —
// see server/api/admin/game-config.post.js's ogGtoonsQueueDiscordChannelId handling and
// components/newsite/admin/legacy/AdminLegacyGames.vue's OgGtoons tab. Mirrors
// tests/adminGameConfigOgPack.db.test.js's shape for the same GameConfig row.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, admin, nobody

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const post = (await import('../server/api/admin/game-config.post.js')).default
  const get = (await import('../server/api/admin/game-config.get.js')).default
  api = await startApi([
    { method: 'post', path: '/api/admin/game-config', handler: post },
    { method: 'get', path: '/api/admin/game-config', handler: get }
  ])
  admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  nobody = await mkUser(prisma)
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) { await prisma.gameConfig.updateMany({ where: { gameName: 'OgGtoons' }, data: { ogGtoonsQueueDiscordChannelId: null } }); await prisma.$disconnect() }
})

const save = (body, userId = admin.id) => api.call('post', '/api/admin/game-config', { userId, body: { gameName: 'OgGtoons', ...body } })
const saved = () => prisma.gameConfig.findUnique({ where: { gameName: 'OgGtoons' } })

run('an admin can set the queue-join channel id, and clear it back to null; non-admins cannot', async () => {
  const channelId = '123456789012345678'
  assert.equal((await save({ ogGtoonsQueueDiscordChannelId: channelId }, nobody.id)).status, 403)
  const res = await save({ ogGtoonsQueueDiscordChannelId: channelId })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await saved()).ogGtoonsQueueDiscordChannelId, channelId)
  // GET returns the saved value (the form reads it from here)
  const got = await api.call('get', '/api/admin/game-config?gameName=OgGtoons', { userId: admin.id })
  assert.equal(got.body.ogGtoonsQueueDiscordChannelId, channelId)
  // a leading/trailing-whitespace resend still saves trimmed
  assert.equal((await save({ ogGtoonsQueueDiscordChannelId: `  ${channelId}  ` })).status, 200)
  assert.equal((await saved()).ogGtoonsQueueDiscordChannelId, channelId)
  // blank clears it back to null (falls back to the env var at announce time)
  assert.equal((await save({ ogGtoonsQueueDiscordChannelId: '' })).status, 200)
  assert.equal((await saved()).ogGtoonsQueueDiscordChannelId, null)
})

run('refused: a non-numeric value and one outside the 17-20 digit snowflake range', async () => {
  for (const bad of ['not-a-channel-id', '123', '1'.repeat(25), '12345abc678901234']) {
    const r = await save({ ogGtoonsQueueDiscordChannelId: bad })
    assert.equal(r.status, 400, `${bad}: ${JSON.stringify(r.body)}`)
  }
  // nothing was written by any of the refused attempts
  assert.equal((await saved())?.ogGtoonsQueueDiscordChannelId ?? null, null)
})
