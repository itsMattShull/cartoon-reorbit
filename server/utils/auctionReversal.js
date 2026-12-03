// server/utils/auctionReversal.js
// Database half of reversing a sold auction, from the admin "Auctions Administration" tool.
//
// A reversal undoes the sale: the cToon goes back from the winner to the seller, and the winning bid goes back from
// the seller to the winner. The seller's balance may go below zero if they already spent the points — as with the
// other admin correction tools, whoever benefited carries the debt.
//
// It is only allowed while the winner still holds that exact copy and it has not moved since they won it:
//   * the winner owns it now, it is not burned, and it is not listed in an active auction;
//   * it was not sold in a later auction, and the newest ownership record for it is this auction's win
//     (so "traded away and got it back" does not count as still having it);
//   * it is not locked in an OG gToons tournament deck.
// Open trade offers that include it are withdrawn, since they could never be accepted afterwards.
//
// Everything runs in ONE transaction: either the cToon and the points both move, or nothing does.
// Lock order: this Auction row -> the UserCtoon row -> UserPoints (by userId). Same order as the settlement.
//
// A sale can only be reversed once: AuctionReversal.auctionId is unique and the row is written right after the
// auction row is locked. The Auction row is left as it closed (CLOSED, winnerId set) — the AuctionReversal row is
// the record that it was undone. Pack auctions are not supported.
import { createError } from 'h3'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { frozenAmong } from '@/server/utils/ogGtoonTournamentFreeze'
import { withdrawPendingOffersHolding } from '@/server/utils/tradeReversal'
import { AUCTION_ADMIN_AREA, normalizeCancelReason } from '@/server/utils/auctionAdmin'

/** PointsLog.method for the points a reversal moves. Listed in TRANSFER_METHODS (it nets to zero). */
export const AUCTION_REVERSAL_POINTS_METHOD = 'Auction Reversal'
/** CtoonOwnerLog.method for the cToon handed back by a reversal. */
export const AUCTION_REVERSAL_OWNER_METHOD = 'AUCTION_REVERSAL'
export const reverseLogKey = (auctionId) => `reverse:${auctionId}`

const AUCTION_SELECT = {
  id: true, status: true, kind: true, userCtoonId: true, highestBid: true,
  winnerId: true, winnerAt: true, creatorId: true,
  winner: { select: { id: true, username: true } },
  creator: { select: { id: true, username: true } },
  reversal: { select: { id: true, adminUsername: true, createdAt: true } },
  userCtoon: {
    select: {
      id: true, userId: true, burnedAt: true, mintNumber: true, ctoonId: true,
      ctoon: { select: { name: true } },
      user: { select: { username: true } }
    }
  }
}

/**
 * Everything the decision needs, read from `db` (a client or a transaction). With `lock`, the auction row and then
 * the cToon row are locked FOR UPDATE first, so nothing read here can change before the reversal commits.
 * Returns null when the auction does not exist.
 */
