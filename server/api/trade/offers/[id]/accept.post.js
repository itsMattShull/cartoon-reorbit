import {
  defineEventHandler,
  getRequestHeader,
  createError
} from 'h3'
import { prisma } from '@/server/prisma'
import { frozenAmong, FROZEN_OWN_MESSAGE } from '@/server/utils/ogGtoonTournamentFreeze'
import { notifyTradeOfferAccepted } from '@/server/utils/notifications'
import { captureRequestMeta } from '@/server/utils/tradeOffer'
import { assertCanTrade } from '@/server/utils/tradeAuctionBan'
import { lockAndAssertOfferPacks, logPackOwners } from '@/server/utils/userPackState'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

export default defineEventHandler(async (event) => {
  // 1) Authenticate
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const userId = me?.id
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  // 2) Load the offer + ctoon join rows
  const offerId = event.context.params.id
  const offer = await prisma.tradeOffer.findUnique({
    where: { id: offerId },
    include: {
      ctoons: { include: { userCtoon: true } },
      packs: { select: { role: true, userPackId: true, userPack: { select: { userId: true, opened: true, packId: true } } } }
    }
  })
  if (!offer) throw createError({ statusCode: 404, statusMessage: 'Offer not found' })
  if (offer.recipientId !== userId) {
    throw createError({ statusCode: 403, statusMessage: 'Not your incoming offer' })
  }
  if (offer.status !== 'PENDING') {
    throw createError({ statusCode: 400, statusMessage: 'Offer is not pending' })
  }

  // 2a) Fetch initiator’s Discord info
  const initiator = await prisma.user.findUnique({
    where: { id: offer.initiatorId },
    select: { discordId: true, username: true }
  })

  // 3) Verify initiator still owns all OFFERED cToons
  const offeredIds = offer.ctoons
    .filter(tc => tc.role === 'OFFERED')
    .map(tc => tc.userCtoonId)
  if (offeredIds.length) {
    const stillOwned = await prisma.userCtoon.count({
      where: { id: { in: offeredIds }, userId: offer.initiatorId }
    })
    if (stillOwned !== offeredIds.length) {
      await prisma.tradeOffer.update({
        where: { id: offerId },
        data: { status: 'REJECTED' }
      })
      throw createError({
        statusCode: 400,
        statusMessage:
          'Offer rejected: one or more offered cToons are no longer owned by the initiator.'
      })
    }
  }

  // 4) Verify recipient still owns all REQUESTED cToons
  const requestedIds = offer.ctoons
    .filter(tc => tc.role === 'REQUESTED')
    .map(tc => tc.userCtoonId)
  if (requestedIds.length) {
    const stillOwned = await prisma.userCtoon.count({
      where: { id: { in: requestedIds }, userId: offer.recipientId }
    })
    if (stillOwned !== requestedIds.length) {
      await prisma.tradeOffer.update({
        where: { id: offerId },
        data: { status: 'REJECTED' }
      })
      throw createError({
        statusCode: 400,
        statusMessage:
          'Offer rejected: one or more requested cToons are no longer owned by the recipient.'
      })
    }
  }

  // 4a) Verify every pack in the offer is still where the offer says and still sealed. Nothing in the app can open or
  // auction a pack that sits in a pending offer, so this only trips if an admin/dissolve action moved it — but then the
  // offer can never be honoured, so close it out (and give the initiator their points back) rather than leave it pending.
  const offeredPackIds = offer.packs.filter(p => p.role === 'OFFERED').map(p => p.userPackId)
  const requestedPackIds = offer.packs.filter(p => p.role === 'REQUESTED').map(p => p.userPackId)
  const packGone = offer.packs.some(p =>
    p.userPack.opened || p.userPack.userId !== (p.role === 'OFFERED' ? offer.initiatorId : offer.recipientId))
  if (packGone) {
    await prisma.$transaction(async (tx) => {
      await tx.tradeOffer.updateMany({ where: { id: offerId, status: 'PENDING' }, data: { status: 'REJECTED', updatedAt: new Date() } })
      await tx.lockedPoints.updateMany({
        where: { userId: offer.initiatorId, status: 'ACTIVE', contextType: 'TRADE', contextId: offerId },
        data: { status: 'RELEASED' }
      })
    })
    throw createError({ statusCode: 400, statusMessage: 'Offer rejected: one or more packs in it are no longer available.' })
  }

  // 5) Verify initiator still has the points (basic guard)
  const pts = await prisma.userPoints.findUnique({ where: { userId: offer.initiatorId } })
  if ((pts?.points || 0) < offer.pointsOffered) {
    await prisma.tradeOffer.update({
      where: { id: offerId },
      data: { status: 'REJECTED' }
    })
    throw createError({
      statusCode: 400,
      statusMessage:
        'Offer rejected: initiator no longer has sufficient points.'
    })
  }

  // 5a) Verify recipient can cover any points the (counter) offer asks of them.
  // Available, not total: points locked in an auction bid or another trade are
  // spoken for.
  if (offer.pointsRequested > 0) {
    const [recipientPts, recipientLocks] = await Promise.all([
      prisma.userPoints.findUnique({ where: { userId: offer.recipientId } }),
      prisma.lockedPoints.findMany({
        where: { userId: offer.recipientId, status: 'ACTIVE' },
        select: { amount: true }
      })
    ])
    const lockedSum = recipientLocks.reduce((acc, r) => acc + (r.amount || 0), 0)
    if ((recipientPts?.points || 0) - lockedSum < offer.pointsRequested) {
      // Not rejected: unlike a missing cToon this is a state the accepter can
      // fix (earn or free up points) and then try again.
      throw createError({
        statusCode: 400,
        statusMessage: 'You do not have enough available points to accept this offer.'
      })
    }
  }

  // 6) Transfer cToons, move points, log, accept
  const { ip: acceptedByIp, userAgent: acceptedByUserAgent } = captureRequestMeta(event)
  // Resolved once up front (not conditional on either party actually being the Official account —
  // cheap, and neither offer.initiatorId/recipientId is known to be Official until compared below).
  const official = await prisma.user.findUnique({ where: { username: getOfficialUsername() }, select: { id: true } })
  const officialId = official?.id ?? null
  await prisma.$transaction(async (tx) => {
    // Claim the offer before touching anything else. The status check above
    // runs outside this transaction, so without this a counter or a second
    // accept committing in between would still let the transfers below run —
    // paying the initiator's points out twice and moving cToons that are, by
    // then, committed to a different pending offer.
    //
    // Claiming first also fixes the lock ordering: every terminal transition
    // (accept, reject, counter) now takes the TradeOffer row lock before the
    // LockedPoints one, so an accept racing a counter blocks instead of
    // deadlocking.
    const claimed = await tx.tradeOffer.updateMany({
      where: { id: offerId, status: 'PENDING' },
      data: {
        status: 'ACCEPTED',
        updatedAt: new Date(),
        acceptedByUserId: userId,
        acceptedByIp,
        acceptedByUserAgent
      }
    })
    if (claimed.count !== 1) {
      throw createError({
        statusCode: 409,
        statusMessage: 'This offer is no longer pending.'
      })
    }

    // A card locked into an OG gToons tournament deck cannot change hands (the offer may predate the deck being locked in).
    // Checked inside the transaction, after the claim, so a deck locked in a moment ago still counts and a refusal rolls the claim back.
    {
      const [frozenOut, frozenIn] = await Promise.all([
        frozenAmong(tx, offer.initiatorId, offeredIds),
        frozenAmong(tx, offer.recipientId, requestedIds)
      ])
      if (frozenOut.length || frozenIn.length) {
        throw createError({
          statusCode: 409,
          statusMessage: frozenIn.length ? FROZEN_OWN_MESSAGE : 'One or more cToons in this trade are no longer available.'
        })
      }
    }

    // Admin "Ban Trades/Auctions": creating a ban withdraws pending offers between the pair, but one accepted in the
    // same moment would slip past that, so check again here, after the claim, where a refusal rolls the claim back.
    await assertCanTrade(tx, offer.initiatorId, offer.recipientId)

    // Packs: lock + verify under the lock, BEFORE any points move (lock order: offer row -> UserPack rows -> UserPoints
    // -> LockedPoints). The offer is already ACCEPTED here, so it no longer counts as the pack's "pending trade".
    if (offer.packs.length) {
      await lockAndAssertOfferPacks(tx, {
        offeredIds: offeredPackIds,
        requestedIds: requestedPackIds,
        initiatorId: offer.initiatorId,
        recipientId: offer.recipientId
      })
    }

    if (offer.pointsOffered > 0 || offer.pointsRequested > 0) {
      // Both UserPoints rows are taken in userId order, not initiator-then-
      // recipient. Two accepts between the same pair of users in opposite roles
      // would otherwise grab the same two rows in opposite orders and deadlock —
      // a narrow window at 50 cToons a side, seconds wide at 250.
      const [firstId, secondId] = [offer.initiatorId, offer.recipientId].sort()
      // Points can move both ways on a counter (offered: initiator → recipient,
      // requested: recipient → initiator), so apply the net change per user.
      const net = offer.pointsOffered - offer.pointsRequested // initiator's loss
      const deltaFor = (userId) => ({
        points: userId === offer.initiatorId
          ? { decrement: net }
          : { increment: net }
      })

      const firstRow = await tx.userPoints.update({ where: { userId: firstId }, data: deltaFor(firstId) })
      const secondRow = await tx.userPoints.update({ where: { userId: secondId }, data: deltaFor(secondId) })
      // The checks above ran outside this transaction; this catches a balance
      // spent in between and rolls the whole accept back.
      if (firstRow.points < 0 || secondRow.points < 0) {
        throw createError({
          statusCode: 409,
          statusMessage: 'A player no longer has enough points for this trade.'
        })
      }

      const totalFor = (userId) => (userId === firstId ? firstRow : secondRow).points

      const logs = []
      if (offer.pointsOffered > 0) {
        logs.push(
          { userId: offer.initiatorId, points: offer.pointsOffered, total: totalFor(offer.initiatorId), method: 'Requested Trade', direction: 'decrease' },
          { userId: offer.recipientId, points: offer.pointsOffered, total: totalFor(offer.recipientId), method: 'Accepted Trade', direction: 'increase' }
        )
      }
      if (offer.pointsRequested > 0) {
        logs.push(
          { userId: offer.recipientId, points: offer.pointsRequested, total: totalFor(offer.recipientId), method: 'Accepted Trade', direction: 'decrease' },
          { userId: offer.initiatorId, points: offer.pointsRequested, total: totalFor(offer.initiatorId), method: 'Requested Trade', direction: 'increase' }
        )
      }
      await tx.pointsLog.createMany({ data: logs })

      if (offer.pointsOffered > 0) {
        // Mark the corresponding trade lock as consumed
        await tx.lockedPoints.updateMany({
          where: {
            userId: offer.initiatorId,
            status: 'ACTIVE',
            contextType: 'TRADE',
            contextId: offerId
          },
          data: { status: 'CONSUMED' }
        })
      }
    }

    // Transfer both sides as two set-based updates rather than one update per
    // cToon. The per-cToon loop this replaces issued three statements each, so a
    // full-size offer was ~1500 sequential round trips inside this transaction —
    // well past Prisma's default 5s timeout, and a P2028 here rolls back the
    // claim above too, leaving the offer PENDING and permanently unacceptable
    // because every retry times out identically.
    //
    // The guard the loop provided is preserved exactly: each updateMany is still
    // conditional on the expected current owner, so a cToon already moved by a
    // concurrently-accepted offer simply isn't matched, and comparing the
    // aggregate count to the expected length catches that the same way
    // `moved.count !== 1` did per row.
    const transfers = [
      { ids: offeredIds, from: offer.initiatorId, to: offer.recipientId },
      { ids: requestedIds, from: offer.recipientId, to: offer.initiatorId }
    ]

    for (const { ids, from, to } of transfers) {
      if (!ids.length) continue

      // Any copy the Official account sends away is leaving Henry Orbit's Recyclon for good —
      // back in circulation the moment it changes hands, same as the manual auction-only pick.
      // recycle.post.js also sets isTradeable:false when a player recycles a copy, so that has
      // to be undone here too or the new owner would receive a permanently untradeable copy.
      const data = from === officialId
        ? { userId: to, isRecycled: false, isFlushed: false, isTradeable: true }
        : { userId: to }

      const moved = await tx.userCtoon.updateMany({
        where: { id: { in: ids }, userId: from, burnedAt: null },
        data
      })
      if (moved.count !== ids.length) {
        throw createError({
          statusCode: 409,
          statusMessage: 'One or more cToons in this trade are no longer available.'
        })
      }

      // A cToon that changed hands can no longer sit on its old owner's trade
      // list. Scoped to the new owner so their own listing survives, matching
      // the per-cToon delete this replaces.
      await tx.userTradeListItem.deleteMany({
        where: { userCtoonId: { in: ids }, userId: { not: to } }
      })
    }

    if (offer.ctoons.length) {
      await tx.ctoonOwnerLog.createMany({
        data: offer.ctoons.map(tc => ({
          userId:      tc.role === 'OFFERED' ? offer.recipientId : offer.initiatorId,
          ctoonId:     tc.userCtoon.ctoonId,
          userCtoonId: tc.userCtoonId,
          mintNumber:  tc.userCtoon.mintNumber,
          method:      'TRADE',
          counterpartyUserId: tc.role === 'OFFERED' ? offer.initiatorId : offer.recipientId,
          counterpartyUsername: tc.role === 'OFFERED' ? initiator.username : me.username,
          tradeOfferId: offerId
        }))
      })
    }

    // Move the packs. Conditional on the expected current owner AND still sealed, like the cToon transfer above; the
    // lock taken earlier means this can only fail if something moved a pack outside every lock — then roll back.
    for (const { ids, from, to } of [
      { ids: offeredPackIds, from: offer.initiatorId, to: offer.recipientId },
      { ids: requestedPackIds, from: offer.recipientId, to: offer.initiatorId }
    ]) {
      if (!ids.length) continue
      const moved = await tx.userPack.updateMany({ where: { id: { in: ids }, userId: from, opened: false }, data: { userId: to } })
      if (moved.count !== ids.length) {
        throw createError({ statusCode: 409, statusMessage: 'One or more packs in this trade are no longer available.' })
      }
    }
    if (offer.packs.length) {
      await logPackOwners(tx, offer.packs.map(p => ({
        userPackId: p.userPackId,
        packId: p.userPack.packId,
        userId: p.role === 'OFFERED' ? offer.recipientId : offer.initiatorId,
        method: 'TRADE',
        counterpartyUserId: p.role === 'OFFERED' ? offer.initiatorId : offer.recipientId,
        counterpartyUsername: p.role === 'OFFERED' ? initiator?.username : me.username,
        tradeOfferId: offerId
      })))
    }

    // Status was already claimed at the top of this transaction.
  }, {
    // Explicit rather than Prisma's 5s/2s defaults. The work is bounded now, but
    // a max-size offer can move up to 20,000 rows (MAX_CTOONS_PER_SIDE on each
    // side) via set-based updateMany calls, not a per-cToon loop, so this scales
    // with row count rather than round trips — widened proportionally to that
    // ceiling. The precedent for bulk work in this repo is an explicit budget
    // (see admin/auction-only/index.post.js).
    timeout: 45000,
    maxWait: 15000
  })

  // 7a) In-app notification to the initiator — their sent offer was accepted.
  // Ahead of the DM block below because that block awaits two Discord API calls;
  // this one must not be stuck behind them, and must not be skipped when the
  // user has no Discord id or the bot token is unset.
  notifyTradeOfferAccepted(prisma, {
    userId: offer.initiatorId,
    offerId,
    byUsername: me.username
  }).catch(() => {})

  try {
    // 7b) Notify initiator via Discord DM
    if (initiator?.discordId && process.env.BOT_TOKEN) {
      const BOT_TOKEN = process.env.BOT_TOKEN
      const isProd = process.env.NODE_ENV === 'production'
      const baseUrl = isProd
        ? 'https://www.cartoonreorbit.com/trade'
        : 'http://localhost:3000/trade'

      const dmChannel = await $fetch(
        'https://discord.com/api/v10/users/@me/channels',
        {
          method: 'POST',
          headers: {
            'Authorization': `${BOT_TOKEN}`,
            'Content-Type': 'application/json'
          },
          body: { recipient_id: initiator.discordId }
        }
      )

      const messageContent = [
        `🎉 **${me.username}** has accepted your trade offer!`,
        ``,
        `🔗 View details: ${baseUrl}`
      ].join('\n')

      await $fetch(
        `https://discord.com/api/v10/channels/${dmChannel.id}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `${BOT_TOKEN}`,
            'Content-Type': 'application/json'
          },
          body: { content: messageContent }
        }
      )
    }
  } catch {
    // ignore DM failures
  }

  return { success: true }
})
