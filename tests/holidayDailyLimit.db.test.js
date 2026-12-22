// "Override Daily Gift Limits" on a holiday event: the mint worker (server/utils/mintCtoon.js) must allow exactly
// X cMart buys per user per item per day, in place of the cToon's own limits, release date and minting window.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, mkUser, mkCtoon } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, processMintJob

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ processMintJob } = await import('../server/utils/mintCtoon.js'))
})

const HOUR = 60 * 60 * 1000
const buy = (userId, ctoon) => processMintJob({ data: { userId, ctoonId: ctoon.id, effectivePrice: ctoon.price, saleId: null } }, prisma)
const copies = (userId, ctoonId) => prisma.userCtoon.count({ where: { userId, ctoonId } })

const mkEvent = (ctoons, dailyLimitOverride) => prisma.holidayEvent.create({
  data: {
    name: `Event ${randomUUID()}`,
    startsAt: new Date(Date.now() - 72 * HOUR),
    endsAt: new Date(Date.now() + 72 * HOUR),
    dailyLimitOverride,
    items: { create: ctoons.map(c => ({ ctoonId: c.id })) }
  }
})

run('allows X of each item per day, over the cToon\'s own per-user limit', async () => {
  const user = await mkUser(prisma, { points: 10000 })
  const items = [await mkCtoon(prisma, { perUserLimit: 1 }), await mkCtoon(prisma, { perUserLimit: 1 })]
  await mkEvent(items, 2)

  for (const item of items) {
    await buy(user.id, item)
    await buy(user.id, item)
    await assert.rejects(buy(user.id, item), /daily limit reached/i)
    assert.equal(await copies(user.id, item.id), 2)
    assert.equal((await prisma.ctoon.findUnique({ where: { id: item.id } })).totalMinted, 2)
  }
})

run('concurrent buys cannot exceed the limit', async () => {
  const user = await mkUser(prisma, { points: 10000 })
  const item = await mkCtoon(prisma)
  await mkEvent([item], 2)
  await Promise.allSettled([1, 2, 3, 4, 5].map(() => buy(user.id, item)))
  assert.equal(await copies(user.id, item.id), 2)
})

run('purchases from an earlier day do not count', async () => {
  const user = await mkUser(prisma, { points: 10000 })
  const item = await mkCtoon(prisma)
  await mkEvent([item], 1)
  await prisma.cmartPurchaseLog.create({ data: { userId: user.id, ctoonId: item.id, createdAt: new Date(Date.now() - 25 * HOUR) } })
  await buy(user.id, item)
  await assert.rejects(buy(user.id, item), /daily limit reached/i)
})

run('ignores the release date, the ended minting window and its finalized quantity', async () => {
  const user = await mkUser(prisma, { points: 10000 })
  const item = await mkCtoon(prisma, {
    releaseDate: new Date(Date.now() + 24 * HOUR),
    mintLimitType: 'timeBased',
    mintEndDate: new Date(Date.now() - HOUR),
    quantity: 0,
    timeBasedLimitCount: 1
  })
  await mkEvent([item], 3)
  for (let i = 0; i < 3; i++) await buy(user.id, item)
  assert.equal(await copies(user.id, item.id), 3)
})

run('with the override off, the cToon\'s own limit still applies', async () => {
  const user = await mkUser(prisma, { points: 10000 })
  const item = await mkCtoon(prisma, { perUserLimit: 1 })
  await mkEvent([item], null)
  await buy(user.id, item)
  await assert.rejects(buy(user.id, item), /purchase limit/i)
})