async function readReversalState (db, auctionId, { lock = false } = {}) {
  if (lock) await db.$executeRaw`SELECT id FROM "Auction" WHERE id = ${auctionId} FOR UPDATE`
  const pre = await db.auction.findUnique({ where: { id: auctionId }, select: { userCtoonId: true } })
  if (!pre) return null
  if (lock && pre.userCtoonId) await db.$executeRaw`SELECT id FROM "UserCtoon" WHERE id = ${pre.userCtoonId} FOR UPDATE`
  const auction = await db.auction.findUnique({ where: { id: auctionId }, select: AUCTION_SELECT })

  // The seller is whoever the settlement paid: the creator, or the official account for a listing with none.
  let seller = auction.creator
  if (!auction.creatorId && process.env.OFFICIAL_USERNAME) {
    seller = await db.user.findUnique({ where: { username: process.env.OFFICIAL_USERNAME }, select: { id: true, username: true } })
  }

  const state = { auction, seller: seller || null, activeAuction: null, laterSale: null, latestOwnerLog: null, frozen: false }
  const uc = auction.userCtoon
  if (uc && auction.winnerId) {
    state.activeAuction = await db.auction.findFirst({
      where: { userCtoonId: uc.id, status: 'ACTIVE' },
      select: { id: true }
    })
    if (auction.winnerAt) {
      state.laterSale = await db.auction.findFirst({
        where: { userCtoonId: uc.id, id: { not: auction.id }, status: 'CLOSED', winnerId: { not: null }, winnerAt: { gt: auction.winnerAt } },
        select: { id: true }
      })
    }
    state.latestOwnerLog = await db.ctoonOwnerLog.findFirst({
      where: { userCtoonId: uc.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { userId: true, method: true }
    })
    state.frozen = (await frozenAmong(db, auction.winnerId, [uc.id])).length > 0
  }
  return state
}

/** Why this sale can't be reversed, as a sentence for the admin — or null when it can. Pure. */
export function reversalBlocker ({ auction, seller, activeAuction, laterSale, latestOwnerLog, frozen }) {
  if (auction.kind === 'PACK') return 'Pack auctions can\'t be reversed.'
  if (auction.status !== 'CLOSED' || !auction.winnerId) return 'Only an auction that sold can be reversed.'
  if (auction.reversal) return 'This auction was already reversed.'
  if (!seller) return 'The seller of this auction can\'t be determined.'
  if (seller.id === auction.winnerId) return 'The seller and the winner are the same account.'
  const uc = auction.userCtoon
  const winner = auction.winner?.username || 'The winner'
  if (!uc) return 'The cToon no longer exists.'
  if (uc.burnedAt) return 'The cToon was burned.'
  if (uc.userId !== auction.winnerId) {
    return `${winner} no longer has this cToon. It now belongs to ${uc.user?.username || 'someone else'}.`
  }
  if (activeAuction) return `${winner} has listed this cToon in another auction.`
  if (laterSale) return 'This cToon was sold again in a later auction.'
  // Rows written before ownership logging existed have no record at all; current ownership is all there is to go on.
  if (latestOwnerLog && !(latestOwnerLog.method === 'AUCTION' && latestOwnerLog.userId === auction.winnerId)) {
    return `This cToon changed hands after ${winner} won it.`
  }
  if (frozen) return 'This cToon is locked in an OG gToons tournament deck.'
  return null
}

const itemLabel = (auction) => {
  const name = auction.userCtoon?.ctoon?.name || 'cToon'
  const mint = auction.userCtoon?.mintNumber
  return mint != null ? `${name} (Mint #${mint})` : name
}

async function balanceOf (db, userId) {
  if (!userId) return 0
  return (await db.userPoints.findUnique({ where: { userId }, select: { points: true } }))?.points ?? 0
}

/** What reversing would do, without doing it. Throws 404 if the auction does not exist. */
export async function previewAuctionReversal (db, auctionId) {
  const state = await readReversalState(db, String(auctionId || ''))
  if (!state) throw createError({ statusCode: 404, statusMessage: 'Auction not found' })
  const { auction, seller } = state
  const blocker = reversalBlocker(state)
  const amount = auction.highestBid
  const winnerPoints = await balanceOf(db, auction.winnerId)
  const sellerPoints = await balanceOf(db, seller?.id)
  const pendingOffers = (!blocker && auction.userCtoonId)
    ? await db.tradeOffer.count({ where: { status: 'PENDING', ctoons: { some: { userCtoonId: auction.userCtoonId } } } })
    : 0
  return {
    auctionId: auction.id,
    reversible: !blocker,
    blocker,
    itemName: itemLabel(auction),
    amount,
    winner: auction.winner ? { ...auction.winner, points: winnerPoints, pointsAfter: winnerPoints + amount } : null,
    seller: seller ? { ...seller, points: sellerPoints, pointsAfter: sellerPoints - amount } : null,
    pendingOffers
  }
}

/**
 * Reverse a sold auction. Throws 404 if it does not exist and 409, with the reason, if it can't be reversed.
 * @param admin { id, username } of the acting admin
 */
export async function reverseAuction (db, { auctionId, admin, reason }) {
  const id = String(auctionId || '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing auction id' })
  const cleanReason = normalizeCancelReason(reason)

  return db.$transaction(async tx => {
    // 1) Lock the auction and the cToon, and decide from the state under the lock.
    const state = await readReversalState(tx, id, { lock: true })
    if (!state) throw createError({ statusCode: 404, statusMessage: 'Auction not found' })
    const blocker = reversalBlocker(state)
    if (blocker) throw createError({ statusCode: 409, statusMessage: blocker })
    const { auction, seller } = state
    const uc = auction.userCtoon
    const winner = auction.winner
    const amount = auction.highestBid

    // 2) Claim: the one-and-only reversal row for this auction.
    await tx.auctionReversal.create({
      data: {
        auctionId: id,
        adminId: admin.id,
        adminUsername: admin.username ?? null,
        reason: cleanReason,
        amount,
        winnerId: winner.id,
        winnerUsername: winner.username ?? null,
        sellerId: seller.id,
        sellerUsername: seller.username ?? null
      }
    })

    // 3) An open trade offer holding this cToon could never be accepted now.
    const withdrawnOffers = await withdrawPendingOffersHolding(tx, { userCtoonIds: [uc.id], userPackIds: [], exceptOfferId: null })

    // 4) The cToon back to the seller. Conditional on the owner seen under the lock, like every other transfer.
    const moved = await tx.userCtoon.updateMany({
      where: { id: uc.id, userId: winner.id, burnedAt: null },
      data: { userId: seller.id, inCzone: false, isTradeable: true }
    })
    if (moved.count !== 1) throw createError({ statusCode: 409, statusMessage: 'The cToon changed owner while the reversal was running.' })
    await tx.userTradeListItem.deleteMany({ where: { userCtoonId: uc.id, userId: { not: seller.id } } })
    await tx.ctoonOwnerLog.create({
      data: {
        userId: seller.id,
        ctoonId: uc.ctoonId,
        userCtoonId: uc.id,
        mintNumber: uc.mintNumber,
        method: AUCTION_REVERSAL_OWNER_METHOD,
        counterpartyUserId: winner.id,
        counterpartyUsername: winner.username ?? null
      }
    })

    // 5) The winning bid back to the winner. Rows taken in userId order. The seller may go below zero.
    const balances = {}
    if (amount > 0) {
      for (const userId of [seller.id, winner.id].sort()) {
        const delta = userId === winner.id ? amount : -amount
        const row = await tx.userPoints.upsert({
          where: { userId },
          update: { points: { increment: delta } },
          create: { userId, points: delta }
        })
        balances[userId] = row.points
      }
      await tx.pointsLog.createMany({
        data: [
          { userId: seller.id, direction: 'decrease', points: amount, total: balances[seller.id], method: AUCTION_REVERSAL_POINTS_METHOD },
          { userId: winner.id, direction: 'increase', points: amount, total: balances[winner.id], method: AUCTION_REVERSAL_POINTS_METHOD }
        ]
      })
    } else {
      balances[seller.id] = await balanceOf(tx, seller.id)
      balances[winner.id] = await balanceOf(tx, winner.id)
    }

    // 6) If this sale is what the cToon's "last sold" price shows, put back the sale before it (or nothing).
    const ctoon = await tx.ctoon.findUnique({ where: { id: uc.ctoonId }, select: { lastAuctionSoldAt: true } })
    if (ctoon?.lastAuctionSoldAt && auction.winnerAt && ctoon.lastAuctionSoldAt.getTime() === auction.winnerAt.getTime()) {
      const previous = await tx.auction.findFirst({
        where: { status: 'CLOSED', winnerId: { not: null }, reversal: { is: null }, userCtoon: { ctoonId: uc.ctoonId } },
        orderBy: { winnerAt: 'desc' },
        select: { highestBid: true, winnerAt: true }
      })
      await tx.ctoon.update({
        where: { id: uc.ctoonId },
        data: { lastAuctionSoldPrice: previous?.highestBid ?? null, lastAuctionSoldAt: previous?.winnerAt ?? null }
      })
    }

    const summary = {
      auctionId: id,
      itemName: itemLabel(auction),
      amount,
      winner: { id: winner.id, username: winner.username, pointsAfter: balances[winner.id] },
      seller: { id: seller.id, username: seller.username, pointsAfter: balances[seller.id] },
      withdrawnOffers
    }
    await logAdminChange(tx, {
      userId: admin.id,
      area: AUCTION_ADMIN_AREA,
      key: reverseLogKey(id),
      prevValue: { item: summary.itemName, owner: winner.username, soldFor: amount },
      newValue: { ...summary, reason: cleanReason },
      targetUserId: seller.id,
      targetUsername: seller.username ?? null
    })
    return summary
  })
}
