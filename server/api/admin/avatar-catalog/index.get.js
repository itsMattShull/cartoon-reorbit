// server/api/admin/avatar-catalog/index.get.js — the full Avatar catalog, every visibility,
// for the standalone "Upload Avatar" admin tool. Unlike server/api/admin/avatars.get.js (which
// every reward picker across the site depends on and is hard-filtered to NORMAL), this lists
// every row regardless of which page created it, mirroring server/api/admin/backgrounds.get.js.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const items = await db.avatar.findMany({
    orderBy: { createdAt: 'desc' }
  })
  return items
})
