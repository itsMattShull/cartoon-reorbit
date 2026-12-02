// server/api/admin/recyclon-donation-rewards/index.get.js — list every configured ReOrbit Recyclon
// donation-milestone reward row, across every threshold. Same "no owning parent resource, keyed
// by its own threshold field" shape as server/api/admin/daily-streak-rewards/index.get.js.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const rows = await db.reOrbitRecyclonDonationReward.findMany({
    orderBy: [{ threshold: 'asc' }, { createdAt: 'asc' }],
    include: {
      ctoon: { select: { id: true, name: true, assetPath: true } },
      pack: { select: { id: true, name: true, imagePath: true } },
      background: { select: { id: true, label: true, imagePath: true } },
      avatar: { select: { id: true, label: true, imagePath: true } }
    }
  })
  return { rewards: rows }
})
