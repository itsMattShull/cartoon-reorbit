// server/utils/tradeOffer.js
// Database-touching half of the trade-offer logic shared by the create path
// (server/api/trade/offers.post.js) and the counter path
// (server/api/trade/offers/[id]/counter.post.js).
//
// The pure decision logic lives in server/utils/tradeOfferRules.js so it can be
// unit-tested without a database; this module composes it with Prisma.
import { createError, getRequestHeader } from 'h3'
import { prisma } from '@/server/prisma'
import { frozenAmong, FROZEN_OWN_MESSAGE } from '@/server/utils/ogGtoonTournamentFreeze'
import { resolveUserCtoonIds } from '@/server/utils/userCtoonId'
import {
  normalizeCtoonIdList,
  assertNoCrossSideOverlap,
  assertValidPointsRequested,
  pendingTradeGuardWhere,
  fmtPoints
} from '@/server/utils/tradeOfferRules'
import {
  lockedRequestedIds,
  UNAVAILABLE_REQUEST_MESSAGE
} from '@/server/utils/lockRules'
import { normalizePackWants, lockAndPickPacks } from '@/server/utils/userPackState'
import { getClientRequestIP } from '@/server/utils/request-ip'
import { encryptIp } from '@/server/utils/ip-encrypt'
import { assertCanTrade } from '@/server/utils/tradeAuctionBan'
import { containsBannedWord } from '@/server/utils/myOrbitChatFilter'

export * from './tradeOfferRules'

export const MAX_TRADE_MESSAGE_LENGTH = 500

/**
 * Trims and validates an optional trade/counter message. Returns `{ ok: true, message }`
 * (message is `null` for an empty/omitted note — it stays optional) or `{ ok: false, reason }`.
 * Same shape convention as server/utils/myOrbitChatFilter.js's parseMyOrbitChatMessage, just
 * without the "empty is an error" rule — a trade needs no message at all.
 */
export function parseTradeMessage (raw) {
  if (raw == null || raw === '') return { ok: true, message: null }
  if (typeof raw !== 'string') return { ok: false, reason: 'not_a_string' }
  const message = raw.trim()
  if (!message) return { ok: true, message: null }
  if (message.length > MAX_TRADE_MESSAGE_LENGTH) return { ok: false, reason: 'too_long' }
  return { ok: true, message }
}

// Admin-managed banned-word list (MyOrbitBannedWord), cached the same way
// server/utils/myOrbitSocket.js caches it for MyOrbit chat — a banned word added just now
// taking up to BANNED_WORDS_TTL_MS to apply here is an acceptable staleness window, and far
// cheaper than a DB round trip on every trade offer.
const BANNED_WORDS_TTL_MS = 30_000
let bannedWordsCache = { words: [], loadedAt: 0 }

export async function getBannedWords () {
  if (Date.now() - bannedWordsCache.loadedAt < BANNED_WORDS_TTL_MS) return bannedWordsCache.words
  const rows = await prisma.myOrbitBannedWord.findMany({ select: { phrase: true } })
  bannedWordsCache = { words: rows.map(r => r.phrase), loadedAt: Date.now() }
  return bannedWordsCache.words
}

export { containsBannedWord }

// Headers can be arbitrarily long; this only needs to be enough to identify a
// browser/OS/device for the admin touch-trade report, not to store the raw
// header verbatim.
const MAX_USER_AGENT_LEN = 512

/**
 * Captures the requesting client's IP (encrypted, see server/utils/ip-encrypt.js)
 * and User-Agent at the moment a trade offer is created, countered, or
 * accepted — used only by the admin "Track Touch Trades" report to
 * corroborate a same-mint trade pattern between two users. Best-effort: never
 * throws, since a trade must not fail because IP encryption is misconfigured.
 */
export function captureRequestMeta (event) {
  try {
    const ip = getClientRequestIP(event)
    const userAgent = getRequestHeader(event, 'user-agent') || null
    return {
      ip: ip ? encryptIp(ip) : null,
      userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LEN) : null
    }
  } catch {
    return { ip: null, userAgent: null }
  }
}

