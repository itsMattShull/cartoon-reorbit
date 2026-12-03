// GET /api/admin/auction-administration — the admin "Auctions Administration" lists.
// Query: tab ('current' | 'completed'), days (completed only: default 30, max 365), page, limit (max 100),
//        search (cToon/pack name or seller username).
import { defineEventHandler, getQuery } from 'h3'
import { prisma } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { listAdminAuctions } from '@/server/utils/auctionAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const page = Math.max(parseInt(q.page || '1', 10) || 1, 1)
  const limit = Math.min(Math.max(parseInt(q.limit || '50', 10) || 50, 1), 100)
  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 64) : ''
  const tab = q.tab === 'completed' ? 'completed' : 'current'
  return listAdminAuctions(prisma, { tab, days: q.days, page, limit, search })
})
