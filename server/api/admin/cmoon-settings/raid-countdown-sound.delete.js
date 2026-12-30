// server/api/admin/cmoon-settings/raid-countdown-sound.delete.js
// Clears cMoonRaidCountdownStartSoundPath back to null — no sound plays at the full-party grace
// countdown any more. Mirrors capture-music.delete.js's own shape for the same singleton-field
// reason.
import { defineEventHandler } from 'h3'
import { unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { uploadFsPath } from '@/server/utils/uploadStorage'

const FEATURE = 'cmoon-settings'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const before = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonRaidCountdownStartSoundPath: null },
    update: { cMoonRaidCountdownStartSoundPath: null },
  })

  const oldPath = before?.cMoonRaidCountdownStartSoundPath
  if (oldPath) {
    const oldFilename = oldPath.split('/').pop()
    if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'GlobalGameConfig',
    key: 'cMoonRaidCountdownStartSoundPath',
    prevValue: oldPath ?? null,
    newValue: null,
  })

  return { cMoonRaidCountdownStartSoundPath: null }
})
