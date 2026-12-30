// server/api/admin/cmoon-rank-player.post.js — manually set one player's current cMoon rank
// (User.currentCMoonRankId) to any rank on their own cMoon's ladder, or clear it back to "no
// rank" — e.g. to correct a rank a bug or a missed recalculation left wrong, or to hand-place a
// player without waiting for their cMoonPoints to cross a threshold naturally.
//
// Deliberately touches ONLY currentCMoonRankId (plus the same cMoonRankRoleGrantedAt reset every
// other rank change already does — see grantCMoonRank in server/utils/achievements.js and
// recorrectUserRank in server/utils/cmoonRankRecalc.js), never cMoonPoints: this is a rank
// override, not a points edit, and the normal achievement-granting path only ever RAISES a
// player's rank (never lowers one — see grantCMoonRank's own sortOrder guard), so it can't
// silently undo a manual downgrade either.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { logAdminChange } from '@/server/utils/adminChangeLog'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : ''
  if (!userId) throw createError({ statusCode: 400, statusMessage: 'Missing userId' })

  const rankId = typeof body?.rankId === 'string' && body.rankId.trim() ? body.rankId.trim() : null

  const existing = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true, username: true, cMoonId: true,
      currentCMoonRank: { select: { id: true, name: true } }
    }
  })
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'User not found' })
  if (!existing.cMoonId) throw createError({ statusCode: 400, statusMessage: 'This player has not joined a cMoon' })

  let newRank = null
  if (rankId) {
    newRank = await db.cMoonRank.findUnique({ where: { id: rankId }, select: { id: true, name: true, cMoonId: true } })
    if (!newRank || newRank.cMoonId !== existing.cMoonId) {
      throw createError({ statusCode: 400, statusMessage: 'That rank does not belong to this player\'s cMoon' })
    }
  }

  const updated = await db.user.update({
    where: { id: userId },
    data: { currentCMoonRankId: newRank?.id || null, cMoonRankRoleGrantedAt: null },
    select: { currentCMoonRank: { select: { id: true, name: true, sortOrder: true } } }
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonRank',
    key: 'currentCMoonRankId',
    prevValue: existing.currentCMoonRank?.name ?? null,
    newValue: newRank?.name ?? null,
    targetUserId: existing.id,
    targetUsername: existing.username
  })

  return {
    id: existing.id,
    username: existing.username,
    currentCMoonRank: updated.currentCMoonRank
  }
})
