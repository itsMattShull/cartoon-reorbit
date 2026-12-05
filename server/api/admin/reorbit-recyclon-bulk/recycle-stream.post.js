// server/api/admin/reorbit-recyclon-bulk/recycle-stream.post.js
//
// Bulk-recycles copies of one cToon currently owned by the Official account (give-to-official
// grants, insta-bid wins, dissolve payouts, etc. — never copies a player already recycled, see
// summary.get.js's own header comment on why those are excluded up front). Streams per-copy
// progress the same way server/api/admin/cheating-tool-apply-stream.post.js does, since this can
// touch hundreds of rows in one request.
//
// Deliberately NOT the player recycle.post.js flow: no UserCtoon.isRecycled flag and no
// RecyclonRecycle audit row, since that table's userId is what recycle.post.js reads for a
// player's lifetime donation count and milestone-reward grants (server/utils/recyclonRecycle.js) —
// crediting an admin bulk action to the Official account itself would wrongly inflate that and
// could fire real-reward milestones for an action with no actual donor. Instead each copy is
// BURNED (UserCtoon.burnedAt, the same "permanently gone" flag used everywhere else in this
// codebase) and Ctoon.recyclonRecycledCount is incremented so the "in circulation" count this
// drives (getCirculatingCount) drops correctly. A single logAdminChange row is the audit trail.
//
// "No conflicts": an ACTIVE auction or a PENDING trade on a copy are real holds involving another
// party's stake (bids, an open trade offer) and hard-block that one copy (skipped, reported).
// Merely sitting in a not-yet-launched featured-auction queue (DissolveAuctionQueue, or an
// AuctionOnly row with isStarted:false — no real Auction/Bid exists yet for either) is not a real
// conflict, so recycling instead cancels that pending queue entry as part of the same transaction,
// per this feature's own point: take it out of circulation, queue and all.
//
// Deliberately bypasses ReOrbitRecyclonConfig.circulationFloor: that floor exists to stop PLAYERS
// recycling a cToon into scarcity, not to protect an admin's own deliberate cleanup of the
// Official account's dead stock — an admin can choose to take a cToon fully out of circulation.
import { defineEventHandler, readBody, createError, createEventStream } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getOfficialUsername } from '@/server/utils/systemAccounts'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { getCirculatingCount } from '@/server/utils/recyclonRecycle'

const MAX_QUANTITY = 100000

