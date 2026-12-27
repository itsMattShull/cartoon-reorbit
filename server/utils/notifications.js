// In-app notification writer.
//
// ── Import rules (please read before editing) ────────────────────────────────
// This module is imported from BOTH runtimes:
//   • Nuxt API handlers, as '@/server/utils/notifications'
//   • server/socket-server.js, as './utils/notifications.js' — a plain
//     `node server/socket-server.js` process (see package.json "socket")
//
// The `@/` alias and `#imports` are Nuxt/Vite-only. A plain Node process cannot
// resolve them: `import('@/server/prisma')` fails with ERR_MODULE_NOT_FOUND.
// That is why this file takes the Prisma client as a parameter instead of
// importing it, and imports nothing else at all. Do not "tidy" these signatures
// into an `import { prisma } from '@/server/prisma'` — it would break auction
// close, in a process with no test coverage, at whatever hour the auction ends.
//
// The same rule rules out importing server/utils/autoBid.js (imports `#imports`)
// and server/utils/systemAccounts.js (imports `@/server/prisma`) from here.
//
// ── Content rules ────────────────────────────────────────────────────────────
// Every title and body is built here from a fixed set of fields per type.
// Callers pass values, never prose. This is what keeps a private auto-bid
// maximum — the one genuinely non-public number in the auction system, see
// server/api/auction/[id]/autobid.get.js — out of text shown to someone else.
// Only amounts that were written as real Bid rows (and are therefore already
// public via /api/auction/[id]) may appear in an auction notification.
//
// There is no `link` field. Routes are derived on the client from `type`; see
// the note on the Notification model in prisma/schema.prisma.

// node:crypto, not the `uuid` package and not Postgres' gen_random_uuid(): a core
// module is the only import that is guaranteed to resolve identically in both
// runtimes described above, and it does not assume a Postgres version or an
// installed extension.
import { randomUUID } from 'node:crypto'

export const NOTIFICATION_TYPES = Object.freeze({
  AUCTION_OUTBID: 'AUCTION_OUTBID',
  AUCTION_NEW_BID: 'AUCTION_NEW_BID',
  AUCTION_WON: 'AUCTION_WON',
  TRADE_OFFER_RECEIVED: 'TRADE_OFFER_RECEIVED',
  TRADE_OFFER_ACCEPTED: 'TRADE_OFFER_ACCEPTED',
  CMOON_RAID_BOSS_STARTED: 'CMOON_RAID_BOSS_STARTED',
  CMOON_RAID_PREVIEW_STARTED: 'CMOON_RAID_PREVIEW_STARTED',
  PVP_PACK_WON: 'PVP_PACK_WON',
  CMOON_RAID_KICKED_AFK: 'CMOON_RAID_KICKED_AFK',
  WISHLIST_AUCTION_LISTED: 'WISHLIST_AUCTION_LISTED',
  FOLLOWED_USER_ONLINE: 'FOLLOWED_USER_ONLINE'
})

// Mirrors the guard in server/utils/discord.js — the official account is a
// system actor that holds auction-only stock and dissolved users' listings. It
// has no player behind it to read a notification.
const OFFICIAL_USERNAME = process.env.OFFICIAL_USERNAME || 'CartoonReOrbitOfficial'

const fmt = (n) => Number(n || 0).toLocaleString('en-US')

/**
 * Upsert one notification, collapsing onto the recipient's existing unread row
 * for the same (type, contextId) if there is one.
 *
 * Raw SQL because the collapse key is a partial unique index — Prisma's `upsert`
 * can only infer conflicts from constraints it knows about, and partial indexes
 * are not expressible in its schema language. `ON CONFLICT (cols) WHERE pred`
 * lets Postgres infer the partial index directly.
 *
 * Never throws. Every caller is on a path where the real work (the bid, the
 * trade, the payout) has already committed; failing to write a notification must
 * not turn a successful action into an error response.
 */
