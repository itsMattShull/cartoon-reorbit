// server/utils/packOddsBalance.js
// Rebalances a pack's PackCtoonOption weights so that, under even draw pressure, every
// limited-quantity cToon in a rarity empties out at roughly the same time — instead of a
// low-quantity cToon (say 5 copies) vanishing almost immediately while a high-quantity one (say
// 500 copies) barely moves. Two modes, per Pack.autoBalanceOdds:
//
//   - Auto (default): every option's weight is fully recomputed on every call, set proportional
//     to the cToon's own REMAINING FRACTION (remaining ÷ initial quantity), so a cToon that's 80%
//     sold out pulls the same share of draws whether its total run was 5 or 5000. Unlimited-
//     quantity cToons (never sell out) get a fixed baseline share (fraction = 1).
//   - Manual: the admin's own submitted weights are the source of truth and are left untouched —
//     UNLESS this call actually prunes a sold-out option, in which case survivors' CURRENT weights
//     (not their remaining-fraction) are proportionally renormalized back up to sum to 100, so the
//     admin's relative ratios are preserved rather than recomputed from scratch.
//
// Both modes bias pack-exclusive cToons (Ctoon.inCmart === false — not independently sellable, so
// this pack is their only source) to deplete faster than a non-exclusive one, by
// EXCLUSIVE_DEPLETION_BIAS. In auto mode that's a flat per-call multiplier on remaining fraction.
// In manual mode it's applied to each renormalize's newly-freed share rather than to survivors'
// whole standing weight, so it nudges exclusives further ahead every time a sellout frees up room
// without compounding into a runaway split after a couple of events. Either way, by the time a
// pack actually sells out, whatever's left skews toward non-exclusives rather than leaving the
// exclusives — the ones worth having — as the long tail.
//
// Also prunes any option whose cToon is ALREADY fully sold out — this catches a cToon that sold
// out through some OTHER channel (e.g. a direct cMart sale) while still sitting in this pack's
// pool, not just one that depletes mid pack-open. "sold out" -> "dropped from the pack" is a single
// rule enforced here, in one place, for every trigger, in both modes.
//
// Call wherever a pack's pool or live stock can meaningfully change: pack creation, pack edit (any
// modification replaces the whole pool, so this always re-fires), going live (scheduled or manual —
// stock may have moved since the admin last touched the pack), and openUserPack.js's own
// prune-sold-out-options step, which used to redistribute weight ad hoc and now just calls this.
import { distributeProportional } from '../../utils/packOdds.js'

// How many times more often a pack-exclusive cToon pulls draws than a non-exclusive one at the
// same remaining-fraction (auto mode) or current-weight (manual renormalize) — biases exclusives
// toward depleting first, so they're the minority of what's left by the time the pack sells out.
export const EXCLUSIVE_DEPLETION_BIAS = 4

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

    // Auto mode always recomputes, every call. Manual mode only touches weights when a prune
    // actually happened this call — otherwise the admin's own numbers stand exactly as submitted.
    if (remaining.length > 0 && (pack.autoBalanceOdds || depleted.length > 0)) {
      const bias = (opt) => (opt.ctoon.inCmart === false ? EXCLUSIVE_DEPLETION_BIAS : 1)
      const shares = pack.autoBalanceOdds
        ? remaining.map(opt => {
            const c = opt.ctoon
            // unlimited: fixed baseline, as if always freshly stocked
            const fraction = c.quantity === null ? 1 : Math.max(0, c.quantity - (minted.get(opt.ctoonId) || 0)) / c.quantity
            return fraction * bias(opt)
          })
        // Manual renormalize: survivors keep their OWN current weight (preserving the admin's
        // relative ratios instead of recomputing them) and only split up what the pruned
        // option(s) freed, biased toward exclusives. Applying the bias to the FREED share
        // only — rather than multiplying it onto each survivor's full current weight — keeps
        // this stable across repeated renormalizes: re-biasing the whole weight every time a
        // later cToon sells out would compound (4x, then 4x again, ...), overcorrecting toward
        // a 100/0 split after just a couple of sellouts instead of the intended flat ~4x pull.
        : (() => {
            const freed = Math.max(0, 100 - remaining.reduce((sum, opt) => sum + opt.weight, 0))
            const biasTotal = remaining.reduce((sum, opt) => sum + bias(opt), 0)
            return remaining.map(opt => opt.weight + freed * (bias(opt) / biasTotal))
          })()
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
