// server/api/admin/reorbit-toilet-background.post.js — sets the ReOrbit Toilet cZone's
// background (zone 0, the only zone this system account ever displays). Writes both the
// `layoutData.zones[0].background` field the public cZone reader actually uses AND the legacy
// top-level `CZone.background` column, same dual-write server/api/czone/save.post.js itself
// performs for every player's own cZone.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getToiletUsername } from '@/server/utils/toiletFlush'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const backgroundId = typeof body?.backgroundId === 'string' && body.backgroundId ? body.backgroundId : null
  if (!backgroundId) throw createError({ statusCode: 400, statusMessage: 'backgroundId is required' })

  const background = await db.background.findUnique({ where: { id: backgroundId }, select: { imagePath: true } })
  if (!background) throw createError({ statusCode: 404, statusMessage: 'Background not found' })

  const toiletUsername = getToiletUsername()
  const toilet = await db.user.findUnique({ where: { username: toiletUsername }, select: { id: true } })
  if (!toilet) throw createError({ statusCode: 400, statusMessage: `ReOrbit Toilet account not found: ${toiletUsername}` })

  const existing = await db.cZone.findUnique({ where: { userId: toilet.id }, select: { layoutData: true, background: true } })
  const existingZones = (existing?.layoutData && typeof existing.layoutData === 'object' && Array.isArray(existing.layoutData.zones))
    ? existing.layoutData.zones
    : [{ background: '', toons: [] }]
  const zone0 = existingZones[0] || { background: '', toons: [] }
  const newZones = [{ background: background.imagePath, toons: zone0.toons || [] }, ...existingZones.slice(1)]

  await db.cZone.upsert({
    where: { userId: toilet.id },
    create: { userId: toilet.id, background: background.imagePath, layoutData: { zones: newZones } },
    update: { background: background.imagePath, layoutData: { zones: newZones } }
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'ReOrbitToilet',
    key: 'background',
    prevValue: existing?.background || null,
    newValue: background.imagePath
  })

  return { background: background.imagePath }
})