/**
 * Two references on one side that resolve to the same physical cToon.
 *
 * normalizeCtoonIdList dedupes the reference STRINGS, which cannot catch this:
 * a raw UUID and the synthetic `uc|…` token naming the same UserCtoon are two
 * different strings that survive the Set and resolve to one id. Left alone they
 * reach createTradeOfferTx as two rows with the same (tradeOfferId, userCtoonId,
 * role), which violates the unique constraint and rolls the whole transaction
 * back with an opaque P2002 — after every insert and lock has been taken.
 *
 * Rejected rather than silently collapsed: dropping one quietly would change
 * what the user is told they offered.
 */
function assertNoDuplicateResolution (resolved, label) {
  if (new Set(resolved).size !== resolved.length) {
    throw createError({
      statusCode: 400,
      statusMessage: `${label} names the same cToon more than once`
    })
  }
}

/**
 * Resolves both sides' cToon references (raw UUIDs or synthetic `uc|…` tokens)
 * to real UserCtoon ids. Returns { resolvedOffered, resolvedRequested }.
 *
 * One batched query per side rather than one per reference — see
 * resolveUserCtoonIds. The returned arrays stay positionally aligned with their
 * inputs, which is what makes the null check below meaningful.
 */
export async function resolveOfferCtoons ({ ctoonIdsOffered, ctoonIdsRequested }) {
  const offered = normalizeCtoonIdList(ctoonIdsOffered, 'ctoonIdsOffered')
  const requested = normalizeCtoonIdList(ctoonIdsRequested, 'ctoonIdsRequested')

  const [resolvedOffered, resolvedRequested] = await Promise.all([
    resolveUserCtoonIds(offered),
    resolveUserCtoonIds(requested)
  ])

  if (resolvedOffered.some(id => !id) || resolvedRequested.some(id => !id)) {
    throw createError({ statusCode: 400, statusMessage: 'One or more invalid cToon references' })
  }
  assertNoDuplicateResolution(resolvedOffered, 'ctoonIdsOffered')
  assertNoDuplicateResolution(resolvedRequested, 'ctoonIdsRequested')
  assertNoCrossSideOverlap(resolvedOffered, resolvedRequested)
  return { resolvedOffered, resolvedRequested }
}

/**
 * Validates the pack side of an offer body: `[{ packId, quantity }]` per side (see normalizePackWants). Shape only —
 * which copies are actually available is decided inside the creating transaction, under row locks
 * (createTradeOfferTx), because a check made out here can be stale by the time the offer is written.
 */
export function resolveOfferPacks ({ packsOffered, packsRequested }) {
  return {
    packsOffered: normalizePackWants(packsOffered, 'packsOffered'),
    packsRequested: normalizePackWants(packsRequested, 'packsRequested')
  }
}

/**
 * Every ownership / availability / funding check that must pass before an offer
 * may be created. Throws createError on the first failure.
 *
 * `excludeOfferIds` exempts offers that are being closed out in the same
 * transaction that creates the new offer — i.e. the offer being countered.
 */