export async function createNotification (db, {
  userId,
  type,
  title,
  body = null,
  contextType = null,
  contextId = null
}) {
  if (!db || !userId || !type || !title) return false
  if (!NOTIFICATION_TYPES[type]) return false

  try {
    await db.$executeRaw`
      INSERT INTO "Notification" (
        "id", "userId", "type", "title", "body", "contextType", "contextId",
        "count", "createdAt", "updatedAt"
      )
      VALUES (
        ${randomUUID()},
        ${userId},
        ${type}::"NotificationType",
        ${title},
        ${body},
        ${contextType}::"LockedContextType",
        ${contextId},
        1, NOW(), NOW()
      )
      ON CONFLICT ("userId", "type", "contextId") WHERE "readAt" IS NULL
      DO UPDATE SET
        "count"     = "Notification"."count" + 1,
        "title"     = EXCLUDED."title",
        "body"      = EXCLUDED."body",
        "createdAt" = NOW(),
        "updatedAt" = NOW()
    `
    return true
  } catch (err) {
    console.error('[notifications] write failed:', err?.message || err)
    return false
  }
}

/**
 * Should this user get in-app notifications at all?
 *
 * Deliberately does NOT consult `allowAuctionNotifications`. That flag's only
 * consumer is the Discord DM path (server/utils/discord.js), and the settings
 * copy describes it as such — turning it off means "stop DMing me", not "blind
 * me inside the site I am looking at". Reusing it here would silently break the
 * hub for everyone who already opted out, with nothing to explain why.
 *
 * The official account is skipped: it is a system actor, not a player.
 */
async function isNotifiable (db, userId) {
  if (!userId) return false
  try {
    const u = await db.user.findUnique({
      where: { id: userId },
      select: { username: true, banned: true }
    })
    if (!u) return false
    if (u.banned) return false
    if (u.username === OFFICIAL_USERNAME) return false
    return true
  } catch {
    return false
  }
}

// Same gate as isNotifiable, plus the raid-specific opt-out (User.muteRaidNotifications) — kept
// as its own helper rather than folded into isNotifiable itself, since every OTHER notification
// type (auction/trade) must stay unaffected by this one channel's mute toggle.
async function isRaidNotifiable (db, userId) {
  if (!(await isNotifiable(db, userId))) return false
  try {
    const u = await db.user.findUnique({ where: { id: userId }, select: { muteRaidNotifications: true } })
    return !u?.muteRaidNotifications
  } catch {
    return false
  }
}

/** You were outbid on an auction you had the lead on. */
export async function notifyOutbid (db, { userId, auctionId, ctoonName, amount }) {
  if (!(await isNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.AUCTION_OUTBID,
    title: `You were outbid on ${ctoonName || 'an auction'}`,
    // `amount` is the winning Bid row's amount, already public in the auction's
    // bid history. Never the outbidder's auto-bid maximum.
    body: amount ? `The bid to beat is now ${fmt(amount)} pts.` : null,
    contextType: 'AUCTION',
    contextId: auctionId
  })
}

/** Someone bid on an auction you listed. Collapses across a proxy-bid cascade. */
export async function notifyAuctionBid (db, { userId, auctionId, ctoonName, amount }) {
  if (!(await isNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.AUCTION_NEW_BID,
    title: `New bid on your ${ctoonName || 'auction'}`,
    body: amount ? `The bid is now ${fmt(amount)} pts.` : null,
    contextType: 'AUCTION',
    contextId: auctionId
  })
}

/** You won an auction. Written in the same transaction as the payout. */
export async function notifyAuctionWon (db, { userId, auctionId, ctoonName, amount }) {
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.AUCTION_WON,
    title: `You won ${ctoonName || 'an auction'}!`,
    body: amount ? `Winning bid: ${fmt(amount)} pts.` : null,
    contextType: 'AUCTION',
    contextId: auctionId
  })
}

/**
 * A trade offer landed in your incoming list.
 *
 * `contextId` is the SENDER's id, not the offer's. There is no per-offer page to
 * deep-link to — every trade notification opens /trade — so using the
 * sender collapses a flood of offers from one account into a single row instead
 * of one row per offer. Nothing rate-limits offer creation and a 1-point offer
 * is free to send, so without this the hub is an unbounded, attacker-writable
 * store in a victim's account.
 */
