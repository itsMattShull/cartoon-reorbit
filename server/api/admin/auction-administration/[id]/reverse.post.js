// POST /api/admin/auction-administration/:id/reverse  { reason?: string }
// Reverses a sold auction: the cToon goes back to the seller and the winning bid back to the winner, in one
// transaction (server/utils/auctionReversal.js). 409 with the reason when the winner no longer simply holds it.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { reverseAuction } from '@/server/utils/auctionReversal'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const admin = await requireAdmin(event)
  const id = event.context.params?.id
  if (!id || typeof id !== 'string') throw createError({ statusCode: 400, statusMessage: 'Auction id is required.' })
  const body = await readBody(event).catch(() => ({}))
  return reverseAuction(prisma, { auctionId: id, admin, reason: body?.reason })
})
