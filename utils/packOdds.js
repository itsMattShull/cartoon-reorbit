// utils/packOdds.js
// Auto-balanced pack odds: the numbers that make everything in a pack sell out at about the same time.
//
// How a pack is opened (server/utils/openUserPack.js): every rarity in the pack is a slot. A slot fires with its
// `probabilityPercent`; when it fires it hands out `count` DIFFERENT cToons of that rarity, picked by `weight`
// (a whole percent — a rarity's weights total 100, which is also the number players are shown).
//
// The rule is "a cToon's chance is its share of what is left to mint":
//
//   left(cToon)   = quantity − minted so far (from packs, the cMart, anywhere)
//   weight        = 100 × left ÷ (left of every cToon of that rarity in the pack)
//   rarity chance = opens that rarity needs to run dry ÷ opens the neediest rarity needs   (so the neediest is 100%)
//                   where opens needed = the rarity's total left ÷ cToons it hands out per open
//
// A cToon with twice as many copies left is pulled twice as often and a rarity with more left fires more often, so
// they all reach zero together — whatever had already been sold before the pack existed. The result is a snapshot:
// the server works it out again when the pack is saved, when it goes live in cMart, and each time a cToon sells out
// of it (server/utils/packOdds.js). Nothing is recalculated per pull.
//
// Pure, and its only import is the equally pure formatQuantity.js next door: the server writes these numbers, and
// the admin pack forms preview the same ones.

// The quantity a time-based cToon carries until its mint window closes.
import { TIME_BASED_CAP } from './formatQuantity.js'

/** Why a pack can't be auto-balanced (the `reason` of a failed computePackOdds). */
export const PACK_ODDS_REASON = Object.freeze({
  UNLIMITED_CTOON: 'UNLIMITED_CTOON', // a cToon with no fixed quantity has no "left" to take a share of
  NOTHING_LEFT: 'NOTHING_LEFT',       // every cToon in the pack is already sold out
  TOO_MANY_CTOONS: 'TOO_MANY_CTOONS'  // more than 100 cToons in one rarity: they can't each get a whole percent
})

/**
 * Copies of a cToon still to be minted.
 * Returns null when there is no fixed number (an unlimited cToon, or a time-based mint that is still open).
 *
 * @param {{ quantity: number | null, mintLimitType?: string, mintEndDate?: string | Date | null }} ctoon
 * @param {number} [minted]  copies minted so far, including any about to be minted
 */
export function ctoonLeft (ctoon, minted = 0, now = Date.now()) {
  if (!ctoon || ctoon.quantity == null) return null
  if (ctoon.quantity >= TIME_BASED_CAP) {
    // Window closed but the finalize job hasn't written the real quantity yet: nothing more can be minted.
    const closed = ctoon.mintLimitType === 'timeBased' && ctoon.mintEndDate && new Date(ctoon.mintEndDate).getTime() <= now
    return closed ? 0 : null
  }
  return Math.max(0, ctoon.quantity - (Number(minted) || 0))
}

/**
 * Splits `total` whole points across `shares` in proportion, every entry getting at least 1. Largest-remainder
 * rounding, so the result always adds up to exactly `total`. Returns null when it can't be done (more entries than
 * points, or nothing to share).
 *
 * @param {number[]} shares  positive numbers
 * @returns {number[] | null}
 */
export function apportionPercent (shares, total = 100) {
  const n = shares.length
  if (n === 0) return []
  if (n > total) return null
  const sum = shares.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return null

  const exact = shares.map(s => total * s / sum)
  const out = exact.map(x => Math.max(1, Math.floor(x)))
  let spare = total - out.reduce((a, b) => a + b, 0)
  // spare > 0: rounding down left points over — they go to whoever was rounded down the most.
  // spare < 0: the 1-point floor overspent — it comes back from whoever sits furthest above their exact share.
  while (spare !== 0) {
    const step = spare > 0 ? 1 : -1
    let pick = -1
    let best = -Infinity
    for (let i = 0; i < n; i++) {
      if (step < 0 && out[i] <= 1) continue
      const gap = step > 0 ? exact[i] - out[i] : out[i] - exact[i]
      if (gap > best) { best = gap; pick = i }
    }
    out[pick] += step
    spare -= step
  }
  return out
}

