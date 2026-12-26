// Opening a Holiday Item that changed hands. A box in a pending trade can't be opened, but accepting a trade leaves
// the box's OTHER offers PENDING (naming the previous owner). Those are dead and get withdrawn on open.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, startApi, mkUser, mkCtoon, mkUserCtoon } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, redeemWorker, mintWorker

before(async () => {
  if (skipUnlessDb) return
  process.env.HOLIDAY_REDEEM_QUEUE_KEY = `holidayTest-${randomUUID().slice(0, 8)}`
  ;({ prisma } = await boot())
  const { Worker } = await import('bullmq')
  const { processMintJob } = await import('../server/utils/mintCtoon.js')
  const connection = { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT) }
  mintWorker = new Worker(process.env.MINT_QUEUE_KEY, job => processMintJob(job, prisma), { connection })
  redeemWorker = (await import('../server/workers/holiday-redeem.worker.js')).default
  const handler = (await import('../server/api/holiday/redeem.post.js')).default
  api = await startApi([{ method: 'post', path: '/api/holiday/redeem', handler }])
})

after(async () => {
  await api?.close()
  await redeemWorker?.close()
  await mintWorker?.close()
})

async function mkBox(ownerId) {
  const box = await mkCtoon(prisma)
  const prize = await mkCtoon(prisma)
  await prisma.holidayEvent.create({
    data: {
      name: `Event ${randomUUID()}`,
      startsAt: new Date(Date.now() - 3600_000),
      endsAt: new Date(Date.now() + 3600_000),
      items: { create: [{ ctoonId: box.id }] },
      poolEntries: { create: [{ ctoonId: prize.id, probabilityPercent: 100 }] }
    }
  })
  return { uc: await mkUserCtoon(prisma, ownerId, box.id), prize }
}

const mkOffer = (initiatorId, recipientId, userCtoonId, role, status = 'PENDING') => prisma.tradeOffer.create({
  data: { initiatorId, recipientId, status, ctoons: { create: [{ userCtoonId, role }] } }
})
const statusOf = async (offer) => (await prisma.tradeOffer.findUnique({ where: { id: offer.id } })).status

const open = (userId, userCtoonId) => api.call('post', '/api/holiday/redeem', { userId, body: { userCtoonId } })

run('the new owner can open a box that still sits in the previous owner\'s pending offers', async () => {
  const [newOwner, previous, other] = [await mkUser(prisma), await mkUser(prisma), await mkUser(prisma)]
  const { uc, prize } = await mkBox(newOwner.id)
  const accepted = await mkOffer(previous.id, newOwner.id, uc.id, 'OFFERED', 'ACCEPTED')
  const stale = [
    await mkOffer(previous.id, other.id, uc.id, 'OFFERED'),
    await mkOffer(other.id, previous.id, uc.id, 'REQUESTED')
  ]
  const lock = await prisma.lockedPoints.create({
    data: { userId: other.id, amount: 50, reason: 'TRADE_OFFER', contextType: 'TRADE', contextId: stale[1].id }
  })

  const res = await open(newOwner.id, uc.id)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.reward.id, prize.id)
  for (const offer of stale) assert.equal(await statusOf(offer), 'WITHDRAWN')
  assert.equal(await statusOf(accepted), 'ACCEPTED')
  assert.equal((await prisma.lockedPoints.findUnique({ where: { id: lock.id } })).status, 'RELEASED')
})

run('a box in a pending trade cannot be opened', async () => {
  const [owner, other] = [await mkUser(prisma), await mkUser(prisma)]
  for (const [from, to, role] of [[owner, other, 'OFFERED'], [other, owner, 'REQUESTED']]) {
    const { uc } = await mkBox(owner.id)
    const offer = await mkOffer(from.id, to.id, uc.id, role)
    assert.equal((await open(owner.id, uc.id)).status, 409)
    assert.equal(await statusOf(offer), 'PENDING')
  }
})
