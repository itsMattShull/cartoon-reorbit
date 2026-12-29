// server/api/admin/cmoon-pvp-settings/music.post.js
// Uploads (or replaces) the ONE site-wide default PvP battle-music track, played whenever a
// match's own resolved map (see resolveMapForPvp in server/utils/cmoonEnemyMap.js) has no
// CMoonEnemyMap.pvpMusicPath of its own — see GlobalGameConfig.cMoonPvpDefaultMusicPath's own
// schema comment. Filed alongside cmoon-pvp-settings.post.js rather than the general
// cmoon-settings/capture-music.post.js: this is PvP-specific, and cmoon-pvp-settings.post.js's
// own plain-JSON body can't carry a file upload, hence the separate multipart endpoint here, same
// split cmoon-settings.post.js/cmoon-settings/capture-music.post.js already use for an analogous
// reason. Same magic-byte-sniffed audio discipline as every other audio upload in this codebase.
import { defineEventHandler, readMultipartFormData, createError } from 'h3'
import { mkdir, writeFile, unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { invalidateGlobalConfigCache } from '@/server/utils/cmoon'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { assertInside } from '@/server/utils/imageUploadValidation'
import { sniffAudioType, audioExtFor, MAX_AUDIO_BYTES } from '@/server/utils/audioUploadValidation'
import { uploadDir, uploadFsPath, uploadPublicPath } from '@/server/utils/uploadStorage'

const FEATURE = 'cmoon-pvp-settings'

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

  const filename = `cmoon-pvp-default-music-${Date.now()}${audioExtFor(sniffed)}`
  const outPath = assertInside(dir, uploadFsPath(FEATURE, filename))
  await writeFile(outPath, filePart.data)
  const newPath = uploadPublicPath(FEATURE, filename)

  const before = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  const updated = await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonPvpDefaultMusicPath: newPath },
    update: { cMoonPvpDefaultMusicPath: newPath },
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
    newValue: updated.cMoonPvpDefaultMusicPath,
  })

  return { cMoonPvpDefaultMusicPath: updated.cMoonPvpDefaultMusicPath }
})
