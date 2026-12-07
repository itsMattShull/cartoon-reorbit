// server/utils/systemAccounts.js
//
// The app has a couple of non-player accounts that hold cToons and place bids:
// the official account used for insta-bid listings (server/api/auctions.post.js)
// and whatever OFFICIAL_USERNAME points at for dissolve payouts
// (server/socket-server.js). Anything they "win" is a system transfer, not a
// market sale, so valuation code needs to be able to exclude them.

import { prisma } from '../prisma.js'
import { EXCLUDED_SYSTEM_USER_ID } from './economyValuation.js'

const OFFICIAL_AUCTION_USERNAME = 'CartoonReOrbitOfficial'

// The Official account's username — same env-override convention every other call site in this
// codebase already duplicated inline (give-to-official.post.js, dissolve, auction settlement,
// etc.); centralized here so Henry Orbit's Recyclon (server/utils/recyclonRecycle.js) can resolve
// the SAME account those already point at, rather than hardcoding its own copy of this fallback.
export function getOfficialUsername() {
  return process.env.OFFICIAL_USERNAME || OFFICIAL_AUCTION_USERNAME
}

// These ids never change for the life of the process, so resolve them once.
let cached = null
let inFlight = null

export async function getSystemUserIds() {
  if (cached) return cached
  if (inFlight) return inFlight

  inFlight = (async () => {
    const usernames = [OFFICIAL_AUCTION_USERNAME]
    if (process.env.OFFICIAL_USERNAME) usernames.push(process.env.OFFICIAL_USERNAME)

    let rows = []
    try {
      rows = await prisma.user.findMany({
        where: { username: { in: [...new Set(usernames)] } },
        select: { id: true }
      })
    } catch {
      // A lookup failure must not take down the endpoints that call this —
      // worst case we filter nothing out this time around.
      inFlight = null
      return [EXCLUDED_SYSTEM_USER_ID]
    }

    cached = [...new Set([EXCLUDED_SYSTEM_USER_ID, ...rows.map(r => r.id)])].filter(Boolean)
    inFlight = null
    return cached
  })()

  return inFlight
}

/**
 * Grants `backgroundId` to the Official account (idempotent) — the only way an
 * OFFICIAL_ONLY Background row is ever owned, since it's never PUBLIC and never
 * issued through a ClaimCode. Called whenever an admin upload/edit sets a row to
 * OFFICIAL_ONLY (server/api/admin/backgrounds.post.js / [id].patch.js).
 */
export async function grantBackgroundToOfficialAccount(db, backgroundId) {
  const official = await db.user.findUnique({
    where: { username: getOfficialUsername() },
    select: { id: true }
  })
  if (!official) return
  await db.userBackground.upsert({
    where: { userId_backgroundId: { userId: official.id, backgroundId } },
    update: {},
    create: { userId: official.id, backgroundId, source: 'official-only-background' }
  })
}

/**
 * Grants `avatarId` to the Official account (idempotent) — the only way an
 * OFFICIAL_ONLY Avatar row is ever owned, since it's never NORMAL/CODE_ONLY and never issued
 * through a ClaimCode. Called by the official-avatar upload endpoint
 * (server/api/admin/reorbit-recyclon-official-avatar-upload.post.js). Mirrors
 * grantBackgroundToOfficialAccount above exactly.
 */
export async function grantAvatarToOfficialAccount(db, avatarId) {
  const official = await db.user.findUnique({
    where: { username: getOfficialUsername() },
    select: { id: true }
  })
  if (!official) return
  await db.userAvatar.upsert({
    where: { userId_avatarId: { userId: official.id, avatarId } },
    update: {},
    create: { userId: official.id, avatarId, source: 'official-only-avatar' }
  })
}