export async function notifyTradeOfferReceived (db, { userId, fromUserId, fromUsername, isCounter = false }) {
  if (!(await isNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.TRADE_OFFER_RECEIVED,
    title: isCounter
      ? `${fromUsername || 'Someone'} countered your trade offer`
      : `New trade offer from ${fromUsername || 'someone'}`,
    body: 'Open Trades to review it.',
    contextType: 'TRADE',
    contextId: fromUserId
  })
}

/** A trade offer you sent was accepted. */
export async function notifyTradeOfferAccepted (db, { userId, offerId, byUsername }) {
  if (!(await isNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.TRADE_OFFER_ACCEPTED,
    title: `${byUsername || 'Someone'} accepted your trade offer`,
    body: 'The cToons and points have been transferred.',
    contextType: 'TRADE',
    contextId: offerId
  })
}

/**
 * Single-recipient raid alert, kept for compatibility. Live raid starts now use
 * notifyCMoonRaidLobbyOpened below (cross-cMoon, batched, one collapsing alert). Either way,
 * notificationRoute() (components/Onboarding.vue) sends this type to the Raid Boss Lobby, not a
 * specific raid. No `contextType`: that enum is AUCTION/TRADE-specific (see LockedContextType).
 */
export async function notifyCMoonRaidBossStarted (db, { userId, raidId, enemyName, cMoonName }) {
  if (!(await isRaidNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.CMOON_RAID_BOSS_STARTED,
    title: `Raid boss started: ${enemyName || 'a cMoon enemy'}`,
    body: `Join up to 3 other ${cMoonName || 'cMoon'} members before the 60-second window closes.`,
    contextId: raidId
  })
}

// Fixed collapse key for raid-lobby broadcasts. Every raid start writes to the SAME
// (userId, CMOON_RAID_BOSS_STARTED, contextId) slot, so while a recipient hasn't read it, new raids
// bump one notification's count (×N) and refresh its title instead of stacking a separate alert
// per raid — raid bosses can start many times a day, and every cMoon member now hears about each
// one. The click target is the Raid Boss Lobby (notificationRoute in components/Onboarding.vue),
// never a specific raid, so the key doesn't need to identify one.
export const RAID_LOBBY_CONTEXT_ID = 'raid-lobby'
// Rows per INSERT for notifyCMoonRaidLobbyOpened — keeps any one statement's parameter arrays
// bounded however many cMoon members there are.
const LOBBY_BATCH_SIZE = 1000

/**
 * A raid boss lobby just opened and any cMoon member may join it (cross-cMoon raids, see
 * server/utils/cmoonRaidSocket.js). One set-based upsert per batch instead of one
 * lookup + insert per recipient, so notifying every cMoon member doesn't flood the connection
 * pool. Banned users, the official account, and anyone with muteRaidNotifications are all
 * filtered in SQL, same rules as isRaidNotifiable above (this just can't reuse that per-row
 * helper directly, being a single set-based statement).
 * Returns the userIds actually written (for the live push), or [] on failure — never throws.
 */
export async function notifyCMoonRaidLobbyOpened (db, { userIds, enemyName, initiatorUsername, cMoonName }) {
  const unique = [...new Set((Array.isArray(userIds) ? userIds : []).filter(id => typeof id === 'string' && id))]
  if (!db || !unique.length) return []
  const title = `Raid boss: ${enemyName || 'a cMoon enemy'} — join the lobby!`
  const who = initiatorUsername ? `${initiatorUsername}${cMoonName ? ` (${cMoonName})` : ''}` : 'Someone'
  const body = `${who} started a raid. Any cMoon can join — open the Raid Boss Lobby before the 60-second window closes.`
  const written = []
  for (let i = 0; i < unique.length; i += LOBBY_BATCH_SIZE) {
    const batch = unique.slice(i, i + LOBBY_BATCH_SIZE)
    const ids = batch.map(() => randomUUID())
    try {
      // Every parameter is cast explicitly: with Prisma 7's pg adapter raw parameters reach
      // Postgres untyped (see the ::timestamp(3) comment in server/utils/cmoon.js).
      const rows = await db.$queryRaw`
        INSERT INTO "Notification" (
          "id", "userId", "type", "title", "body", "contextType", "contextId",
          "count", "createdAt", "updatedAt"
        )
        SELECT t."id", t."userId", ${NOTIFICATION_TYPES.CMOON_RAID_BOSS_STARTED}::"NotificationType",
               ${title}::text, ${body}::text, NULL, ${RAID_LOBBY_CONTEXT_ID}::text, 1, NOW(), NOW()
        FROM unnest(${ids}::text[], ${batch}::text[]) AS t("id", "userId")
        JOIN "User" u ON u."id" = t."userId"
        WHERE COALESCE(u."banned", false) = false AND u."username" IS DISTINCT FROM ${OFFICIAL_USERNAME}::text
          AND COALESCE(u."muteRaidNotifications", false) = false
        ON CONFLICT ("userId", "type", "contextId") WHERE "readAt" IS NULL
        DO UPDATE SET
          "count"     = "Notification"."count" + 1,
          "title"     = EXCLUDED."title",
          "body"      = EXCLUDED."body",
          "createdAt" = NOW(),
          "updatedAt" = NOW()
        RETURNING "userId"
      `
      for (const r of rows || []) written.push(r.userId)
    } catch (err) {
      console.error('[notifications] raid lobby broadcast failed:', err?.message || err)
    }
  }
  return written
}

