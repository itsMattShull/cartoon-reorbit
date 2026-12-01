// server/api/admin/round-up-issues/[id]/pages.post.js
// Adds a new page to an issue: a RoundUpPage row and its image in one request — a page can't
// exist without an image, unlike an EncyclopediaEntry's optional heroImagePath. Free-form, not a
// banner: any image, any aspect ratio, shown in full at full page width on the issue's own page
// (see pages/reorbit-round-up/[slug].vue's own CSS comment) rather than cropped/warped into a
// fixed shape — same `fit: 'inside'` + `withoutEnlargement` reasoning as the Encyclopedia hero
// upload (server/api/admin/encyclopedia-entries/[id]/image.post.js), just with a taller cap since
// these are meant to scroll top-to-bottom as a newsletter page rather than sit in a fixed hero box.
import { defineEventHandler, readMultipartFormData, getRequestHeader, createError } from 'h3'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { MAX_IMAGE_BYTES, sniffImageType, resizeAnimatedGif } from '@/server/utils/imageUploadValidation'
import { uploadDir, uploadFsPath, uploadPublicPath } from '@/server/utils/uploadStorage'

const FEATURE = 'reorbit-round-up'
const PAGE_MAX_WIDTH = 2000
const PAGE_MAX_HEIGHT = 4000
const GIF_MAX_FRAMES = 200
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/gif']
const MAX_UPLOAD_BYTES = MAX_IMAGE_BYTES + 64 * 1024

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const issueId = event.context.params?.id
  const issue = await db.roundUpIssue.findUnique({ where: { id: issueId } })
  if (!issue) throw createError({ statusCode: 404, statusMessage: 'Round-Up issue not found' })

  const contentLength = Number(getRequestHeader(event, 'content-length') || 0)
  if (contentLength > MAX_UPLOAD_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Image must be 5MB or smaller' })
  }

  const parts = await readMultipartFormData(event)
  if (!parts?.length) throw createError({ statusCode: 400, statusMessage: 'No form data' })

  const filePart = parts.find(p => p.filename)
  if (!filePart) throw createError({ statusCode: 400, statusMessage: 'Image file is required.' })
  if (filePart.data.length > MAX_IMAGE_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Image must be 5MB or smaller' })
  }

  const sniffed = sniffImageType(filePart.data)
  if (!sniffed || !ALLOWED_TYPES.includes(sniffed)) {
    throw createError({ statusCode: 400, statusMessage: 'Only JPG, PNG, or GIF images are allowed' })
  }

  const isGif = sniffed === 'image/gif'
  let output
  try {
    output = isGif
      ? await resizeAnimatedGif(filePart.data, PAGE_MAX_WIDTH, PAGE_MAX_HEIGHT, { fit: 'inside', withoutEnlargement: true, maxFrames: GIF_MAX_FRAMES })
      : await sharp(filePart.data, { limitInputPixels: 40_000_000 })
          .timeout({ seconds: 15 })
          .resize({ width: PAGE_MAX_WIDTH, height: PAGE_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 85 })
          .toBuffer()
  } catch (err) {
    const message = /too many frames/.test(err?.message || '') ? err.message : 'Could not process that image'
    throw createError({ statusCode: 400, statusMessage: message })
  }

  const dir = uploadDir(FEATURE)
  await mkdir(dir, { recursive: true })

  const filename = `reorbit-round-up-${randomUUID()}.${isGif ? 'gif' : 'webp'}`
  await writeFile(uploadFsPath(FEATURE, filename), output)
  const imagePath = uploadPublicPath(FEATURE, filename)

  const maxSortOrder = await db.roundUpPage.aggregate({ where: { issueId }, _max: { sortOrder: true } })
  const sortOrder = (maxSortOrder._max.sortOrder ?? -1) + 1

  const page = await db.roundUpPage.create({ data: { issueId, imagePath, sortOrder } })

  await logAdminChange(db, { userId: me.id, area: 'RoundUpPage', key: `create:${page.id}`, prevValue: null, newValue: { id: page.id, issueId, imagePath } })

  return page
})