export async function validateTradeOfferInputs ({
  initiatorId,
  recipient,
  resolvedOffered,
  resolvedRequested,
  pointsOffered,
  pointsRequested = 0,
  excludeOfferIds = []
}) {
  assertValidPointsRequested(pointsRequested)
  if (typeof pointsOffered !== 'number' || !Number.isInteger(pointsOffered) || pointsOffered < 0) {
    throw createError({ statusCode: 400, statusMessage: 'pointsOffered must be a non-negative integer' })
  }
  // Only the client blocked self-trades. Server-side they would make the points
  // release and re-lock in the counter transaction operate on one balance, where
  // the release is visible to the availability check that follows it.
  if (recipient.id === initiatorId) {
    throw createError({ statusCode: 400, statusMessage: 'You cannot trade with yourself.' })
  }
  // Admin "Ban Trades/Auctions": two banned users can't open or counter offers with each other.
  await assertCanTrade(prisma, initiatorId, recipient.id)

  const allIds = [...resolvedOffered, ...resolvedRequested]

  // Ownership for both sides in one query, partitioned by owner afterwards.
  // lockedByUserId rides along in a select this query already runs, and the
  // scan already visits the heap for every row (userId/burnedAt are not in the
  // primary key index), so the extra column costs no I/O and no round trip.
  //
  // isTradeable was never checked here. The invariant "isTradeable = false means
  // untradeable" was enforced only by read-path filtering — /api/collection/:username
  // hides those copies — but nothing makes a client pick from what the UI showed:
  // resolveUserCtoonIds passes a raw UUID straight through, and the `uc|…` token is
  // documented as unsigned and forgeable. So a copy escrowed for a forced dissolve
  // auction, or locked by a holiday redemption, could be named directly and traded
  // out from under the process that was about to claim it. Filtering here rather
  // than checking after means a non-tradeable copy simply falls out of `owned` and
  // hits the existing "not owned by you or no longer available" rejection, which
  // already says exactly that.
  const owned = allIds.length
    ? await prisma.userCtoon.findMany({
        where: { id: { in: allIds }, burnedAt: null, isTradeable: true },
        select: { id: true, userId: true, lockedByUserId: true }
      })
    : []
  const ownerById = new Map(owned.map(r => [r.id, r.userId]))

  if (resolvedOffered.some(id => ownerById.get(id) !== initiatorId)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'One or more offered cToons are not owned by you or no longer available'
    })
  }
  if (resolvedRequested.some(id => ownerById.get(id) !== recipient.id)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'One or more requested cToons are not owned by the recipient or no longer available'
    })
  }

  // A card locked into an OG gToons tournament deck cannot change hands until its owner is out of the tournament.
  // After the ownership checks (so it never says anything about a copy that is not part of this trade). The
  // requested side gets the generic wording so it cannot be used to read another player's tournament deck.
  if (resolvedOffered.length && (await frozenAmong(prisma, initiatorId, resolvedOffered)).length) {
    throw createError({ statusCode: 400, statusMessage: FROZEN_OWN_MESSAGE })
  }
  if (resolvedRequested.length && (await frozenAmong(prisma, recipient.id, resolvedRequested)).length) {
    throw createError({ statusCode: 400, statusMessage: UNAVAILABLE_REQUEST_MESSAGE })
  }

  // Locks, after the ownership checks above and before the round trips below.
  //
  // After ownership on purpose: checking first would answer "is this copy
  // locked?" for a cToon belonging to somebody who is not even party to the
  // trade, which is exactly the oracle the generic messages here exist to avoid.
  // Before the Promise.all so a rejection skips two queries.
  //
  // Only the REQUESTED side is checked. A lock stops other people asking for
  // the copy; it never stops the owner offering it themselves, which is why
  // resolvedOffered is not consulted.
  if (resolvedRequested.length) {
    const exemptIds = excludeOfferIds.length
      ? (await prisma.tradeOfferCtoon.findMany({
          where: { tradeOfferId: { in: [...excludeOfferIds] }, userCtoonId: { in: resolvedRequested } },
          select: { userCtoonId: true }
        })).map(r => r.userCtoonId)
      : []

    if (lockedRequestedIds(owned, resolvedRequested, exemptIds).length) {
      // Same generic wording as the guards below, and it must never say the word
      // "lock": the read paths collapse locked/pending/auctioned into one
      // `unavailable` flag precisely so the three cannot be told apart, and a
      // specific message here would undo that in one line.
      throw createError({ statusCode: 400, statusMessage: UNAVAILABLE_REQUEST_MESSAGE })
    }
  }

  if (allIds.length) {
    const [inPendingTrade, inAuction] = await Promise.all([
      prisma.tradeOfferCtoon.findFirst({
        where: pendingTradeGuardWhere(allIds, excludeOfferIds),
        select: { userCtoonId: true }
      }),
      prisma.auction.findFirst({
        where: { userCtoonId: { in: allIds }, status: 'ACTIVE' },
        select: { userCtoonId: true }
      })
    ])
    // Deliberately generic. Naming the cToon and whose it was made this an
    // oracle for another user's holdings and pending-trade state.
    if (inPendingTrade) {
      throw createError({
        statusCode: 400,
        statusMessage: 'One or more cToons in this trade are already part of a pending trade.'
      })
    }
    if (inAuction) {
      throw createError({
        statusCode: 400,
        statusMessage: 'One or more cToons in this trade are currently in an active auction.'
      })
    }
  }

  // Not locked (unlike offered points) — the recipient is not a party to this
  // request yet — but a request they plainly could not pay is refused up front
  // rather than left to fail on accept. Accept re-checks.
  if (pointsRequested > 0) {
    const [pts, locks] = await Promise.all([
      prisma.userPoints.findUnique({ where: { userId: recipient.id }, select: { points: true } }),
      prisma.lockedPoints.findMany({
        where: { userId: recipient.id, status: 'ACTIVE' },
        select: { amount: true }
      })
    ])
    const lockedSum = locks.reduce((acc, r) => acc + (r.amount || 0), 0)
    if (pointsRequested > (pts?.points ?? 0) - lockedSum) {
      throw createError({
        statusCode: 400,
        statusMessage: 'The other player does not have enough available points to be asked for that many.'
      })
    }
  }

  if (pointsOffered > 0) {
    const [pts, locks] = await Promise.all([
      prisma.userPoints.findUnique({ where: { userId: initiatorId }, select: { points: true } }),
      prisma.lockedPoints.findMany({
        where: { userId: initiatorId, status: 'ACTIVE' },
        select: { amount: true }
      })
    ])
    const totalPoints = pts?.points ?? 0
    const lockedSum = locks.reduce((acc, r) => acc + (r.amount || 0), 0)
    if (pointsOffered > totalPoints - lockedSum) {
      throw createError({
        statusCode: 400,
        statusMessage: `Insufficient points: you have ${fmtPoints(totalPoints)} points, with ${fmtPoints(lockedSum)} locked; tried to offer ${fmtPoints(pointsOffered)}.`
      })
    }
  }
}

