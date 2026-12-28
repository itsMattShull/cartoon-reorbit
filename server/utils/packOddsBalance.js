// server/utils/packOddsBalance.js
// Auto-rebalances a pack's PackCtoonOption weights so that, under even draw pressure, every
// limited-quantity cToon in a rarity empties out at roughly the same time — instead of a
// low-quantity cToon (say 5 copies) vanishing almost immediately while a high-quantity one (say
// 500 copies) barely moves. The lever is each option's weight, not raw remaining count: weight is
// set proportional to the cToon's own REMAINING FRACTION (remaining ÷ initial quantity), so a
// cToon that's 80% sold out pulls the same share of draws whether its total run was 5 or 5000.
// Unlimited-quantity cToons (never sell out) get a fixed baseline share, as if permanently
// "freshly stocked" (fraction = 1) — there's no depletion fraction to compute for them.
//
// Also prunes any option whose cToon is ALREADY fully sold out — this catches a cToon that sold
// out through some OTHER channel (e.g. a direct cMart sale) while still sitting in this pack's
// pool, not just one that depletes mid pack-open. "sold out" -> "dropped from the pack" is a single
// rule enforced here, in one place, for every trigger.
//
// Call wherever a pack's pool or live stock can meaningfully change: pack creation, pack edit (any
// modification replaces the whole pool, so this always re-fires), going live (scheduled or manual —
// stock may have moved since the admin last touched the pack), and openUserPack.js's own
// prune-sold-out-options step, which used to redistribute weight ad hoc and now just calls this.
import { distributeProportional } from '../../utils/packOdds.js'

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} packId
 * @param {object} [opts]
 * @param {Record<string, number>} [opts.extraMinted] ctoonId -> extra copies minted THIS
 *   transaction that a live groupBy count wouldn't see yet (mints are queued, not written,
 *   mid pack-open) — added on top of the live count, not a replacement for it.
 * @param {{ pack: object, minted: Map<string, number> }} [opts.preloaded] skip the pack +
 *   minted-count queries when the caller already has them loaded in this same transaction
 *   (openUserPack.js does, right before pruning).
 * @returns {Promise<{ unlisted: boolean }>}
 */
export async function rebalancePackOdds(tx, packId, { extraMinted = null, preloaded = null } = {}) {
  const pack = preloaded?.pack || await tx.pack.findUnique({
    where: { id: packId },
    include: {
      rarityConfigs: { orderBy: { id: 'asc' } },
      ctoonOptions: { orderBy: { id: 'asc' }, include: { ctoon: true } }
    }
  })
  if (!pack) return { unlisted: false }

  let minted
  if (preloaded?.minted) {
    minted = new Map(preloaded.minted)
  } else {
    const ctoonIds = [...new Set(pack.ctoonOptions.map(o => o.ctoonId))]
    const mintedRows = ctoonIds.length
      ? await tx.userCtoon.groupBy({ by: ['ctoonId'], where: { ctoonId: { in: ctoonIds } }, _count: { _all: true } })
      : []
    minted = new Map(mintedRows.map(r => [r.ctoonId, r._count._all]))
  }
  if (extraMinted) {
    for (const [ctoonId, extra] of Object.entries(extraMinted)) {
      minted.set(ctoonId, (minted.get(ctoonId) || 0) + extra)
    }
  }

  const sellOutBehavior = pack.sellOutBehavior || 'REMOVE_ON_ANY_RARITY_EMPTY'
  let anyRarityEmpty = false
  let remainingRarityCount = 0

  for (const rc of pack.rarityConfigs) {
    const options = pack.ctoonOptions.filter(o => o.ctoon.rarity === rc.rarity)
    const depleted = []
    const remaining = []
    for (const opt of options) {
      const total = minted.get(opt.ctoonId) || 0
      const isOut = opt.ctoon.quantity !== null && total >= opt.ctoon.quantity
      ;(isOut ? depleted : remaining).push(opt)
    }

    if (depleted.length > 0) {
      await tx.packCtoonOption.deleteMany({ where: { id: { in: depleted.map(o => o.id) } } })
    }

    if (remaining.length > 0) {
      const shares = remaining.map(opt => {
        const c = opt.ctoon
        if (c.quantity === null) return 1 // unlimited: fixed baseline, as if always freshly stocked
        const left = Math.max(0, c.quantity - (minted.get(opt.ctoonId) || 0))
        return left / c.quantity
      })
      const weights = distributeProportional(shares)
      for (const [i, opt] of remaining.entries()) {
        if (opt.weight !== weights[i]) {
          await tx.packCtoonOption.update({ where: { id: opt.id }, data: { weight: weights[i] } })
        }
      }
    }

    const allowZeroCount = sellOutBehavior === 'KEEP_IF_SINGLE_RARITY_EMPTY'
    const nextCount = remaining.length
    if (nextCount < rc.count && (nextCount > 0 || allowZeroCount)) {
      await tx.packRarityConfig.update({ where: { id: rc.id }, data: { count: nextCount } })
    }

    if (!remaining.length) anyRarityEmpty = true
    else remainingRarityCount += 1
  }

  const shouldUnlist = sellOutBehavior === 'KEEP_IF_SINGLE_RARITY_EMPTY'
    ? remainingRarityCount === 0
    : anyRarityEmpty
  if (shouldUnlist) await tx.pack.update({ where: { id: pack.id }, data: { inCmart: false } })

  return { unlisted: shouldUnlist }
}
