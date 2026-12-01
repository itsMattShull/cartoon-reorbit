// Clears the configured flush sound effect, deleting the file on disk so it doesn't linger as an
// orphan once nothing references it.
import { defineEventHandler } from 'h3'
import { unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { uploadFsPath } from '@/server/utils/uploadStorage'

const FEATURE = 'reorbit-toilet'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const existing = await db.reOrbitToiletConfig.findUnique({ where: { id: 'singleton' } })
  if (!existing?.flushSoundPath) return { ok: true }

  await db.reOrbitToiletConfig.update({ where: { id: 'singleton' }, data: { flushSoundPath: null } })

  const oldFilename = existing.flushSoundPath.split('/').pop()
  if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitToilet', key: 'flushSound', prevValue: existing.flushSoundPath, newValue: null })

  return { ok: true }
})
