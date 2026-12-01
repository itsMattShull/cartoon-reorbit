// server/utils/toiletFlush.js
//
// Pure rules for the ReOrbit Toilet feature (server/api/czone/toilet/flush.post.js,
// server/api/czone/toilet/plunge.post.js) — deliberately import-free, same reasoning as
// server/utils/lockRules.js's own header comment, so these can be unit tested under plain
// `node --test` with no Nuxt/Nitro alias resolution (see tests/toiletFlush.test.js).
//
// The feature in one paragraph: a player can "flush" an owned copy of an over-minted cToon to
// the ReOrbit Toilet system account (mirrors the existing CartoonReOrbitOfficial account
// convention — see server/api/admin/ctoons/[id]/give-to-official.post.js). Flushing REASSIGNS
// the UserCtoon row's ownership; it is never deleted, so the copy stays fully traceable and every
// OTHER mint keeps its original mint number forever. See Ctoon.toiletFlushedCount's own schema
// comment for why "in circulation" is a derived display number, never touching the authoritative
// Ctoon.totalMinted that gates cMart sold-out state and new-mint-number assignment.

// Matches the design-space canvas MyCzone.vue renders into (CANVAS_W/CANVAS_H there) and the
// default toon footprint (TOON_SIZE there) — kept as plain local constants rather than importing
// that component (a .vue file can't be imported from plain Node anyway).
export const CANVAS_W = 800
export const CANVAS_H = 600
export const TOON_SIZE = 80

// A cToon must have more than this many copies in circulation to be flush-eligible at all, and
// flushing always stops once circulation would reach exactly this floor — fixed for every cToon,
// not admin-configurable, per this feature's own design.
export const TOILET_CIRCULATION_FLOOR = 300

export function getToiletUsername() {
  return process.env.TOILET_USERNAME || 'ReOrbitToilet'
}

/**
 * How many copies of this cToon are still in player hands — the number shown on infocards.
 * NEVER derived from Ctoon.totalMinted being lowered (see this file's header comment): flushing
 * only ever increments toiletFlushedCount, so this is simple subtraction, not a live scan.
 */
export function getCirculatingCount(ctoon) {
  const totalMinted = Number(ctoon?.totalMinted) || 0
  const flushed = Number(ctoon?.toiletFlushedCount) || 0
  return Math.max(0, totalMinted - flushed)
}

/** True once there are more than TOILET_CIRCULATION_FLOOR copies still in circulation. */
export function isFlushEligible(ctoon) {
  return getCirculatingCount(ctoon) > TOILET_CIRCULATION_FLOOR
}

/**
 * A random (x, y) for a newly-flushed toon's placement on the Toilet cZone's canvas, biased away
 * from exact overlaps with whatever's already displayed. Not a guarantee — `attempts` retries,
 * then falls back to the last candidate tried rather than looping forever, since a cluttered
 * display is still a perfectly fine outcome here (that's what Plunge is for).
 */
export function pickRandomPlacement(existingToons = [], attempts = 8) {
  const maxX = Math.max(0, CANVAS_W - TOON_SIZE)
  const maxY = Math.max(0, CANVAS_H - TOON_SIZE)
  const overlaps = (x, y) => existingToons.some(t => {
    const tx = Number(t?.x) || 0
    const ty = Number(t?.y) || 0
    return Math.abs(tx - x) < TOON_SIZE && Math.abs(ty - y) < TOON_SIZE
  })
  let candidate = { x: Math.floor(Math.random() * (maxX + 1)), y: Math.floor(Math.random() * (maxY + 1)) }
  for (let i = 0; i < attempts; i++) {
    if (!overlaps(candidate.x, candidate.y)) return candidate
    candidate = { x: Math.floor(Math.random() * (maxX + 1)), y: Math.floor(Math.random() * (maxY + 1)) }
  }
  return candidate
}

/**
 * Which admin-configured donation-milestone rewards fire for a user whose LIFETIME donation
 * count just became `newCount`. Each distinct threshold among `rewardRows` refires every multiple
 * of itself (a threshold of 25 fires at 25, 50, 75, ...), independently of every other configured
 * threshold — so two thresholds (say 10 and 25) each refire on their own schedule, and a count
 * that is a multiple of both fires both sets of rewards. `rewardRows` is the flat list of
 * ReOrbitToiletDonationReward rows (any shape with a numeric `.threshold`); returns the subset
 * whose threshold evenly divides newCount. A newCount of 0 never matches (there is no "threshold
 * zero" to divide by in any sane configuration, and this guards a stray 0/negative threshold row
 * from matching every single donation).
 */
export function resolveDonationMilestones(newCount, rewardRows = []) {
  const count = Number(newCount) || 0
  if (count <= 0) return []
  return rewardRows.filter(r => {
    const threshold = Number(r?.threshold)
    return Number.isInteger(threshold) && threshold > 0 && count % threshold === 0
  })
}
