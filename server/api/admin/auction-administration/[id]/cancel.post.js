// POST /api/admin/auction-administration/:id/cancel  { reason?: string }
// Cancels a live auction with no sale: releases every bidder's held points, turns off auto-bids and makes the
// cToon tradeable again (server/utils/auctionAdmin.js). Then drops the pending close job in the background.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { cancelAuction } from '@/server/utils/auctionAdmin'
import { cancelAuctionClose } from '@/server/utils/queues'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const admin = await requireAdmin(event)
  const id = event.context.params?.id
  if (!id || typeof id !== 'string') throw createError({ statusCode: 400, statusMessage: 'Auction id is required.' })
  const body = await readBody(event).catch(() => ({}))

  const result = await cancelAuction(prisma, { auctionId: id, admin, reason: body?.reason })

  // Not awaited: the cancel is already committed, and the settlement ignores an auction that is not ACTIVE, so a
  // job left behind does nothing. Waiting here would hang the response whenever Redis is slow or down.
  cancelAuctionClose(id).catch(err => {
    console.warn(`[auction-admin] could not remove the close job for ${id}:`, err?.message || err)
  })
  return result
})