/**
 * The odds that make every cToon in the pack sell out together.
 *
 * @param {object} p
 * @param {Array<{ rarity: string, count: number }>} p.rarityConfigs  the pack's rarity slots
 * @param {Array<{ ctoonId: string, rarity: string, left: number | null }>} p.options
 *        every cToon in the pack with its ctoonLeft(). Sold-out cToons (left 0) are ignored: they are about to fall
 *        out of the pack. So are cToons whose rarity has no slot — they can never be pulled.
 * @returns {{
 *   ok: true,
 *   weights: Record<string, number>,        ctoonId -> whole percent within its rarity (each rarity totals 100)
 *   probabilities: Record<string, number>,  rarity  -> probabilityPercent (the neediest rarity is 100)
 *   opensToSellOut: number,                 opens it takes to empty the pack at these odds
 *   rarities: Array<{ rarity: string, left: number, ctoons: number, perOpen: number, opensNeeded: number }>
 * } | { ok: false, reason: string, ctoonId?: string, rarity?: string }}
 */
export function computePackOdds ({ rarityConfigs = [], options = [] } = {}) {
  const slotCount = new Map()
  for (const rc of rarityConfigs) {
    const count = Number(rc?.count)
    if (rc?.rarity && count > 0) slotCount.set(rc.rarity, count)
  }

  const liveByRarity = new Map()
  for (const o of options) {
    if (!slotCount.has(o.rarity)) continue
    if (o.left == null || !Number.isFinite(o.left)) {
      return { ok: false, reason: PACK_ODDS_REASON.UNLIMITED_CTOON, ctoonId: o.ctoonId, rarity: o.rarity }
    }
    if (o.left <= 0) continue
    if (!liveByRarity.has(o.rarity)) liveByRarity.set(o.rarity, [])
    liveByRarity.get(o.rarity).push(o)
  }
  if (!liveByRarity.size) return { ok: false, reason: PACK_ODDS_REASON.NOTHING_LEFT }

  const weights = {}
  const rarities = []
  for (const [rarity, live] of liveByRarity) {
    const lefts = live.map(o => o.left)
    const percents = apportionPercent(lefts)
    if (!percents) return { ok: false, reason: PACK_ODDS_REASON.TOO_MANY_CTOONS, rarity }
    live.forEach((o, i) => { weights[o.ctoonId] = percents[i] })

    const left = lefts.reduce((a, b) => a + b, 0)
    const perOpen = Math.min(slotCount.get(rarity), live.length)
    // Opens this rarity needs if its slot fired every time. A pack never holds two copies of the same cToon, so it
    // can't be fewer than the copies left of its biggest cToon.
    const opensNeeded = Math.max(left / perOpen, Math.max(...lefts))
    rarities.push({ rarity, left, ctoons: live.length, perOpen, opensNeeded })
  }

  const most = Math.max(...rarities.map(r => r.opensNeeded))
  const probabilities = {}
  for (const r of rarities) {
    probabilities[r.rarity] = Math.min(100, Math.max(1, Math.round(100 * r.opensNeeded / most)))
  }
  return { ok: true, weights, probabilities, opensToSellOut: Math.ceil(most), rarities }
}

/**
 * One sentence an admin can act on, for a pack computePackOdds couldn't balance.
 * @param {{ reason?: string, rarity?: string }} result  a failed computePackOdds result
 * @param {string} [ctoonName]  name of result.ctoonId, when the caller knows it
 */
export function packOddsProblem (result, ctoonName) {
  switch (result?.reason) {
    case PACK_ODDS_REASON.UNLIMITED_CTOON:
      return `Auto-balance odds needs every cToon in the pack to have a fixed quantity, and ${ctoonName ? `"${ctoonName}"` : 'one of them'} is unlimited (or its time-based mint is still open). Remove it or turn auto-balance off.`
    case PACK_ODDS_REASON.TOO_MANY_CTOONS:
      return `Auto-balance odds handles up to 100 cToons per rarity and ${result.rarity || 'one rarity'} has more. Remove some or turn auto-balance off.`
    case PACK_ODDS_REASON.NOTHING_LEFT:
      return 'Auto-balance odds has nothing to work with: no cToon in this pack has copies left to mint.'
    default:
      return 'Auto-balance odds could not be calculated for this pack.'
  }
}
