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
