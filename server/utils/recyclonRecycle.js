// server/utils/recyclonRecycle.js
//
// Pure rules for the Henry Orbit's Recyclon feature (server/api/czone/recyclon/recycle.post.js,
// server/api/czone/recyclon/empty.post.js) — deliberately import-free, same reasoning as
// server/utils/lockRules.js's own header comment, so these can be unit tested under plain
// `node --test` with no Nuxt/Nitro alias resolution (see tests/recyclonRecycle.test.js).
//
// The feature in one paragraph: a player can "recycle" an owned copy of an over-minted cToon to
// the Official account (CartoonReOrbitOfficial — see getOfficialUsername in
// server/utils/systemAccounts.js; this feature does NOT use a separate dedicated account).
// Recycling REASSIGNS the UserCtoon row's ownership and flags it UserCtoon.isRecycled; it is
// never deleted, so the copy stays fully traceable and every OTHER mint keeps its original mint
// number forever. See Ctoon.recyclonRecycledCount's own schema comment for why "in circulation"
// is a derived display number, never touching the authoritative Ctoon.totalMinted that gates
// cMart sold-out state and new-mint-number assignment.
//
// The Official account's own cZone page (server/api/czone/[username].get.js) shows the 40 most
// recently recycled, still-pending (UserCtoon.isRecycled && isFlushed IS NULL) copies as a
// DERIVED view of zone 0 — there is no manual placement step here at all (unlike this feature's
// original design, which wrote an explicit {id, x, y} into the account's own cZone layoutData;
// that whole mechanism is gone now that the display is just a live query). "Empty"
// (server/api/czone/recyclon/empty.post.js) sets isFlushed true on every currently-pending copy,
// which is what actually removes them from that query — not a cZone layout edit.

// A cToon must have more than this many copies in circulation to be recycle-eligible at all, and
// recycling always stops once circulation would reach exactly this floor. Originally fixed at
// 500 for every cToon; now admin-configurable via ReOrbitRecyclonConfig.circulationFloor (see
// that column's own schema comment), read by every caller and passed into isRecycleEligible
// below. This constant is now only the FALLBACK used before any config row exists at all (i.e.
// before an admin has ever saved these settings once) — 400, matching that column's own
// @default, kept in sync so the two can never silently drift apart.
export const DEFAULT_RECYCLON_CIRCULATION_FLOOR = 400

// Matches the design-space canvas MyCzone.vue renders into (CANVAS_W/CANVAS_H there) and the
// default toon footprint (TOON_SIZE there) — kept as plain local constants rather than importing
// that component (a .vue file can't be imported from plain Node anyway).
export const CANVAS_W = 800
export const CANVAS_H = 600
export const TOON_SIZE = 80

/**
 * Deterministic grid position for the Nth (0-based) entry in the Official cZone's zone-0
 * Recyclon display (server/api/czone/[username].get.js) — there is nothing to randomize
 * against (unlike the old pickRandomPlacement this replaces): this list is a fresh query result
 * every time the page loads, never a persisted layout, so the same copy always lands in the same
 * slot for as long as it stays among the 40 most recently recycled pending copies.
 */
export function gridPlacement(index) {
  const cols = Math.max(1, Math.floor(CANVAS_W / TOON_SIZE))
  return { x: (index % cols) * TOON_SIZE, y: Math.floor(index / cols) * TOON_SIZE }
}

/**
 * How many copies of this cToon are still in player hands — the number shown on infocards.
 * NEVER derived from Ctoon.totalMinted being lowered (see this file's header comment): recycling
 * only ever increments recyclonRecycledCount, so this is simple subtraction, not a live scan.
 */
export function getCirculatingCount(ctoon) {
  const totalMinted = Number(ctoon?.totalMinted) || 0
  const recycled = Number(ctoon?.recyclonRecycledCount) || 0
  return Math.max(0, totalMinted - recycled)
}

/**
 * True once there are more than `floor` copies still in circulation. `floor` is the caller's
 * responsibility to resolve (ReOrbitRecyclonConfig.circulationFloor, falling back to
 * DEFAULT_RECYCLON_CIRCULATION_FLOOR if no config row exists yet) — this function stays
 * deliberately import-free and DB-unaware, same reasoning as this file's own header comment.
 */
export function isRecycleEligible(ctoon, floor = DEFAULT_RECYCLON_CIRCULATION_FLOOR) {
  return getCirculatingCount(ctoon) > floor
}

/**
 * Which admin-configured donation-milestone rewards fire for a user whose LIFETIME donation
 * count just became `newCount`. Each distinct threshold among `rewardRows` refires every multiple
 * of itself (a threshold of 25 fires at 25, 50, 75, ...), independently of every other configured
 * threshold — so two thresholds (say 10 and 25) each refire on their own schedule, and a count
 * that is a multiple of both fires both sets of rewards. `rewardRows` is the flat list of
 * ReOrbitRecyclonDonationReward rows (any shape with a numeric `.threshold`); returns the subset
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

/**
 * Display-only progress toward a single donation-milestone threshold, for the player-facing
 * "what do I get for recycling" status page (server/api/czone/recyclon/status.get.js) — NOT used
 * by recycle.post.js's actual grant logic, which is resolveDonationMilestones above plus the
 * ReOrbitRecyclonDonationClaim unique-constraint race guard. `timesReached` is how many times
 * this threshold has already fired for the user (floor(count / threshold)); `progress`/
 * `remaining` describe how close the NEXT firing is (count % threshold, out of threshold).
 */
export function resolveMilestoneProgress(donationCount, threshold) {
  const count = Math.max(0, Number(donationCount) || 0)
  const t = Number(threshold)
  if (!Number.isInteger(t) || t <= 0) return { timesReached: 0, progress: 0, remaining: 0 }
  return { timesReached: Math.floor(count / t), progress: count % t, remaining: t - (count % t) }
}
