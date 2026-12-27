// server/api/admin/cmoon-nav-center-image.delete.js
// Clears cMoonNavCenterImagePath back to null, reverting the cMoon nav page's orbit center back
// to the site-wide topbar logo (see that column's own schema comment).
import { defineEventHandler } from 'h3'
import { unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { uploadFsPath } from '@/server/utils/uploadStorage'

const FEATURE = 'cmoon-nav'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const before = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonNavCenterImagePath: null },
    update: { cMoonNavCenterImagePath: null },
  })

  const oldPath = before?.cMoonNavCenterImagePath
  if (oldPath) {
    const oldFilename = oldPath.split('/').pop()
    if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }
  }

  await logAdminChange(db, {
    userId: me.id, area: 'GlobalGameConfig', key: 'cMoonNavCenterImagePath',
    prevValue: oldPath ?? null, newValue: null,
  }).catch(() => {})

  return { cMoonNavCenterImagePath: null }
})
