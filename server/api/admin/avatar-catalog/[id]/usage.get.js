// server/api/admin/avatar-catalog/[id]/usage.get.js — usage counts for an Avatar row, shown
// before a delete attempt. Simpler than the Background equivalent (server/api/admin/
// backgrounds/[id]/usage.get.js): every Avatar usage is a proper FK relation, no JSON/array
// scrubbing needed.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const id = event.context.params?.id
  const avatar = await db.avatar.findUnique({ where: { id } })
  if (!avatar) throw createError({ statusCode: 404, statusMessage: 'Avatar not found' })

  const [
    ownerCount,
    affinityLevelRewardCount,
    cMoonEnemyRewardCount,
    cMoonEnemyCaptureRewardCount,
    cMoonPvpRewardCount,
    cMoonPrestigeRankTierCount,
    recyclonDonationRewardCount,
    rewardAvatarCount
  ] = await Promise.all([
    db.userAvatar.count({ where: { avatarId: id } }),
    db.cMoonAffinityLevelRewardAvatar.count({ where: { avatarId: id } }),
    db.cMoonEnemyReward.count({ where: { avatarId: id } }),
    db.cMoonEnemyCaptureReward.count({ where: { avatarId: id } }),
    db.cMoonPvpReward.count({ where: { avatarId: id } }),
    db.cMoonPrestigeRankOptionAvatar.count({ where: { avatarId: id } }),
    db.reOrbitRecyclonDonationReward.count({ where: { avatarId: id } }),
    db.rewardAvatar.count({ where: { avatarId: id } })
  ])

  return {
    ownerCount,
    affinityLevelRewardCount,
    cMoonEnemyRewardCount,
    cMoonEnemyCaptureRewardCount,
    cMoonPvpRewardCount,
    cMoonPrestigeRankTierCount,
    recyclonDonationRewardCount,
    rewardAvatarCount,
    blocked: (
      affinityLevelRewardCount + cMoonEnemyRewardCount + cMoonEnemyCaptureRewardCount +
      cMoonPvpRewardCount + cMoonPrestigeRankTierCount + recyclonDonationRewardCount + rewardAvatarCount
    ) > 0
  }
})