/**
 * Another admin started a consequence-free raid boss preview (server/utils/cmoonRaidPreviewSocket.js)
 * and this recipient (every OTHER admin) can join it. `contextId` is the in-memory preview raid id
 * — notificationRoute() (components/Onboarding.vue) opens /cmoon-raid-preview/{contextId}.
 * No `contextType`, same reasoning as notifyCMoonRaidBossStarted above.
 */
export async function notifyCMoonRaidPreviewStarted (db, { userId, raidId, enemyName, startedByUsername }) {
  if (!(await isRaidNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.CMOON_RAID_PREVIEW_STARTED,
    title: `Raid preview started: ${enemyName || 'a cMoon enemy'}`,
    body: `${startedByUsername || 'An admin'} is testing this raid boss — join in, no rewards or real records are involved.`,
    contextId: raidId
  })
}

// Fixed collapse key for PvP pack rewards, so several wins before the player looks bump one notification's count
// (×N) instead of stacking a row per win. NULL would never collapse: the partial unique index treats NULLs as distinct.
export const PVP_PACK_CONTEXT_ID = 'pvp-pack-won'

/**
 * You won a sealed pack for winning an OG gToons match. Call AFTER the award's transaction commits, with the plain client
 * (never the transaction): a failed INSERT inside a Postgres transaction poisons the whole transaction, and this function
 * swallows its own errors by design. No `contextType` — that enum is AUCTION/TRADE-specific (see LockedContextType) — and
 * the click target is derived from `type` on the client (notificationRoute in components/Onboarding.vue): My Collection >
 * Packs.
 */
export async function notifyPvpPackWon (db, { userId, packName }) {
  if (!(await isNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.PVP_PACK_WON,
    title: `You won a ${packName || 'pack'}!`,
    body: 'Open it from My Collection > Packs.',
    contextId: PVP_PACK_CONTEXT_ID
  })
}

/**
 * You were auto-kicked from a cMoon raid for going AFK (auto-moved) 4 consecutive rounds — see
 * the AFK-kick block in closeRound, server/utils/cmoonRaidSocket.js. Deliberately uses
 * isNotifiable, not isRaidNotifiable: muteRaidNotifications is an opt-out from "a raid is
 * starting, come join" spam, not from being told about something that already happened to you
 * personally. No contextId/contextType: the raid is over for this recipient either way, so there
 * is nothing left to click through to (see CMOON_RAID_KICKED_AFK's own schema comment).
 */
// `penaltyText` (e.g. "30 more minutes") is only passed when the AFK-kick rejoin penalty is
// actually enabled and non-zero (see cmoonRaidSocket.js's applyAfkKicks) — null otherwise, so the
// body never claims a penalty that isn't configured. Without this, a kicked player had no way to
// connect "I got kicked" to their rejoin cooldown suddenly being much longer than usual.
export async function notifyCMoonRaidKickedAfk (db, { userId, enemyName, penaltyText = null }) {
  if (!(await isNotifiable(db, userId))) return false
  return createNotification(db, {
    userId,
    type: NOTIFICATION_TYPES.CMOON_RAID_KICKED_AFK,
    title: `You were kicked from the ${enemyName || 'raid'} for inactivity`,
    body: 'Auto-moving for too many rounds in a row kicks you out with no rewards. Stay active to keep your spot next time!'
      + (penaltyText ? ` This also added an extra wait before you can start or join another raid: ${penaltyText}.` : '')
  })
}

