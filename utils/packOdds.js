// utils/packOdds.js
// Pack odds (a cToon's weight within its rarity, and a rarity's pull chance) have 2 decimal places.
// The sums and splits work in whole hundredths so float error can't leave a total at 99.99999.

export const MIN_ODDS = 0.01

const toCents = (n) => Math.round((Number(n) || 0) * 100)

export const roundOdds = (n) => toCents(n) / 100

export const sumOdds = (values) => values.reduce((total, v) => total + toCents(v), 0) / 100

/** `total` split into `n` shares that differ by at most 0.01 and add back up to exactly `total`. */
export function splitOdds(total, n) {
  const cents = toCents(total)
  const base = Math.floor(cents / n)
  const extra = cents - base * n
  return Array.from({ length: n }, (_, i) => (base + (i < extra ? 1 : 0)) / 100)
}

/** True for 0.01–100 (after rounding to 2 places). */
export const isValidOdds = (n) => Number.isFinite(Number(n)) && roundOdds(n) >= MIN_ODDS && roundOdds(n) <= 100

/**
 * `shares` (nonnegative numbers, any scale — callers pass "remaining ÷ initial quantity" fractions,
 * see server/utils/packOddsBalance.js) turned into weights that sum to exactly `total`, each one
 * proportional to its own share, and none below MIN_ODDS. Every entry gets at least MIN_ODDS even
 * if its share rounds to 0 cents on its own — this is for live options only (an exhausted one is
 * dropped by the caller, never passed in at a literal 0 share), so a near-empty option still gets
 * drawn once in a while rather than silently vanishing below the odds floor.
 *
 * Proportional "floor, then hand out the leftover/clawed-back cents by largest remainder" — same
 * cents-based precision discipline as splitOdds, just weighted instead of equal.
 */
export function distributeProportional(shares, total = 100) {
  const n = shares.length
  if (n === 0) return []
  const totalCents = toCents(total)
  const minCents = toCents(MIN_ODDS)
  const safeShares = shares.map(s => (Number.isFinite(s) && s > 0 ? s : 0))
  const sumShares = safeShares.reduce((a, b) => a + b, 0)
  const raw = sumShares > 0
    ? safeShares.map(s => (s / sumShares) * totalCents)
    : safeShares.map(() => totalCents / n)

  const cents = raw.map(v => Math.max(minCents, Math.floor(v)))
  let diff = totalCents - cents.reduce((a, b) => a + b, 0)
  // Gap between an option's true proportional share and what it was actually given — negative
  // for one the MIN_ODDS floor already bumped above its raw share, so it ranks last for a
  // leftover cent and first to be clawed back from, instead of `v - Math.floor(v)`, which would
  // read a floor-bumped option's own raw value as a big remainder and double-reward it.
  const gap = raw.map((v, i) => v - cents[i])

  if (diff > 0) {
    // Hand the leftover cents to whoever's furthest below their true proportional share.
    const order = gap.map((g, i) => ({ i, gap: g })).sort((a, b) => b.gap - a.gap)
    for (let k = 0; diff > 0; k++) {
      cents[order[k % n].i] += 1
      diff -= 1
    }
  } else if (diff < 0) {
    // Claw cents back from whoever's furthest ABOVE their true share, never below MIN_ODDS.
    const order = gap.map((g, i) => ({ i, gap: g })).sort((a, b) => a.gap - b.gap)
    let k = 0
    while (diff < 0 && k < n * 1000) {
      const idx = order[k % n].i
      if (cents[idx] > minCents) { cents[idx] -= 1; diff += 1 }
      k += 1
    }
  }

  return cents.map(c => c / 100)
}
