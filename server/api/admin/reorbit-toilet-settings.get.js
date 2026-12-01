// server/api/admin/reorbit-toilet-settings.get.js — read-only companion to the POST endpoint, so
// the admin UI can load the current config without a write, same shape as
// daily-streak-settings.get.js.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const config = await db.reOrbitToiletConfig.findUnique({ where: { id: 'singleton' } })

  return {
    perDonationRewardType: config?.perDonationRewardType || 'NONE',
    perDonationRewardAmount: config?.perDonationRewardAmount ?? null,
    plungeCooldownSeconds: config?.plungeCooldownSeconds ?? 60,
    flushSoundPath: config?.flushSoundPath || null
  }
})
