// server/api/admin/official-czone-background.post.js
//
// Sets the Official account's cZone background. Only zone 0's background
// changes here — the Official account's cZone is never edited through the
// normal Build mode (nobody logs in as it, see official-czone-background.get.js's
// own header comment), and zone 0's TOONS are always overridden at render time
// by the Henry Orbit's Recyclon derived view regardless of what's stored here
// (server/api/czone/[username].get.js), so only its background is meaningful
// to set from here. Mirrors prisma/SeedOfficialAccount.js's own buildCzone():
// both the legacy top-level CZone.background field and
// layoutData.zones[0].background are kept in sync to the same value.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const { backgroundId } = await readBody(event)
  if (typeof backgroundId !== 'string' || !backgroundId) {
    throw createError({ statusCode: 400, statusMessage: 'backgroundId is required' })
  }

  const bg = await db.background.findUnique({
    where: { id: backgroundId },
    select: { imagePath: true }
  })
  if (!bg) {
    throw createError({ statusCode: 400, statusMessage: 'Unknown background' })
  }

  const official = await db.user.findUnique({
    where: { username: getOfficialUsername() },
    select: { id: true, username: true }
  })
  if (!official) {
    throw createError({ statusCode: 404, statusMessage: 'Official account not found' })
  }

  const existing = await db.cZone.findUnique({ where: { userId: official.id } })

  let zones
  if (
    existing?.layoutData &&
    typeof existing.layoutData === 'object' &&
    Array.isArray(existing.layoutData.zones) &&
    existing.layoutData.zones.length
  ) {
    zones = existing.layoutData.zones.map((zone, i) =>
      i === 0 ? { ...zone, background: bg.imagePath } : zone
    )
  } else {
    zones = [{ background: bg.imagePath, toons: [] }]
  }

  const updated = await db.cZone.upsert({
    where: { userId: official.id },
    update: { layoutData: { zones }, background: bg.imagePath },
    create: { userId: official.id, layoutData: { zones }, background: bg.imagePath }
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'officialCzoneBackground',
    key: 'background',
    prevValue: existing?.background,
    newValue: updated.background,
    targetUserId: official.id,
    targetUsername: official.username
  })

  return { background: updated.background }
})
