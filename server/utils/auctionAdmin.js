// server/utils/auctionAdmin.js
// Database half of the admin "Auctions Administration" tool: the current/completed lists and cancelling a live auction.
// Reversing a sold auction lives in server/utils/auctionReversal.js.
//
// Cancelling stops the auction with no sale. Nobody is charged and nothing changes hands:
//   * the auction goes ACTIVE -> CANCELLED (settlement and bidding both refuse anything not ACTIVE);
//   * every bidder's held points are released;
//   * every auto-bid on it is turned off;
//   * a cToon becomes tradeable again and stays with whoever holds it. A pack needs nothing: its
//     "in an auction" state is read from the auction row (server/utils/userPackState.js).
// Bids are kept as history. A cancelled auction cannot be restarted.
import { createError } from 'h3'
import { logAdminChange } from './adminChangeLog.js'

export const AUCTION_ADMIN_AREA = 'Auction Administration'
export const MAX_CANCEL_REASON = 500
export const cancelLogKey = (auctionId) => `cancel:${auctionId}`

export function normalizeCancelReason (reason) {
  const s = typeof reason === 'string' ? reason.trim() : ''
  return s ? s.slice(0, MAX_CANCEL_REASON) : null
}

/**
 * Cancel one ACTIVE auction. Throws 404 if it does not exist and 409 if it is no longer active
 * (already ended, or cancelled by someone else).
 *
 * @param db     Prisma client
 * @param admin  { id } of the acting admin
 * @returns {{ auctionId, itemName, bidCount, releasedHolds, autoBidsStopped }}
 */
export async function cancelAuction (db, { auctionId, admin, reason }) {
  const id = String(auctionId || '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing auction id' })
  const cleanReason = normalizeCancelReason(reason)

  const result = await db.$transaction(async tx => {
    // Same row lock the settlement and the bid endpoint take, so a cancel can't interleave with
    // either: whichever gets the lock first wins and the other sees the new status.
    await tx.$executeRaw`SELECT id FROM "Auction" WHERE id = ${id} FOR UPDATE`

    const auc = await tx.auction.findUnique({
      where: { id },
      select: {
        id: true, status: true, kind: true, userCtoonId: true, endAt: true,
        highestBid: true, creatorId: true,
        creator: { select: { username: true } },
        highestBidder: { select: { username: true } },
        userCtoon: { select: { ctoon: { select: { name: true } } } },
        userPack: { select: { pack: { select: { name: true } } } },
        _count: { select: { bids: true } }
      }
    })
    if (!auc) throw createError({ statusCode: 404, statusMessage: 'Auction not found' })
    if (auc.status !== 'ACTIVE') {
      throw createError({
        statusCode: 409,
        statusMessage: auc.status === 'CANCELLED' ? 'This auction was already cancelled.' : 'This auction has already ended.'
      })
    }

    await tx.auction.update({ where: { id }, data: { status: 'CANCELLED' } })
    const released = await tx.lockedPoints.updateMany({
      where: { status: 'ACTIVE', contextType: 'AUCTION', contextId: id },
      data: { status: 'RELEASED' }
    })
    const autoBids = await tx.auctionAutoBid.updateMany({
      where: { auctionId: id, isActive: true },
      data: { isActive: false }
    })
    if (auc.kind !== 'PACK' && auc.userCtoonId) {
      await tx.userCtoon.update({ where: { id: auc.userCtoonId }, data: { isTradeable: true } })
    }

    const itemName = auc.kind === 'PACK'
      ? `${auc.userPack?.pack?.name || 'Pack'} (sealed pack)`
      : (auc.userCtoon?.ctoon?.name || 'cToon')

    await logAdminChange(tx, {
      userId: admin.id,
      area: AUCTION_ADMIN_AREA,
      key: cancelLogKey(id),
      prevValue: {
        status: 'ACTIVE',
        item: itemName,
        seller: auc.creator?.username || null,
        highestBid: auc.highestBid,
        highestBidder: auc.highestBidder?.username || null,
        bids: auc._count.bids,
        endAt: auc.endAt
      },
      newValue: { status: 'CANCELLED', reason: cleanReason },
      targetUserId: auc.creatorId || null,
      targetUsername: auc.creator?.username || null
    })

    return {
      auctionId: id,
      itemName,
      bidCount: auc._count.bids,
      releasedHolds: released.count,
      autoBidsStopped: autoBids.count
    }
  })

  return result
}

// ── Lists ───────────────────────────────────────────────────────────────────
export const COMPLETED_DEFAULT_DAYS = 30
export const COMPLETED_MAX_DAYS = 365
const DAY_MS = 86400000

