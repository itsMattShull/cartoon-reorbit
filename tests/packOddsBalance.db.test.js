// Trigger wiring for the pack odds auto-rebalance (server/utils/packOddsBalance.js): pack
// creation, going live (the cron sweep), and cleaning up a cToon that sold out through some OTHER
// channel (not a pack-open) while still sitting in a pack's pool. PATCH-triggered rebalancing and
// the sold-out-mid-open case are covered in tests/packDecimalOdds.db.test.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon } from './helpers/dbKit.js'
import { sumOdds } from '../utils/packOdds.js'

const run = skipUnlessDb ? test.skip : test
let prisma, rebalancePackOdds

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ rebalancePackOdds } = await import('../server/utils/packOddsBalance.js'))
})
after(async () => {})

const mkCtoons = (n, over) => Promise.all(Array.from({ length: n }, () => mkCtoon(prisma, over)))
const odds = async (packId) => {
  const pack = await prisma.pack.findUnique({ where: { id: packId }, include: { ctoonOptions: true } })
  return Object.fromEntries(pack.ctoonOptions.map(o => [o.ctoonId, o.weight]))
}

run('creating a pack computes its odds the same way editing does, ignoring whatever placeholder weight the rows were created with', async () => {
  const ctoons = await mkCtoons(3)
  // packs.post.js writes every new option with weight: 1 as a placeholder, then calls
  // rebalancePackOdds in the same transaction — reproduced here directly.
  const pack = await prisma.$transaction(async (tx) => {
    const p = await tx.pack.create({
      data: {
        name: 'New pack',
        inCmart: false,
        rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
        ctoonOptions: { create: ctoons.map(c => ({ ctoonId: c.id, weight: 1 })) }
      }
    })
    await rebalancePackOdds(tx, p.id)
    return p
  })

  const weights = await odds(pack.id)
  assert.deepEqual(Object.values(weights).sort(), [33.33, 33.33, 33.34])
  assert.equal(sumOdds(Object.values(weights)), 100)
})

run('going live (the scheduled-pack sweep) rebalances odds, not just toggles inCmart', async () => {
  const { JOB_HANDLERS } = await import('../server/cron/jobHandlers.js')
  const low = await mkCtoon(prisma, { quantity: 100 })
  const high = await mkCtoon(prisma, { quantity: 1000 })
  const owner = await mkUser(prisma)
  // Stock moved after the admin last saved this pack (85% of `low` sold elsewhere since) — the
  // weights on file are stale admin-set values that don't reflect that.
  await Promise.all(Array.from({ length: 85 }, () => mkUserCtoon(prisma, owner.id, low.id)))

  const pack = await prisma.pack.create({
    data: {
      name: 'Scheduled pack',
      inCmart: false,
      scheduledAt: new Date(Date.now() - 60_000),
      rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
      ctoonOptions: { create: [{ ctoonId: low.id, weight: 50 }, { ctoonId: high.id, weight: 50 }] }
    }
  })

  await JOB_HANDLERS.markScheduledPacksInCmart()

  const after_ = await prisma.pack.findUnique({ where: { id: pack.id }, select: { inCmart: true } })
  assert.equal(after_.inCmart, true)

  const weights = await odds(pack.id)
  // low: 15/100 = 0.15 remaining; high: 1000/1000 = 1.0 remaining. Share ratio 0.15 : 1.
  assert.equal(weights[low.id], 13.04)
  assert.equal(weights[high.id], 86.96)
})

run('rebalancing drops a cToon that already sold out through a non-pack channel, and shares its weight out', async () => {
  const soldElsewhere = await mkCtoon(prisma, { quantity: 1 })
  const fresh = await mkCtoon(prisma, { quantity: null })
  const owner = await mkUser(prisma)
  // Sold out via a direct mint, never through this pack's own open flow — nothing has pruned it yet.
  await mkUserCtoon(prisma, owner.id, soldElsewhere.id)

  const pack = await prisma.pack.create({
    data: {
      name: 'Stale pool pack',
      inCmart: true,
      rarityConfigs: { create: [{ rarity: 'Common', count: 2, probabilityPercent: 100 }] },
      ctoonOptions: { create: [{ ctoonId: soldElsewhere.id, weight: 40 }, { ctoonId: fresh.id, weight: 60 }] }
    }
  })

  await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))

  const weights = await odds(pack.id)
  assert.ok(!(soldElsewhere.id in weights))
  assert.equal(weights[fresh.id], 100)

  const rc = await prisma.packRarityConfig.findFirst({ where: { packId: pack.id, rarity: 'Common' } })
  assert.equal(rc.count, 1) // only one option left, so the per-pack pull count shrinks with it
})

run('a rarity left with zero options unlists the pack (REMOVE_ON_ANY_RARITY_EMPTY), same as a mid-open sellout would', async () => {
  const onlyOne = await mkCtoon(prisma, { quantity: 1 })
  const owner = await mkUser(prisma)
  await mkUserCtoon(prisma, owner.id, onlyOne.id)

  const pack = await prisma.pack.create({
    data: {
      name: 'About to empty',
      inCmart: true,
      sellOutBehavior: 'REMOVE_ON_ANY_RARITY_EMPTY',
      rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
      ctoonOptions: { create: [{ ctoonId: onlyOne.id, weight: 100 }] }
    }
  })

  const { unlisted } = await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))
  assert.equal(unlisted, true)
  const after_ = await prisma.pack.findUnique({ where: { id: pack.id }, select: { inCmart: true } })
  assert.equal(after_.inCmart, false)
})
