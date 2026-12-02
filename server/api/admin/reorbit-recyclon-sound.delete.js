// Clears the configured recycle sound effect, deleting the file on disk so it doesn't linger as an
// orphan once nothing references it.
import { defineEventHandler } from 'h3'
import { unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { uploadFsPath } from '@/server/utils/uploadStorage'

const FEATURE = 'reorbit-recyclon'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const existing = await db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })
  if (!existing?.recycleSoundPath) return { ok: true }

  await db.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { recycleSoundPath: null } })

  const oldFilename = existing.recycleSoundPath.split('/').pop()
  if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitRecyclon', key: 'recycleSound', prevValue: existing.recycleSoundPath, newValue: null })

  return { ok: true }
})
