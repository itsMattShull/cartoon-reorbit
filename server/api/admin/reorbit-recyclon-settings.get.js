// server/api/admin/reorbit-recyclon-settings.get.js — read-only companion to the POST endpoint,
// so the admin UI can load the current config without a write, same shape as
// daily-streak-settings.get.js.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { DEFAULT_RECYCLON_CIRCULATION_FLOOR } from '@/server/utils/recyclonRecycle'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const config = await db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })

  return {
    perDonationRewardType: config?.perDonationRewardType || 'NONE',
    perDonationRewardAmount: config?.perDonationRewardAmount ?? null,
    emptyCooldownSeconds: config?.emptyCooldownSeconds ?? 60,
    recycleSoundPath: config?.recycleSoundPath || null,
    emptySoundPath: config?.emptySoundPath || null,
    circulationFloor: config?.circulationFloor ?? DEFAULT_RECYCLON_CIRCULATION_FLOOR,
    recyclonCMoonPointsCountTowardPrestige: config?.recyclonCMoonPointsCountTowardPrestige ?? true
  }
})
