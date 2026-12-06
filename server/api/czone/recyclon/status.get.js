// server/api/czone/recyclon/status.get.js
//
// Player-facing "what do I get for recycling, and how much have I recycled" view — the data
// recycle.post.js already computes and grants on every recycle, but never surfaces back to the
// client beyond a bare "Recycled!" toast. Read-only; no CSRF guard needed (GET, no state change).
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { resolveMilestoneProgress, DEFAULT_RECYCLON_CIRCULATION_FLOOR } from '@/server/utils/recyclonRecycle'

const HISTORY_LIMIT = 50

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const userId = me?.id
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const [config, donationRewardRows, donationCount, history] = await Promise.all([
    db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } }),
    db.reOrbitRecyclonDonationReward.findMany({
      orderBy: [{ threshold: 'asc' }, { createdAt: 'asc' }],
      include: {
        // isOgGtoon/gtoonValue/gtoonColor/gtoonCardStyle so CtoonImage's OG gToon card renders
        // correctly here too (its `isOg` check needs ctoon.isOgGtoon, not just assetPath).
        ctoon: { select: { id: true, name: true, assetPath: true, isOgGtoon: true, gtoonValue: true, gtoonColor: true, gtoonCardStyle: true } },
        pack: { select: { id: true, name: true, imagePath: true } },
        background: { select: { id: true, label: true, imagePath: true } },
        avatar: { select: { id: true, label: true, imagePath: true } }
      }
    }),
    db.recyclonRecycle.count({ where: { userId } }),
    db.recyclonRecycle.findMany({
      where: { userId },
      orderBy: { recycledAt: 'desc' },
      take: HISTORY_LIMIT,
      select: {
        id: true,
        mintNumber: true,
        recycledAt: true,
        ctoon: { select: { id: true, name: true, assetPath: true, isOgGtoon: true, gtoonValue: true, gtoonColor: true, gtoonCardStyle: true } }
      }
    })
  ])

  // One row per distinct threshold, each carrying every reward row configured at that threshold
  // (mirrors resolveDonationMilestones' "multiple rows may share a threshold" shape) plus this
  // user's own progress toward it — display only, see resolveMilestoneProgress's own comment.
  const byThreshold = new Map()
  for (const row of donationRewardRows) {
    const list = byThreshold.get(row.threshold) || []
    list.push(row)
    byThreshold.set(row.threshold, list)
  }
  const milestones = [...byThreshold.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([threshold, rewards]) => ({
      threshold,
      rewards,
      ...resolveMilestoneProgress(donationCount, threshold)
    }))

  const perDonationReward =
    config?.perDonationRewardType && config.perDonationRewardType !== 'NONE' && (config.perDonationRewardAmount || 0) > 0
      ? { type: config.perDonationRewardType, amount: config.perDonationRewardAmount }
      : null

  return {
    donationCount,
    perDonationReward,
    milestones,
    history,
    circulationFloor: config?.circulationFloor ?? DEFAULT_RECYCLON_CIRCULATION_FLOOR
  }
})
