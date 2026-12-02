// server/api/admin/recyclon-donation-rewards/[id].delete.js — remove ONE reward row (the "remove"
// half of the add/remove pair in index.post.js). No usage guard: a threshold a player already
// passed keeps its grant on record via ReOrbitRecyclonDonationClaim/the reward objects it actually
// produced (never linked back to this row), same reasoning
// server/api/admin/daily-streak-rewards/[id].delete.js's own comment gives for DailyStreakReward.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const reward = await db.reOrbitRecyclonDonationReward.findUnique({ where: { id } })
  if (!reward) throw createError({ statusCode: 404, statusMessage: 'ReOrbit Recyclon donation reward not found' })

  try {
    await db.reOrbitRecyclonDonationReward.delete({ where: { id } })
  } catch (err) {
    if (err?.code === 'P2025') {
      throw createError({ statusCode: 404, statusMessage: 'ReOrbit Recyclon donation reward not found' })
    }
    throw err
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'ReOrbitRecyclonDonationReward',
    key: `delete:${id}`,
    prevValue: {
      threshold: reward.threshold, rewardType: reward.rewardType,
      ctoonId: reward.ctoonId, packId: reward.packId, amount: reward.amount,
      backgroundId: reward.backgroundId, avatarId: reward.avatarId
    },
    newValue: null
  })

  return { ok: true }
})
