// Codes advertised in the site-wide marquee (components/newsite/CodeMarquee.vue, mounted by
// layouts/newsite-template.vue between the ad bar and the nav bar).
//
// A code is shown only when ALL of these hold:
//   - an admin ticked "Public code" on it (ClaimCode.isPublic, off by default)
//   - its "Public After" time, if one is set, has passed (ClaimCode.publicAfter) — this lets a code
//     be redeemable by people who were given it before it is advertised to everyone
//   - it has started (no startsAt, or startsAt has passed) — a scheduled code is never leaked early
//   - it has not expired
//   - it still has claims left — a fully redeemed code would only send players to an error
// Hidden system codes (showInFrontend: false) are never shown, whatever their flag says.
//
// Order is oldest first, so a newly published code joins the end of the strip instead of
// reshuffling the ones already scrolling past.

// The marquee is on every page, so this is asked for on every server render and again by every
// open tab's poll. One short-lived in-process copy keeps that to a single small query per
// window. Time limits are re-checked on every read, so the cache can never show an expired code;
// the only lag is how long a newly ticked (or newly used-up) code takes to appear or drop out.
const CACHE_MS = 15_000
let cache = { at: 0, rows: null }

/** Test hook: forget the cached rows. */
export function clearPublicCodesCache() {
  cache = { at: 0, rows: null }
}

/** Pure: is this row showable at `now`? Exported for tests. */
export function isCodeCurrent(row, now = Date.now()) {
  if (!row?.isPublic || row.showInFrontend === false) return false
  if (row.publicAfter && new Date(row.publicAfter).getTime() > now) return false
  if (row.startsAt && new Date(row.startsAt).getTime() > now) return false
  if (row.expiresAt && new Date(row.expiresAt).getTime() <= now) return false
  if ((row._count?.claims ?? 0) >= row.maxClaims) return false
  return true
}

/**
 * The codes to show right now, oldest first, as `{ code, expiresAt }`.
 * `expiresAt` goes to the browser so an open tab can drop a code the moment it lapses
 * instead of waiting for its next poll.
 */
export async function listPublicCodes(db, { now = Date.now(), useCache = true } = {}) {
  let rows = cache.rows
  if (!useCache || !rows || now - cache.at > CACHE_MS || now < cache.at) {
    rows = await db.claimCode.findMany({
      // Time limits are deliberately not filtered here: a cached row may start, go public or lapse during
      // the cache window, and isCodeCurrent decides that on every read.
      where: { isPublic: true, showInFrontend: true },
      orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
      select: {
        code: true,
        isPublic: true,
        publicAfter: true,
        maxClaims: true,
        startsAt: true,
        expiresAt: true,
        _count: { select: { claims: true } }
      }
    })
    if (useCache) cache = { at: now, rows }
  }
  return rows
    .filter(r => isCodeCurrent(r, now))
    .map(r => ({ code: r.code, expiresAt: r.expiresAt ? new Date(r.expiresAt).toISOString() : null }))
}
