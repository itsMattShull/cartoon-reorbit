// server/api/admin/cmoon-pvp-settings/music.delete.js
// Clears cMoonPvpDefaultMusicPath back to null — a PvP match whose resolved map has no
// pvpMusicPath of its own then plays no music at all. Mirrors
// cmoon-settings/capture-music.delete.js's own shape for the same singleton-field reason.
import { defineEventHandler } from 'h3'
import { unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { invalidateGlobalConfigCache } from '@/server/utils/cmoon'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { uploadFsPath } from '@/server/utils/uploadStorage'

const FEATURE = 'cmoon-pvp-settings'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const before = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonPvpDefaultMusicPath: null },
    update: { cMoonPvpDefaultMusicPath: null },
  })
  invalidateGlobalConfigCache()

  const oldPath = before?.cMoonPvpDefaultMusicPath
  if (oldPath) {
    const oldFilename = oldPath.split('/').pop()
    if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'cMoonPvp',
    key: 'cMoonPvpDefaultMusicPath',
    prevValue: oldPath ?? null,
    newValue: null,
  })

  return { cMoonPvpDefaultMusicPath: null }
})
