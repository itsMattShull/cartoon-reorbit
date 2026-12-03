// server/api/admin/recyclon-donation-rewards/index.post.js — add ONE reward row for a ReOrbit
// Recyclon donation-milestone threshold. No uniqueness on `threshold`: adding a second (or third)
// row for the same threshold is how an admin stacks multiple rewards (e.g. a pack AND points) on
// one milestone — same shape as server/api/admin/daily-streak-rewards/index.post.js.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseRecyclonDonationRewardBody } from '@/server/utils/recyclonDonationReward'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const parsed = parseRecyclonDonationRewardBody(body)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }
  const { rewardType, ctoonId, packId, backgroundId, avatarId } = parsed.data

  if (rewardType === 'CTOON') {
    const found = await db.ctoon.count({ where: { id: ctoonId } })
    if (!found) throw createError({ statusCode: 404, statusMessage: 'Reward cToon not found' })
  } else if (rewardType === 'PACK') {
    const found = await db.pack.count({ where: { id: packId } })
    if (!found) throw createError({ statusCode: 404, statusMessage: 'Reward pack not found' })
  } else if (rewardType === 'BACKGROUND') {
    const found = await db.background.count({ where: { id: backgroundId } })
    if (!found) throw createError({ statusCode: 404, statusMessage: 'Reward background not found' })
  } else if (rewardType === 'AVATAR') {
    const found = await db.avatar.count({ where: { id: avatarId } })
    if (!found) throw createError({ statusCode: 404, statusMessage: 'Reward avatar not found' })
  }

  const created = await db.reOrbitRecyclonDonationReward.create({ data: parsed.data })

  await logAdminChange(db, {
    userId: me.id,
    area: 'ReOrbitRecyclonDonationReward',
    key: `create:${created.id}`,
    prevValue: null,
    newValue: parsed.data
  })

  return { id: created.id }
})