// Rows per INSERT batch for notifyWishlistAuctionListed — same reasoning as LOBBY_BATCH_SIZE
// above: keeps any one statement's parameter arrays bounded no matter how many wishlisters a
// single popular cToon has.
const WISHLIST_BATCH_SIZE = 1000

/**
 * A cToon on one or more players' wishlists (WishlistItem) was just listed in a new auction —
 * call AFTER the auction's creating transaction commits (server/api/auctions.post.js), same
 * fire-and-forget stance as every other notifier in this file.
 *
 * Unlike notifyCMoonRaidLobbyOpened, the caller never already has the recipient set in hand, so
 * this looks the wishlisters up itself (WishlistItem is indexed on ctoonId, see
 * prisma/schema.prisma) instead of taking a precomputed userIds list. contextId is the auctionId
 * itself (not a fixed string): each auction gets its own collapsing alert, so relisting the same
 * cToon later doesn't silently fold into an already-read notification for a past listing.
 *
 * Banned users, the official account, and anyone with allowWishlistAuctionNotifications = false
 * are filtered in SQL, same rules as isNotifiable above (this just can't reuse that per-row
 * helper directly, being a single set-based statement). The seller is excluded in the initial
 * lookup: wishlisting your own cToon and then auctioning it isn't something to alert yourself
 * about. Returns the userIds actually written (for a future live push), or [] on failure/no
 * match — never throws.
 */
export async function notifyWishlistAuctionListed (db, { auctionId, ctoonId, ctoonName, sellerUserId }) {
  if (!db || !auctionId || !ctoonId) return []

  let wishlisters
  try {
    wishlisters = await db.wishlistItem.findMany({
      where: {
        ctoonId,
        ...(sellerUserId ? { userId: { not: sellerUserId } } : {})
      },
      select: { userId: true }
    })
  } catch (err) {
    console.error('[notifications] wishlist lookup failed:', err?.message || err)
    return []
  }

  const unique = [...new Set(wishlisters.map(w => w.userId))]
  if (!unique.length) return []

  const title = `${ctoonName || 'A cToon'} on your wishlist was just listed!`
  const body = 'Place a bid on it before the auction ends.'
  const written = []
  for (let i = 0; i < unique.length; i += WISHLIST_BATCH_SIZE) {
    const batch = unique.slice(i, i + WISHLIST_BATCH_SIZE)
    const ids = batch.map(() => randomUUID())
    try {
      // Every parameter is cast explicitly: with Prisma 7's pg adapter raw parameters reach
      // Postgres untyped (see the ::timestamp(3) comment in server/utils/cmoon.js).
      const rows = await db.$queryRaw`
        INSERT INTO "Notification" (
          "id", "userId", "type", "title", "body", "contextType", "contextId",
          "count", "createdAt", "updatedAt"
        )
        SELECT t."id", t."userId", ${NOTIFICATION_TYPES.WISHLIST_AUCTION_LISTED}::"NotificationType",
               ${title}::text, ${body}::text, 'AUCTION'::"LockedContextType", ${auctionId}::text, 1, NOW(), NOW()
        FROM unnest(${ids}::text[], ${batch}::text[]) AS t("id", "userId")
        JOIN "User" u ON u."id" = t."userId"
        WHERE COALESCE(u."banned", false) = false AND u."username" IS DISTINCT FROM ${OFFICIAL_USERNAME}::text
          AND COALESCE(u."allowWishlistAuctionNotifications", true) = true
        ON CONFLICT ("userId", "type", "contextId") WHERE "readAt" IS NULL
        DO UPDATE SET
          "count"     = "Notification"."count" + 1,
          "title"     = EXCLUDED."title",
          "body"      = EXCLUDED."body",
          "createdAt" = NOW(),
          "updatedAt" = NOW()
        RETURNING "userId"
      `
      for (const r of rows || []) written.push(r.userId)
    } catch (err) {
      console.error('[notifications] wishlist auction broadcast failed:', err?.message || err)
    }
  }
  return written
}

