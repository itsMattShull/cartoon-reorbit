// server/utils/sameDevice.js
//
// "Are these two accounts playing from the same device or connection?" — for the head-to-head
// games, which can pay both players of a finished match (the match payouts in gamePoints.js).
//
// A finished player-vs-player match can pay its winner and its loser, so two accounts run by one
// person could pay each other just by playing themselves. Ed, Edd n Eddy RPS
// and Pokemon already refuse to pay such a match (duelRuntime.js, suppressReason 'same_device').
// This is the same test for the games that do not run on duelRuntime: TKO, gToons Clash and
// OG gToons.
//
// It compares each account's most recent DeviceFingerprintLog row (written at sign-in by
// server/api/auth/device-fingerprint.post.js): the same visitorId, or the same (encrypted) IP,
// counts as the same device. Reading the log, not the live socket, is what lets the TKO webhook
// use it too — TKO is played off-site and reports only user ids.
//
// Best-effort, like duelRuntime's own signal collection: an account with no fingerprint row, or a
// failed lookup, is NOT treated as a match, so a fingerprinting outage never costs honest players
// their points.

async function latestFingerprint(db, userId) {
  return db.deviceFingerprintLog.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { visitorId: true, ip: true }
  })
}

/** True iff both accounts' latest device fingerprints share a visitorId or an IP. Never throws. */
export async function playersShareDevice(db, userIdA, userIdB) {
  if (!userIdA || !userIdB || userIdA === userIdB) return false
  try {
    const [a, b] = await Promise.all([latestFingerprint(db, userIdA), latestFingerprint(db, userIdB)])
    if (!a || !b) return false
    if (a.visitorId && a.visitorId === b.visitorId) return true
    if (a.ip && a.ip === b.ip) return true
    return false
  } catch (err) {
    console.error('[sameDevice] lookup failed:', err?.message || err)
    return false
  }
}
