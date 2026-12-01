// server/api/admin/reorbit-toilet-background.get.js — the ReOrbit Toilet account's current cZone
// background plus the full background catalog, so the admin picker never has to be constrained by
// "ownership" the way a real player's own picker is (server/api/czone/backgrounds-available.get.js)
// — the Toilet account is a system account, not a player's own collection.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getToiletUsername } from '@/server/utils/toiletFlush'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const toiletUsername = getToiletUsername()
  const toilet = await db.user.findUnique({ where: { username: toiletUsername }, select: { id: true } })
  if (!toilet) throw createError({ statusCode: 400, statusMessage: `ReOrbit Toilet account not found: ${toiletUsername}` })

  const [czoneRow, backgrounds] = await Promise.all([
    db.cZone.findUnique({ where: { userId: toilet.id }, select: { background: true } }),
    db.background.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, label: true, imagePath: true } })
  ])

  return { background: czoneRow?.background || '', backgrounds }
})
