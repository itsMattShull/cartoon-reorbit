// server/api/admin/cmoon-nav-center-image.post.js
// Uploads the cMoon nav page's (/cmoon-nav) center "orbit hub" image — see
// GlobalGameConfig.cMoonNavCenterImagePath's own schema comment. Stored and served as-is, same
// "never resized/re-encoded" stance as the site-wide logo upload (global-config/logo.post.js),
// so an admin-uploaded animated GIF stays animated; the nav page renders it into a sized box with
// object-fit: contain, so no natural-dimensions bookkeeping is needed here.
import { defineEventHandler, readMultipartFormData, createError } from 'h3'
import { mkdir, writeFile, unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { MAX_IMAGE_BYTES, sniffImageType } from '@/server/utils/imageUploadValidation'
import { uploadDir, uploadFsPath, uploadPublicPath } from '@/server/utils/uploadStorage'

const FEATURE = 'cmoon-nav'
const EXT_BY_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
}

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const parts = await readMultipartFormData(event)
  const imagePart = (parts || []).find(p => p.filename)
  if (!imagePart) throw createError({ statusCode: 400, statusMessage: 'Image required.' })
  if (imagePart.data.length > MAX_IMAGE_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Image must be 5MB or smaller.' })
  }

  // Sniffed from the actual bytes, never trusted from the client-declared type/filename.
  const sniffed = sniffImageType(imagePart.data)
  const ext = sniffed && EXT_BY_TYPE[sniffed]
  if (!ext) throw createError({ statusCode: 400, statusMessage: 'Only PNG, JPEG, GIF, or WebP images are allowed.' })

  const dir = uploadDir(FEATURE)
  await mkdir(dir, { recursive: true })

  const filename = `nav-center-${Date.now()}${ext}`
  await writeFile(uploadFsPath(FEATURE, filename), imagePart.data)
  const assetPath = uploadPublicPath(FEATURE, filename)

  const before = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonNavCenterImagePath: assetPath },
    update: { cMoonNavCenterImagePath: assetPath },
  })

  const oldPath = before?.cMoonNavCenterImagePath
  if (oldPath) {
    const oldFilename = oldPath.split('/').pop()
    if (oldFilename) { try { await unlink(uploadFsPath(FEATURE, oldFilename)) } catch {} }
  }

  await logAdminChange(db, {
    userId: me.id, area: 'GlobalGameConfig', key: 'cMoonNavCenterImagePath',
    prevValue: oldPath ?? null, newValue: assetPath,
  }).catch(() => {})

  return { cMoonNavCenterImagePath: assetPath }
})