/** How far back the Completed tab looks: 30 days unless asked, never more than a year. */
export function completedWindowDays (raw) {
  const n = parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(n) || n < 1) return COMPLETED_DEFAULT_DAYS
  return Math.min(n, COMPLETED_MAX_DAYS)
}

const LIST_SELECT = {
  id: true, status: true, kind: true, createdAt: true, endAt: true, winnerAt: true,
  initialBet: true, highestBid: true, isFeatured: true,
  userCtoon: { select: { mintNumber: true, ctoon: { select: { name: true, assetPath: true, rarity: true } } } },
  userPack: { select: { pack: { select: { name: true, imagePath: true } } } },
  creator: { select: { id: true, username: true } },
  highestBidder: { select: { id: true, username: true } },
  winner: { select: { id: true, username: true } },
  reversal: { select: { adminUsername: true, reason: true, amount: true, createdAt: true } },
  _count: { select: { bids: true } }
}

/**
 * tab 'current'   — every ACTIVE auction, soonest to end first.
 * tab 'completed' — CLOSED and CANCELLED auctions whose end time falls in the last `days` days, newest first.
 *                   A cancelled auction keeps its original end time, so one cancelled early can show a future one.
 * `search` matches the cToon name, the pack name or the seller's username.
 */
export async function listAdminAuctions (db, { tab = 'current', days, page = 1, limit = 50, search = '', now = new Date() } = {}) {
  const completed = tab === 'completed'
  const windowDays = completedWindowDays(days)
  const where = completed
    ? { status: { in: ['CLOSED', 'CANCELLED'] }, endAt: { gte: new Date(now.getTime() - windowDays * DAY_MS) } }
    : { status: 'ACTIVE' }
  if (search) {
    const contains = { contains: search, mode: 'insensitive' }
    where.OR = [
      { userCtoon: { ctoon: { name: contains } } },
      { userPack: { pack: { name: contains } } },
      { creator: { username: contains } }
    ]
  }

  const [total, rows] = await Promise.all([
    db.auction.count({ where }),
    db.auction.findMany({
      where,
      orderBy: [{ endAt: completed ? 'desc' : 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: LIST_SELECT
    })
  ])

  // Who cancelled it, when and why lives in the admin change log (the Auction row has no column for it).
  const cancelledIds = rows.filter(r => r.status === 'CANCELLED').map(r => r.id)
  const cancelById = new Map()
  if (cancelledIds.length) {
    const logs = await db.adminChangeLog.findMany({
      where: { area: AUCTION_ADMIN_AREA, key: { in: cancelledIds.map(cancelLogKey) } },
      select: { key: true, newValue: true, createdAt: true, user: { select: { username: true } } }
    })
    for (const l of logs) {
      let reason = null
      try { reason = JSON.parse(l.newValue || '{}')?.reason || null } catch {}
      cancelById.set(l.key.slice('cancel:'.length), { by: l.user?.username || null, at: l.createdAt, reason })
    }
  }

  return {
    tab: completed ? 'completed' : 'current',
    days: completed ? windowDays : null,
    page,
    pageSize: limit,
    total,
    items: rows.map(a => {
      const isPack = a.kind === 'PACK'
      return {
        id: a.id,
        status: a.status,
        kind: a.kind,
        isFeatured: a.isFeatured,
        createdAt: a.createdAt,
        endAt: a.endAt,
        winnerAt: a.winnerAt,
        initialBet: a.initialBet,
        highestBid: a.highestBid,
        bidCount: a._count.bids,
        item: isPack
          ? { name: `${a.userPack?.pack?.name || 'Pack'} (sealed pack)`, image: a.userPack?.pack?.imagePath || null, rarity: null, mintNumber: null }
          : { name: a.userCtoon?.ctoon?.name || 'cToon', image: a.userCtoon?.ctoon?.assetPath || null, rarity: a.userCtoon?.ctoon?.rarity || null, mintNumber: a.userCtoon?.mintNumber ?? null },
        seller: a.creator ?? null,
        highestBidder: a.highestBidder ?? null,
        winner: a.winner ?? null,
        cancel: a.status === 'CANCELLED' ? (cancelById.get(a.id) || { by: null, at: null, reason: null }) : null,
        // A reversed sale stays CLOSED with its winner; this is the only sign it was undone (server/utils/auctionReversal.js).
        reversal: a.reversal ? { by: a.reversal.adminUsername, at: a.reversal.createdAt, reason: a.reversal.reason, amount: a.reversal.amount } : null
      }
    })
  }
}