export default defineEventHandler(async (event) => {
  // Auth — must happen before the stream starts so errors return normally.
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const ctoonId = String(body?.ctoonId || '').trim()
  if (!ctoonId) throw createError({ statusCode: 400, statusMessage: 'ctoonId is required' })

  const quantityRaw = body?.quantity
  const wantsAll = quantityRaw === 'all'
  let requestedQuantity = null
  if (!wantsAll) {
    requestedQuantity = Math.trunc(Number(quantityRaw))
    if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > MAX_QUANTITY) {
      throw createError({ statusCode: 400, statusMessage: `quantity must be 'all' or an integer between 1 and ${MAX_QUANTITY}` })
    }
  }

  const ctoon = await db.ctoon.findUnique({ where: { id: ctoonId }, select: { id: true, name: true, totalMinted: true, recyclonRecycledCount: true } })
  if (!ctoon) throw createError({ statusCode: 404, statusMessage: 'cToon not found' })

  const officialUsername = getOfficialUsername()
  const official = await db.user.findUnique({ where: { username: officialUsername }, select: { id: true } })
  if (!official) throw createError({ statusCode: 400, statusMessage: `Official account not found: ${officialUsername}` })

  // Open the SSE stream
  const stream = createEventStream(event)
  const push = (obj) => stream.push(JSON.stringify(obj))

  ;(async () => {
    try {
      // Same upfront exclusion summary.get.js uses: an active auction or a pending trade is a
      // real hold and must never even be attempted. A pending DissolveAuctionQueue/AuctionOnly
      // entry is NOT excluded here — recycling resolves those by cancelling the queue entry
      // (handled per-item below), it doesn't skip them.
      const baseRows = await db.userCtoon.findMany({
        where: { userId: official.id, ctoonId, burnedAt: null, isRecycled: false },
        select: { id: true },
        orderBy: { createdAt: 'asc' }
      })
      const baseIds = baseRows.map(r => r.id)
      let eligibleIds = baseIds
      if (baseIds.length) {
        const [activeAuctionRows, pendingTradeRows] = await Promise.all([
          db.auction.findMany({ where: { userCtoonId: { in: baseIds }, status: 'ACTIVE' }, select: { userCtoonId: true } }),
          db.tradeOfferCtoon.findMany({ where: { userCtoonId: { in: baseIds }, tradeOffer: { status: 'PENDING' } }, select: { userCtoonId: true } })
        ])
        const lockedIds = new Set([...activeAuctionRows.map(r => r.userCtoonId), ...pendingTradeRows.map(r => r.userCtoonId)])
        eligibleIds = baseIds.filter(id => !lockedIds.has(id))
      }
      const targetCount = wantsAll ? eligibleIds.length : Math.min(requestedQuantity, eligibleIds.length)
      const selectedIds = eligibleIds.slice(0, targetCount)

      await push({ type: 'start', totalSteps: selectedIds.length, eligibleAtStart: eligibleIds.length })

      let recycledCount = 0
      let removedFromQueueCount = 0
      const errors = []

      for (const id of selectedIds) {
        try {
          const result = await db.$transaction(async (tx) => {
            const activeAuction = await tx.auction.findFirst({ where: { userCtoonId: id, status: 'ACTIVE' }, select: { id: true } })
            if (activeAuction) throw new Error('In an active auction')
            const pendingTrade = await tx.tradeOfferCtoon.findFirst({ where: { userCtoonId: id, tradeOffer: { status: 'PENDING' } }, select: { id: true } })
            if (pendingTrade) throw new Error('In a pending trade')

            let removedFromQueue = false
            const dissolveRow = await tx.dissolveAuctionQueue.findUnique({ where: { userCtoonId: id }, select: { id: true } })
            if (dissolveRow) {
              await tx.dissolveAuctionQueue.delete({ where: { id: dissolveRow.id } })
              removedFromQueue = true
            }
            const auctionOnlyRow = await tx.auctionOnly.findFirst({ where: { userCtoonId: id, isStarted: false }, select: { id: true } })
            if (auctionOnlyRow) {
              await tx.auctionOnly.delete({ where: { id: auctionOnlyRow.id } })
              removedFromQueue = true
            }

            const claimed = await tx.userCtoon.updateMany({
              where: { id, userId: official.id, burnedAt: null, isRecycled: false },
              data: { burnedAt: new Date(), isTradeable: false }
            })
            if (claimed.count !== 1) throw new Error('No longer available to recycle')

            await tx.ctoon.update({ where: { id: ctoonId }, data: { recyclonRecycledCount: { increment: 1 } } })

            return { removedFromQueue }
          })
          recycledCount++
          if (result.removedFromQueue) removedFromQueueCount++
          await push({ type: 'step', phase: 'recycle', success: true, userCtoonId: id, removedFromQueue: result.removedFromQueue })
        } catch (e) {
          const message = String(e?.message || e)
          errors.push({ userCtoonId: id, message })
          await push({ type: 'step', phase: 'recycle', success: false, userCtoonId: id, error: message })
        }
      }

      const updatedCtoon = await db.ctoon.findUnique({ where: { id: ctoonId }, select: { totalMinted: true, recyclonRecycledCount: true } })

      await logAdminChange(db, {
        userId: me.id,
        targetUsername: officialUsername,
        area: 'Admin:ReorbitRecyclon',
        key: 'bulkRecycle',
        prevValue: { ctoonId, ctoonName: ctoon.name, circulatingCountBefore: getCirculatingCount(ctoon) },
        newValue: {
          ctoonId,
          ctoonName: ctoon.name,
          requestedQuantity: wantsAll ? 'all' : requestedQuantity,
          totalAttempted: selectedIds.length,
          recycledCount,
          removedFromQueueCount,
          failedCount: errors.length,
          circulatingCountAfter: getCirculatingCount(updatedCtoon || ctoon)
        }
      })

      await push({
        type: 'complete',
        recycledCount,
        removedFromQueueCount,
        totalAttempted: selectedIds.length,
        circulatingCount: getCirculatingCount(updatedCtoon || ctoon),
        hasErrors: errors.length > 0,
        errors
      })
    } catch (e) {
      try { await push({ type: 'error', message: String(e?.message || e) }) } catch {}
    } finally {
      await stream.close()
    }
  })()

  return stream.send()
})