/**
 * Creates the offer and locks the offered points inside a caller-supplied
 * transaction, re-verifying available points to close the window between the
 * pre-flight check and the commit.
 */
export async function createTradeOfferTx (tx, {
  initiatorId,
  recipientId,
  pointsOffered,
  pointsRequested = 0,
  resolvedOffered,
  resolvedRequested,
  // Packs, as [{ packId, quantity }] per side. The server picks and LOCKS specific sealed copies below.
  packsOffered = [],
  packsRequested = [],
  counteredOfferId = null,
  // Already validated/cleaned by the caller via parseTradeMessage + containsBannedWord —
  // this just persists whatever it's given. `null` means no message.
  message = null,
  // Request metadata for the offer's creator, captured by the caller (see
  // offers.post.js / counter.post.js) and stored encrypted for the admin
  // "Track Touch Trades" report — see TradeOffer.initiatorIp in schema.prisma.
  initiatorIp = null,
  initiatorUserAgent = null
}) {
  // Re-checked inside the transaction so a ban created after the pre-flight checks still stops the offer.
  await assertCanTrade(tx, initiatorId, recipientId)

  // Packs first (lock order: TradeOffer/Auction row -> UserPack rows -> UserPoints -> LockedPoints). Picks the oldest
  // available copies of each wanted type, locks them all in one sorted statement and re-checks under the lock, so the
  // offer can never hold a pack that is simultaneously in an auction, in another trade, or being opened.
  let pickedPacks = { OFFERED: [], REQUESTED: [] }
  if (packsOffered.length || packsRequested.length) {
    pickedPacks = await lockAndPickPacks(tx, {
      sides: [
        { key: 'OFFERED', ownerId: initiatorId, wants: packsOffered, generic: false },
        // The other party's packs: one probe-proof message for every way they can be unavailable.
        { key: 'REQUESTED', ownerId: recipientId, wants: packsRequested, generic: true }
      ]
    })
  }

  if (pointsOffered > 0) {
    const ptsNow = await tx.userPoints.findUnique({
      where: { userId: initiatorId },
      select: { points: true }
    })
    const locksNow = await tx.lockedPoints.findMany({
      where: { userId: initiatorId, status: 'ACTIVE' },
      select: { amount: true }
    })
    const lockedNow = locksNow.reduce((acc, r) => acc + (r.amount || 0), 0)
    if (pointsOffered > (ptsNow?.points ?? 0) - lockedNow) {
      throw createError({
        statusCode: 400,
        statusMessage: `Insufficient points: you have ${fmtPoints(ptsNow?.points ?? 0)} points, with ${fmtPoints(lockedNow)} locked; tried to offer ${fmtPoints(pointsOffered)}.`
      })
    }
  }

  // No `include` here on purpose: hydrating the nested cToons forces an extra
  // SELECT inside the transaction, lengthening the lock window, and no caller
  // uses the result.
  const created = await tx.tradeOffer.create({
    data: {
      initiatorId,
      recipientId,
      pointsOffered,
      pointsRequested,
      counteredOfferId,
      message,
      initiatorIp,
      initiatorUserAgent,
      // createMany, not create: a nested `create` array emits one INSERT per
      // element, so a full-size offer would be 500 statements inside this
      // transaction instead of one.
      ctoons: {
        createMany: {
          data: [
            ...resolvedOffered.map(id => ({ userCtoonId: id, role: 'OFFERED' })),
            ...resolvedRequested.map(id => ({ userCtoonId: id, role: 'REQUESTED' }))
          ]
        }
      }
    },
    select: { id: true, status: true, createdAt: true, counteredOfferId: true, message: true }
  })

  const packRows = [
    ...pickedPacks.OFFERED.map(id => ({ tradeOfferId: created.id, userPackId: id, role: 'OFFERED' })),
    ...pickedPacks.REQUESTED.map(id => ({ tradeOfferId: created.id, userPackId: id, role: 'REQUESTED' }))
  ]
  if (packRows.length) await tx.tradeOfferPack.createMany({ data: packRows })

  if (pointsOffered > 0) {
    await tx.lockedPoints.create({
      data: {
        userId: initiatorId,
        amount: pointsOffered,
        reason: 'TRADE_OFFER',
        status: 'ACTIVE',
        contextType: 'TRADE',
        contextId: created.id
      }
    })
  }
  return { ...created, packsOffered: pickedPacks.OFFERED.length, packsRequested: pickedPacks.REQUESTED.length }
}

