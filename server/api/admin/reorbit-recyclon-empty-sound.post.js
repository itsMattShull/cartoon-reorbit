// Uploads the sound effect played client-side for whichever player just pressed Empty — purely
// cosmetic, same magic-byte validation and dedicated-endpoint shape as reorbit-recyclon-sound.post.js
// (the Recycle sound) and every other audio upload in this admin console (e.g.
// server/api/admin/myorbit-rooms/[id]/sound.post.js).
import { defineEventHandler, readMultipartFormData, createError } from 'h3'
import { mkdir, writeFile, unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { assertInside } from '@/server/utils/imageUploadValidation'
import { sniffAudioType, audioExtFor, MAX_AUDIO_BYTES } from '@/server/utils/audioUploadValidation'
import { uploadDir, uploadFsPath, uploadPublicPath } from '@/server/utils/uploadStorage'

const FEATURE = 'reorbit-recyclon'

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

  const filename = `reorbit-recyclon-empty-sound-${Date.now()}${audioExtFor(sniffed)}`
  const outPath = assertInside(dir, uploadFsPath(FEATURE, filename))
  await writeFile(outPath, filePart.data)
  const newPath = uploadPublicPath(FEATURE, filename)

  const existing = await db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })
  const oldPath = existing?.emptySoundPath || null
  await db.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', emptySoundPath: newPath },
    update: { emptySoundPath: newPath }
  })

  if (oldPath) {
    const oldFilename = oldPath.split('/').pop()
    if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }
  }

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitRecyclon', key: 'emptySound', prevValue: oldPath, newValue: newPath })

  return { emptySoundPath: newPath }
})
