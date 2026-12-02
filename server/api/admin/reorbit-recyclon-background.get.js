// server/api/admin/reorbit-recyclon-background.get.js — the ReOrbit Recyclon account's current
// cZone background plus the full background catalog, so the admin picker never has to be
// constrained by "ownership" the way a real player's own picker is
// (server/api/czone/backgrounds-available.get.js) — the Recyclon account is a system account,
// not a player's own collection.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getRecyclonUsername } from '@/server/utils/recyclonRecycle'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const recyclonUsername = getRecyclonUsername()
  const recyclon = await db.user.findUnique({ where: { username: recyclonUsername }, select: { id: true } })
  if (!recyclon) throw createError({ statusCode: 400, statusMessage: `ReOrbit Recyclon account not found: ${recyclonUsername}` })

  const [czoneRow, backgrounds] = await Promise.all([
    db.cZone.findUnique({ where: { userId: recyclon.id }, select: { background: true } }),
    db.background.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, label: true, imagePath: true } })
  ])

  return { background: czoneRow?.background || '', backgrounds }
})