// Rows per batch for notifyFollowedUserOnline — same bounding reasoning as LOBBY_BATCH_SIZE/
// WISHLIST_BATCH_SIZE above.
const FOLLOW_BATCH_SIZE = 1000

/**
 * A player came online in MyOrbit (joined any room while not already present anywhere) — alert
 * everyone following them (MyOrbitFollow.followedId = this user). Call from
 * server/utils/myOrbitSocket.js's join handler, the only place that already knows the before/
 * after presence transition (see server/utils/myOrbitPresence.js) — this function just writes
 * the alert, same "take db as a parameter, no io" contract as every other notifier here.
 *
 * contextId is the followed player's own USERNAME, not their id — unlike every other typed
 * notification in this file. Its click target (the followed player's cZone,
 * pages/czone/[username].vue) is addressed by username, and notificationRoute()
 * (components/Onboarding.vue) deliberately never does a DB round trip to resolve one at click
 * time (see that function's own header comment on why routes are built from `type` alone).
 * Reusing contextId for this avoids adding a third column just for one notification type. It
 * still collapses correctly: a given followed player has exactly one current username to key on
 * while this notification is unread, same guarantee every other contextId-keyed type above relies
 * on.
 *
 * No per-type opt-out flag, unlike allowWishlistAuctionNotifications: following someone IS the
 * subscription here, so unfollowing (deleting the MyOrbitFollow row) is the opt-out. Banned users
 * and the official account are still filtered, same as every other notifier. The followed player
 * themselves can never be their own follower — enforced where MyOrbitFollow rows are created
 * (server/api/myorbit/follow/[userId].post.js), not re-checked here. Returns the userIds actually
 * written (for the live push), or [] on failure/no followers — never throws.
 */
export async function notifyFollowedUserOnline (db, { followedUserId, followedUsername }) {
  if (!db || !followedUserId || !followedUsername) return []

  let followers
  try {
    followers = await db.myOrbitFollow.findMany({
      where: { followedId: followedUserId },
      select: { followerId: true }
    })
  } catch (err) {
    console.error('[notifications] myOrbit follow lookup failed:', err?.message || err)
    return []
  }

  const unique = [...new Set(followers.map(f => f.followerId))]
  if (!unique.length) return []

  const title = `${followedUsername} just came online in MyOrbit`
  const body = 'Jump into their room to say hi.'
  const written = []
  for (let i = 0; i < unique.length; i += FOLLOW_BATCH_SIZE) {
    const batch = unique.slice(i, i + FOLLOW_BATCH_SIZE)
    const ids = batch.map(() => randomUUID())
    try {
      // Every parameter is cast explicitly: with Prisma 7's pg adapter raw parameters reach
      // Postgres untyped (see the ::timestamp(3) comment in server/utils/cmoon.js).
      const rows = await db.$queryRaw`
        INSERT INTO "Notification" (
          "id", "userId", "type", "title", "body", "contextType", "contextId",
          "count", "createdAt", "updatedAt"
        )
        SELECT t."id", t."userId", ${NOTIFICATION_TYPES.FOLLOWED_USER_ONLINE}::"NotificationType",
               ${title}::text, ${body}::text, NULL::"LockedContextType", ${followedUsername}::text, 1, NOW(), NOW()
        FROM unnest(${ids}::text[], ${batch}::text[]) AS t("id", "userId")
        JOIN "User" u ON u."id" = t."userId"
        WHERE COALESCE(u."banned", false) = false AND u."username" IS DISTINCT FROM ${OFFICIAL_USERNAME}::text
        ON CONFLICT ("userId", "type", "contextId") WHERE "readAt" IS NULL
        DO UPDATE SET
          "count"     = "Notification"."count" + 1,
          "title"     = EXCLUDED."title",
          "body"      = EXCLUDED."body",
          "createdAt" = NOW(),
          "updatedAt" = NOW()
        RETURNING "userId"
      `
      for (const r of rows || []) written.push(r.userId)
    } catch (err) {
      console.error('[notifications] myOrbit follow broadcast failed:', err?.message || err)
    }
  }
  return written
}
