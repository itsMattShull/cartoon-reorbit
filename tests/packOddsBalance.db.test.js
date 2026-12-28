// Trigger wiring for the pack odds auto-rebalance (server/utils/packOddsBalance.js): pack
// creation, going live (the cron sweep), and cleaning up a cToon that sold out through some OTHER
// channel (not a pack-open) while still sitting in a pack's pool. PATCH-triggered rebalancing and
// the sold-out-mid-open case are covered in tests/packDecimalOdds.db.test.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserCtoon } from './helpers/dbKit.js'
import { sumOdds } from '../utils/packOdds.js'

const run = skipUnlessDb ? test.skip : test
let prisma, rebalancePackOdds, EXCLUSIVE_DEPLETION_BIAS

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ rebalancePackOdds, EXCLUSIVE_DEPLETION_BIAS } = await import('../server/utils/packOddsBalance.js'))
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
        autoBalanceOdds: true,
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
      autoBalanceOdds: true,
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

run('auto mode weights a pack-exclusive cToon EXCLUSIVE_DEPLETION_BIAS times a non-exclusive one at the same remaining fraction', async () => {
  const exclusive = await mkCtoon(prisma, { quantity: 100, inCmart: false }) // only obtainable here
  const sellableElsewhere = await mkCtoon(prisma, { quantity: 100, inCmart: true }) // also sold in cMart
  const pack = await prisma.pack.create({
    data: {
      name: 'Exclusivity bias pack',
      inCmart: true,
      autoBalanceOdds: true,
      rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
      ctoonOptions: { create: [{ ctoonId: exclusive.id, weight: 1 }, { ctoonId: sellableElsewhere.id, weight: 1 }] }
    }
  })

  await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))

  const weights = await odds(pack.id)
  assert.equal(Math.round((weights[exclusive.id] / weights[sellableElsewhere.id]) * 100) / 100, EXCLUSIVE_DEPLETION_BIAS)
})

run('manual mode: a plain save leaves the admin\'s own weights exactly as submitted', async () => {
  const [a, b, c] = await Promise.all([mkCtoon(prisma), mkCtoon(prisma), mkCtoon(prisma)])
  const pack = await prisma.pack.create({
    data: {
      name: 'Manual pack',
      inCmart: true,
      autoBalanceOdds: false,
      rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
      ctoonOptions: { create: [{ ctoonId: a.id, weight: 10 }, { ctoonId: b.id, weight: 30 }, { ctoonId: c.id, weight: 60 }] }
    }
  })

  // Nothing sold out, so nothing should prune or renormalize.
  await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))

  assert.deepEqual(await odds(pack.id), { [a.id]: 10, [b.id]: 30, [c.id]: 60 })
})

run('manual mode: a sellout renormalizes survivors by splitting up the freed share (biased by exclusivity), keeping their own weights as a base', async () => {
  const gone = await mkCtoon(prisma, { quantity: 1 })
  const exclusiveSurvivor = await mkCtoon(prisma, { inCmart: false })
  const sellableSurvivor = await mkCtoon(prisma, { inCmart: true })
  const owner = await mkUser(prisma)
  await mkUserCtoon(prisma, owner.id, gone.id) // sells it out

  const pack = await prisma.pack.create({
    data: {
      name: 'Manual pack, sellout mid-flight',
      inCmart: true,
      autoBalanceOdds: false,
      rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
      ctoonOptions: {
        create: [
          { ctoonId: gone.id, weight: 20 },
          { ctoonId: exclusiveSurvivor.id, weight: 40 },
          { ctoonId: sellableSurvivor.id, weight: 40 }
        ]
      }
    }
  })

  await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))

  const weights = await odds(pack.id)
  assert.ok(!(gone.id in weights))
  assert.equal(sumOdds(Object.values(weights)), 100)
  // Both survivors started at the same submitted weight (40). gone's freed 20 points split
  // 4:1 by exclusivity (16 to the exclusive, 4 to the non-exclusive) on top of their own base —
  // 40+16=56 and 40+4=44 — not a straight 4x multiple of each other, since the bias only applies
  // to the newly-freed share, not to each survivor's whole standing weight (see below: applying
  // the bias to the whole weight every renormalize would compound without bound).
  assert.deepEqual(weights, { [exclusiveSurvivor.id]: 56, [sellableSurvivor.id]: 44 })
})

run('manual mode: the exclusivity bias does not compound across repeated renormalizes', async () => {
  // 4 cToons, each starting at an even 25 — 2 sell out one at a time, each triggering its own
  // renormalize of the 2 survivors. If the bias were (wrongly) reapplied to the survivors' whole
  // weight every time instead of just to what's newly freed, 2 such events would already push the
  // exclusive one close to a 94:6 split (and a 3rd towards 99:1) instead of a bounded, modest skew.
  const exclusiveSurvivor = await mkCtoon(prisma, { inCmart: false })
  const sellableSurvivor = await mkCtoon(prisma, { inCmart: true })
  const goneFirst = await mkCtoon(prisma, { quantity: 1, inCmart: true })
  const goneSecond = await mkCtoon(prisma, { quantity: 1, inCmart: true })
  const owner = await mkUser(prisma)

  const pack = await prisma.pack.create({
    data: {
      name: 'Manual pack, two sellouts',
      inCmart: true,
      autoBalanceOdds: false,
      rarityConfigs: { create: [{ rarity: 'Common', count: 1, probabilityPercent: 100 }] },
      ctoonOptions: {
        create: [
          { ctoonId: exclusiveSurvivor.id, weight: 25 },
          { ctoonId: sellableSurvivor.id, weight: 25 },
          { ctoonId: goneFirst.id, weight: 25 },
          { ctoonId: goneSecond.id, weight: 25 }
        ]
      }
    }
  })

  await mkUserCtoon(prisma, owner.id, goneFirst.id)
  await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))
  const afterFirst = await odds(pack.id)
  // freed 25 split by bias across all 3 remaining (exclusive=4, the other two=1 each, total 6):
  // exclusive +16.67 -> 41.66(7); the other two +4.17 each -> 29.17 (goneSecond still in the pool)
  assert.equal(afterFirst[exclusiveSurvivor.id], 41.66)
  assert.equal(afterFirst[sellableSurvivor.id], 29.17)

  await mkUserCtoon(prisma, owner.id, goneSecond.id)
  await prisma.$transaction((tx) => rebalancePackOdds(tx, pack.id))
  const afterSecond = await odds(pack.id)
  // freed another 25 (100 - 75), split 4:1 again off of the PRE-existing 45/30 base -> +20 / +5
  assert.deepEqual(afterSecond, { [exclusiveSurvivor.id]: 65, [sellableSurvivor.id]: 35 })
  // Nowhere near the 94:6 (let alone 99:1) a compounding multiplier would have produced by now.
  assert.ok(afterSecond[sellableSurvivor.id] >= 30)
})
