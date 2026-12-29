// server/api/admin/avatar-catalog/[id].delete.js — delete an Avatar catalog row from the
// standalone "Upload Avatar" admin tool. Simpler than server/api/admin/backgrounds/[id].delete.js:
// every usage relation here is a proper FK (onDelete: Restrict except RewardAvatar, which has no
// onDelete and defaults to Restrict too), so there is no JSON/array scrubbing to do — just refuse
// the delete up front if any of them are non-zero. UserAvatar rows cascade (existing owners would
// silently lose the avatar), which the admin UI's confirmation copy calls out before calling this.
import { defineEventHandler, createError } from 'h3'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const id = event.context.params?.id
  const avatar = await db.avatar.findUnique({ where: { id } })
  if (!avatar) throw createError({ statusCode: 404, statusMessage: 'Avatar not found' })

  const [
    affinityLevelRewardCount,
    cMoonEnemyRewardCount,
    cMoonEnemyCaptureRewardCount,
    cMoonPvpRewardCount,
    cMoonPrestigeRankTierCount,
    recyclonDonationRewardCount,
    rewardAvatarCount
  ] = await Promise.all([
    db.cMoonAffinityLevelRewardAvatar.count({ where: { avatarId: id } }),
    db.cMoonEnemyReward.count({ where: { avatarId: id } }),
    db.cMoonEnemyCaptureReward.count({ where: { avatarId: id } }),
    db.cMoonPvpReward.count({ where: { avatarId: id } }),
    db.cMoonPrestigeRankOptionAvatar.count({ where: { avatarId: id } }),
    db.reOrbitRecyclonDonationReward.count({ where: { avatarId: id } }),
    db.rewardAvatar.count({ where: { avatarId: id } })
  ])

  const blockingCount =
    affinityLevelRewardCount + cMoonEnemyRewardCount + cMoonEnemyCaptureRewardCount +
    cMoonPvpRewardCount + cMoonPrestigeRankTierCount + recyclonDonationRewardCount + rewardAvatarCount

  if (blockingCount > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: `This avatar is still used as a reward in ${blockingCount} place${blockingCount === 1 ? '' : 's'}. Remove it from those rewards first.`
    })
  }

  // UserAvatar.avatar is onDelete: Cascade (see that model's own schema comment), so this one
  // statement already removes every owner's row atomically — no separate deleteMany needed (and
  // none wanted: a manual deleteMany followed by a separate delete call would leave a window where
  // ownership rows are gone but the Avatar row isn't yet, if the second call ever failed).
  await db.avatar.delete({ where: { id } })

  try { await unlink(path.join(path.resolve('public/avatars'), avatar.filename)) } catch {}

  await logAdminChange(db, { userId: me.id, area: 'Avatar', key: 'delete', prevValue: avatar.imagePath, newValue: null })

  return { ok: true }
})