/**
 * How many counters deep a negotiation already is, by walking the lineage.
 * Bounded by MAX_COUNTER_CHAIN_DEPTH so a cycle (which the unique constraint
 * should make impossible) can never spin here.
 */
export async function counterChainDepth (offerId, max) {
  let depth = 0
  let cursor = offerId
  while (cursor && depth < max) {
    const row = await prisma.tradeOffer.findUnique({
      where: { id: cursor },
      select: { counteredOfferId: true }
    })
    if (!row?.counteredOfferId) break
    cursor = row.counteredOfferId
    depth++
  }
  return depth
}

/**
 * Force-withdraws any PENDING trade offer that references this exact physical UserCtoon copy —
 * for use whenever a copy's ownership is reassigned OUTSIDE the normal accept-trade flow (e.g. an
 * admin seizing it from a cheater's account into the official account). Without this, the stale
 * TradeOfferCtoon row still ties this userCtoonId to a PENDING offer — server/api/collection/
 * [username].get.js's pendingTradeSet (and server/utils/userPackState.js's pack equivalent, which
 * this also clears for free once the offer's status flips) checks that alone, independent of
 * current ownership — permanently locking the copy from trading/auctioning for whoever ends up
 * owning it next. That next owner is neither the stale offer's initiator nor its recipient, so
 * they can never see it in their own Incoming/Outgoing lists to cancel it themselves either.
 *
 * The whole-account dissolve/transfer workers (server/workers/dissolve.worker.js,
 * transfer.worker.js) already do the equivalent cleanup, scoped to every offer the departing user
 * is party to, before moving their cToons. This is the narrower, single-copy version for a
 * targeted seizure, where the offer's other party may be someone unrelated to the seizure.
 *
 * Must run inside the SAME transaction as the ownership reassignment (pass `tx`), the same reason
 * server/api/locks/[userCtoonId].post.js's own comment gives for its own auction check — a
 * check-then-write split would let a legitimate accept/counter land in the gap.
 *
 * @returns the number of trade offers withdrawn (almost always 0 or 1 in practice).
 */
