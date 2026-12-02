// server/api/admin/reorbit-recyclon-background.post.js — sets the ReOrbit Recyclon cZone's
// background (zone 0, the only zone this system account ever displays). Writes both the
// `layoutData.zones[0].background` field the public cZone reader actually uses AND the legacy
// top-level `CZone.background` column, same dual-write server/api/czone/save.post.js itself
// performs for every player's own cZone.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getRecyclonUsername } from '@/server/utils/recyclonRecycle'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const backgroundId = typeof body?.backgroundId === 'string' && body.backgroundId ? body.backgroundId : null
  if (!backgroundId) throw createError({ statusCode: 400, statusMessage: 'backgroundId is required' })

  const background = await db.background.findUnique({ where: { id: backgroundId }, select: { imagePath: true } })
  if (!background) throw createError({ statusCode: 404, statusMessage: 'Background not found' })

  const recyclonUsername = getRecyclonUsername()
  const recyclon = await db.user.findUnique({ where: { username: recyclonUsername }, select: { id: true } })
  if (!recyclon) throw createError({ statusCode: 400, statusMessage: `ReOrbit Recyclon account not found: ${recyclonUsername}` })

  const existing = await db.cZone.findUnique({ where: { userId: recyclon.id }, select: { layoutData: true, background: true } })
  const existingZones = (existing?.layoutData && typeof existing.layoutData === 'object' && Array.isArray(existing.layoutData.zones))
    ? existing.layoutData.zones
    : [{ background: '', toons: [] }]
  const zone0 = existingZones[0] || { background: '', toons: [] }
  const newZones = [{ background: background.imagePath, toons: zone0.toons || [] }, ...existingZones.slice(1)]

  await db.cZone.upsert({
    where: { userId: recyclon.id },
    create: { userId: recyclon.id, background: background.imagePath, layoutData: { zones: newZones } },
    update: { background: background.imagePath, layoutData: { zones: newZones } }
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'ReOrbitRecyclon',
    key: 'background',
    prevValue: existing?.background || null,
    newValue: background.imagePath
  })

  return { background: background.imagePath }
})
