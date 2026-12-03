// server/utils/packOdds.js
// Keeps an auto-balanced pack's stored odds in step with what is left to mint. The formula itself is in
// utils/packOdds.js (shared with the admin pack forms, which preview the same numbers).
//
// A pack with `autoOdds` on has its PackCtoonOption.weight and PackRarityConfig.probabilityPercent rows written by
// the server instead of typed in by an admin, at exactly three moments:
//   1. when the pack is created or edited               server/api/admin/packs.post.js, packs/[id].patch.js
//   2. when it goes live in cMart at its scheduled time  server/cron/jobHandlers.js togglePacks
//   3. each time a cToon sells out of it                 server/utils/openUserPack.js (which prunes the option there)
// Between those moments the odds are fixed, exactly like a hand-set pack: nothing is recalculated per pull.
//
// Takes `tx` / `db` as a parameter and imports only the shared formula (through the package.json "#utils" import, not
// a bundler alias), so Nitro, the plain-Node cron scheduler and `node --test` can all load it.
import { computePackOdds, ctoonLeft, packOddsProblem, PACK_ODDS_REASON } from '#utils/packOdds.js'

/**
 * Works out a pack's odds from the live minted counts and updates whichever rows changed.
 *
 * The caller owns the serialisation: either it already holds the Pack row lock (the admin edit does, through its
 * UPDATE of the row; rebalancePackOdds below takes it explicitly) or nobody else can see the pack yet (it is being
 * created in this transaction). It does not look at `autoOdds` — the caller decides whether the pack wants this.
 *
 * @returns {Promise<
 *   { applied: true, changed: number, weights: object, probabilities: object, opensToSellOut: number } |
 *   { applied: false, reason: string, message: string }
 * >}
 */
export async function applyAutoOdds (tx, packId) {
  const pack = await tx.pack.findUnique({
    where: { id: packId },
    select: {
      id: true,
      rarityConfigs: { select: { id: true, rarity: true, count: true, probabilityPercent: true } },
      ctoonOptions: {
        select: {
          id: true,
          ctoonId: true,
          weight: true,
          ctoon: { select: { name: true, rarity: true, quantity: true, mintLimitType: true, mintEndDate: true } }
        }
      }
    }
  })
  if (!pack) return { applied: false, reason: 'PACK_NOT_FOUND', message: 'Pack not found.' }

  const ctoonIds = pack.ctoonOptions.map(o => o.ctoonId)
  const mintedRows = ctoonIds.length
    ? await tx.userCtoon.groupBy({ by: ['ctoonId'], where: { ctoonId: { in: ctoonIds } }, _count: { _all: true } })
    : []
  const minted = new Map(mintedRows.map(r => [r.ctoonId, r._count._all]))

  const odds = computePackOdds({
    rarityConfigs: pack.rarityConfigs,
    options: pack.ctoonOptions.map(o => ({
      ctoonId: o.ctoonId,
      rarity: o.ctoon.rarity,
      left: ctoonLeft(o.ctoon, minted.get(o.ctoonId) || 0)
    }))
  })
  if (!odds.ok) {
    const culprit = odds.ctoonId ? pack.ctoonOptions.find(o => o.ctoonId === odds.ctoonId)?.ctoon.name : undefined
    return { applied: false, reason: odds.reason, message: packOddsProblem(odds, culprit) }
  }

  let changed = 0
  for (const opt of pack.ctoonOptions) {
    const weight = odds.weights[opt.ctoonId]
    if (weight != null && weight !== opt.weight) {
      await tx.packCtoonOption.update({ where: { id: opt.id }, data: { weight } })
      changed++
    }
  }
  for (const rc of pack.rarityConfigs) {
    const probabilityPercent = odds.probabilities[rc.rarity]
    if (probabilityPercent != null && probabilityPercent !== rc.probabilityPercent) {
      await tx.packRarityConfig.update({ where: { id: rc.id }, data: { probabilityPercent } })
      changed++
    }
  }
  return {
    applied: true,
    changed,
    weights: odds.weights,
    probabilities: odds.probabilities,
    opensToSellOut: odds.opensToSellOut
  }
}

/**
 * For the admin create/edit handlers: true when a failed applyAutoOdds should reject the save. A pack with an
 * unlimited cToon (or too many in one rarity) can't be auto-balanced and the admin has to fix it; a pack with nothing
 * left to mint is merely spent, and must stay editable.
 */
export function autoOddsBlocksSave (result) {
  return !result.applied && result.reason !== PACK_ODDS_REASON.NOTHING_LEFT
}

/**
 * Recalculates one pack on its own (the go-live job). Takes the Pack row lock first — the same lock, in the same
 * order, as openUserPack — so it can't interleave with someone opening a pack of this type. A pack that isn't
 * auto-balanced is left exactly as it is.
 *
 * @param {import('@prisma/client').PrismaClient} db
 * @returns {ReturnType<typeof applyAutoOdds>}
 */
export async function rebalancePackOdds (db, packId) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Pack" WHERE "id" = ${packId} FOR NO KEY UPDATE`
    const pack = await tx.pack.findUnique({ where: { id: packId }, select: { autoOdds: true } })
    if (!pack) return { applied: false, reason: 'PACK_NOT_FOUND', message: 'Pack not found.' }
    if (!pack.autoOdds) return { applied: false, reason: 'AUTO_ODDS_OFF', message: 'This pack is not auto-balanced.' }
    return applyAutoOdds(tx, packId)
  }, { timeout: 15000, maxWait: 5000 })
}
