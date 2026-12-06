// GET /api/admin/auction-administration/:id/reverse — what reversing this sold auction would do, without doing it:
// whether it can be reversed (and why not), the points that would move and both balances afterwards.
import { defineEventHandler, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { previewAuctionReversal } from '@/server/utils/auctionReversal'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = event.context.params?.id
  if (!id || typeof id !== 'string') throw createError({ statusCode: 400, statusMessage: 'Auction id is required.' })
  return previewAuctionReversal(prisma, id)
})
