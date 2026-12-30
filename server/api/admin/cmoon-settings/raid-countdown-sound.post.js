// server/api/admin/cmoon-settings/raid-countdown-sound.post.js
// Uploads (or replaces) the ONE site-wide "raid countdown starting" sound, played for every
// participant the instant a raid's join-window countdown transitions into the final "party's
// full — fight starts in Xs" grace period (see GlobalGameConfig.cMoonRaidCountdownStartSoundPath's
// own schema comment). Filed alongside capture-music.post.js rather than cmoon-settings.post.js
// itself: this is a file upload and that endpoint's body is plain JSON, same split reason as
// cmoon-pvp-settings/music.post.js. Same magic-byte-sniffed audio discipline as every other audio
// upload in this codebase.
import { defineEventHandler, readMultipartFormData, createError } from 'h3'
import { mkdir, writeFile, unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { assertInside } from '@/server/utils/imageUploadValidation'
import { sniffAudioType, audioExtFor, MAX_AUDIO_BYTES } from '@/server/utils/audioUploadValidation'
import { uploadDir, uploadFsPath, uploadPublicPath } from '@/server/utils/uploadStorage'

const FEATURE = 'cmoon-settings'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const parts = await readMultipartFormData(event)
  if (!parts?.length) throw createError({ statusCode: 400, statusMessage: 'No form data' })

  const filePart = parts.find(p => p.filename)
  if (!filePart) throw createError({ statusCode: 400, statusMessage: 'Audio file is required.' })
  if (filePart.data.length > MAX_AUDIO_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Audio must be 3MB or smaller' })
  }

  const sniffed = sniffAudioType(filePart.data)
  if (!sniffed) {
    throw createError({ statusCode: 400, statusMessage: 'Only MP3, OGG, or WAV audio is allowed' })
  }

  const dir = uploadDir(FEATURE)
  await mkdir(dir, { recursive: true })

  const filename = `cmoon-raid-countdown-start-sound-${Date.now()}${audioExtFor(sniffed)}`
  const outPath = assertInside(dir, uploadFsPath(FEATURE, filename))
  await writeFile(outPath, filePart.data)
  const newPath = uploadPublicPath(FEATURE, filename)

  const before = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  const updated = await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonRaidCountdownStartSoundPath: newPath },
    update: { cMoonRaidCountdownStartSoundPath: newPath },
  })

  const oldPath = before?.cMoonRaidCountdownStartSoundPath
  if (oldPath) {
    const oldFilename = oldPath.split('/').pop()
    if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }
  }

  try {
    await logAdminChange(db, {
      userId: me.id,
      area: 'GlobalGameConfig',
      key: 'cMoonRaidCountdownStartSoundPath',
      prevValue: oldPath ?? null,
      newValue: updated.cMoonRaidCountdownStartSoundPath,
    })
  } catch {}

  return { cMoonRaidCountdownStartSoundPath: updated.cMoonRaidCountdownStartSoundPath }
})
