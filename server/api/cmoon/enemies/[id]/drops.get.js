// server/api/cmoon/enemies/[id]/drops.get.js
// Backs the player-facing "possible drops" modal on the enemy roster page
// (pages/cmoon-enemies.vue) — a read-only look at one member's two reward pools:
// CMoonEnemyReward (what a normal WIN can roll) and CMoonEnemyCaptureReward (what a successful
// "Throw Pokeball" CATCH_ATTEMPT can roll instead — see that model's own schema comment). Same
// "never reveal more than the ordinary popup roll would eventually offer" rule as enemies.get.js
// itself: a member this viewer hasn't unlocked yet 404s here exactly like it would for a
// nonexistent id, via the same isEnemyMemberLocked gate that endpoint already enforces.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { isEnemyMemberLocked } from '@/server/utils/cmoonEnemy'

const REWARD_INCLUDE = {
  ctoon: { select: { name: true, assetPath: true } },
  avatar: { select: { label: true, imagePath: true } },
  background: { select: { label: true, imagePath: true } },
  pack: { select: { name: true, imagePath: true } },
}

function mapReward(r) {
  const name = r.rewardType === 'CTOON' ? r.ctoon?.name
    : r.rewardType === 'AVATAR' ? r.avatar?.label
    : r.rewardType === 'PACK' ? r.pack?.name
    : r.rewardType === 'BACKGROUND' ? r.background?.label
    : null // POINTS has no catalog row to name — the modal just shows the quantity
  const imagePath = r.rewardType === 'CTOON' ? r.ctoon?.assetPath
    : r.rewardType === 'AVATAR' ? r.avatar?.imagePath
    : r.rewardType === 'PACK' ? r.pack?.imagePath
    : r.rewardType === 'BACKGROUND' ? r.background?.imagePath
    : null
  return {
    id: r.id,
    rewardType: r.rewardType,
    name,
    imagePath,
    dropChancePercent: r.dropChancePercent,
    quantity: r.quantity,
  }
}

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const id = event.context.params.id

  const member = await db.cMoonEnemyMember.findFirst({
    where: { id, active: true, faction: { active: true } },
    include: {
      rewards: { orderBy: { createdAt: 'asc' }, include: REWARD_INCLUDE },
      captureRewards: { orderBy: { createdAt: 'asc' }, include: REWARD_INCLUDE },
    },
  })
  if (!member) throw createError({ statusCode: 404, statusMessage: 'Enemy not found' })

  // Same two counts enemies.get.js computes for its own lock gate — this is the only other place
  // that needs them, and only for the one member being looked up.
  const [personalWinCount, personalSoloWinCount] = await Promise.all([
    db.cMoonEnemyBattle.count({ where: { userId, outcome: 'WIN' } }),
    db.cMoonEnemyBattle.count({ where: { userId, outcome: 'WIN', raidId: null } }),
  ])
  if (isEnemyMemberLocked(member, { personalWinCount, personalSoloWinCount })) {
    throw createError({ statusCode: 404, statusMessage: 'Enemy not found' })
  }

  return {
    id: member.id,
    name: member.name,
    imagePath: member.imagePath,
    cMoonPointsReward: member.cMoonPointsReward,
    winRewards: member.rewards.map(mapReward),
    captureRewards: member.captureRewards.map(mapReward),
  }
})