export async function withdrawPendingTradeOffersForUserCtoon (tx, userCtoonId) {
  const links = await tx.tradeOfferCtoon.findMany({
    where: { userCtoonId, tradeOffer: { status: 'PENDING' } },
    select: { tradeOfferId: true }
  })
  return withdrawTradeOffers(tx, [...new Set(links.map(l => l.tradeOfferId))])
}

/**
 * Withdraws only the pending offers on this cToon that can no longer be accepted: ones where the side
 * giving it up isn't `ownerId`, its current owner. Accepting a trade leaves the cToon's other offers
 * PENDING, so without this they would count against the new owner, who isn't a party to them and
 * can't cancel them. Offers the current owner is part of on the giving side are left alone.
 *
 * Pass a transaction client as `tx`.
 */
export async function withdrawStaleTradeOffersForUserCtoon (tx, userCtoonId, ownerId) {
  const offers = await tx.tradeOffer.findMany({
    where: {
      status: 'PENDING',
      OR: [
        { initiatorId: { not: ownerId }, ctoons: { some: { userCtoonId, role: 'OFFERED' } } },
        { recipientId: { not: ownerId }, ctoons: { some: { userCtoonId, role: 'REQUESTED' } } }
      ]
    },
    select: { id: true }
  })
  return withdrawTradeOffers(tx, offers.map(o => o.id))
}

async function withdrawTradeOffers (tx, offerIds) {
  if (!offerIds.length) return 0

  const { count } = await tx.tradeOffer.updateMany({
    where: { id: { in: offerIds }, status: 'PENDING' },
    data: { status: 'WITHDRAWN', updatedAt: new Date() }
  })
  await tx.lockedPoints.updateMany({
    where: { contextType: 'TRADE', contextId: { in: offerIds }, status: 'ACTIVE' },
    data: { status: 'RELEASED' }
  })
  return count
}

/**
 * Discord DM telling the recipient about a new offer or a counter.
 *
 * Callers must not await this. The offer is already committed by the time it
 * runs, nothing downstream depends on it, and Discord rate-limits DM-channel
 * creation hard enough to stall the response for seconds — which is exactly what
 * a back-and-forth negotiation would trigger.
 */
export async function sendTradeOfferDM ({
  recipientDiscordId,
  fromUsername,
  pointsOffered,
  pointsRequested = 0,
  offeredCount,
  requestedCount,
  offeredPackCount = 0,
  requestedPackCount = 0,
  isCounter = false
}) {
  if (!recipientDiscordId || !process.env.BOT_TOKEN) return
  const BOT_TOKEN = process.env.BOT_TOKEN
  const baseUrl = process.env.NODE_ENV === 'production'
    ? 'https://www.cartoonreorbit.com/trade'
    : 'http://localhost:3000/trade'

  const dmChannel = await $fetch('https://discord.com/api/v10/users/@me/channels', {
    method: 'POST',
    headers: { Authorization: `${BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: { recipient_id: recipientDiscordId }
  })

  const messageContent = [
    isCounter
      ? `🔄 **${fromUsername}** has countered your trade offer!`
      : `👋 **${fromUsername}** has sent you a trade offer!`,
    `• Points offered: **${pointsOffered}**`,
    ...(pointsRequested > 0 ? [`• Points requested: **${pointsRequested}**`] : []),
    `• cToons offered: **${offeredCount}**`,
    `• cToons requested: **${requestedCount}**`,
    ...(offeredPackCount > 0 ? [`• Packs offered: **${offeredPackCount}**`] : []),
    ...(requestedPackCount > 0 ? [`• Packs requested: **${requestedPackCount}**`] : []),
    ``,
    `🔗 View it here: ${baseUrl}`
  ].join('\n')

  await $fetch(`https://discord.com/api/v10/channels/${dmChannel.id}/messages`, {
    method: 'POST',
    headers: { Authorization: `${BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: { content: messageContent }
  })
}
