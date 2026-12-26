// Opening a Holiday Item that changed hands. A box in a pending trade can't be opened, and offers left over from a
// previous owner are withdrawn the moment it changes hands (database trigger), so they don't count against the new one.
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
  const accept = (await import('../server/api/trade/offers/[id]/accept.post.js')).default
  api = await startApi([
    { method: 'post', path: '/api/holiday/redeem', handler },
    { method: 'post', path: '/api/trade/offers/:id/accept', handler: accept }
  ])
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

run('accepting a trade withdraws the box\'s other offers, and the new owner can open it', async () => {
  const [previous, newOwner, other] = [await mkUser(prisma), await mkUser(prisma), await mkUser(prisma, { points: 100 })]
  const { uc, prize } = await mkBox(previous.id)
  const accepted = await mkOffer(previous.id, newOwner.id, uc.id, 'OFFERED')
  const leftover = [
    await mkOffer(previous.id, other.id, uc.id, 'OFFERED'),
    await mkOffer(other.id, previous.id, uc.id, 'REQUESTED')
  ]
  const lock = await prisma.lockedPoints.create({
    data: { userId: other.id, amount: 50, reason: 'TRADE_OFFER', contextType: 'TRADE', contextId: leftover[1].id }
  })

  const trade = await api.call('post', `/api/trade/offers/${accepted.id}/accept`, { userId: newOwner.id })
  assert.equal(trade.status, 200, JSON.stringify(trade.body))
  assert.equal(await statusOf(accepted), 'ACCEPTED')
  for (const offer of leftover) assert.equal(await statusOf(offer), 'WITHDRAWN')
  assert.equal((await prisma.lockedPoints.findUnique({ where: { id: lock.id } })).status, 'RELEASED')

  const res = await open(newOwner.id, uc.id)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.reward.id, prize.id)
})

run('any other change of owner withdraws offers too; an update that keeps the owner does not', async () => {
  const [owner, next, other] = [await mkUser(prisma), await mkUser(prisma), await mkUser(prisma)]
  const { uc } = await mkBox(owner.id)
  const offer = await mkOffer(owner.id, other.id, uc.id, 'OFFERED')

  await prisma.userCtoon.update({ where: { id: uc.id }, data: { userId: owner.id, isTradeable: true } })
  assert.equal(await statusOf(offer), 'PENDING')
  await prisma.userCtoon.updateMany({ where: { id: uc.id }, data: { userId: next.id } })
  assert.equal(await statusOf(offer), 'WITHDRAWN')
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
