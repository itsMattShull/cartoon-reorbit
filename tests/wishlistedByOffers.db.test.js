// Real-Postgres coverage for GET /api/ctoon/[id]/wishlisted-by — the "Wishlisted by" list on the
// cToon info card, which shows each player's point offer beside their username.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const handler = (await import('../server/api/ctoon/[id]/wishlisted-by.get.js')).default
  api = await startApi([{ method: 'get', path: '/api/ctoon/:id/wishlisted-by', handler }])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

run('returns each username with their own offer for this cToon, and no wishlist item id', async () => {
  const viewer = await mkUser(prisma)
  const a = await mkUser(prisma, { username: `a_${Date.now()}` })
  const b = await mkUser(prisma, { username: `b_${Date.now()}` })
  const [ctoon, otherCtoon] = [await mkCtoon(prisma), await mkCtoon(prisma)]
  await prisma.wishlistItem.createMany({
    data: [
      { userId: b.id, ctoonId: ctoon.id }, // no offer recorded: schema default of 0
      { userId: a.id, ctoonId: ctoon.id, offeredPoints: 1500 },
      { userId: a.id, ctoonId: otherCtoon.id, offeredPoints: 99 }
    ]
  })

  const res = await api.call('get', `/api/ctoon/${ctoon.id}/wishlisted-by`, { userId: viewer.id })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, {
    items: [
      { username: a.username, offeredPoints: 1500 },
      { username: b.username, offeredPoints: 0 }
    ],
    hasMore: false
  })
})

run('still requires a logged-in viewer', async () => {
  const ctoon = await mkCtoon(prisma)
  const res = await api.call('get', `/api/ctoon/${ctoon.id}/wishlisted-by`)
  assert.equal(res.status, 401)
})
