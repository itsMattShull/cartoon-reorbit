// server/utils/avatarCatalogUpload.js
//
// Shared image pipeline for writing a new file into the restricted Avatar catalog — extracted
// out of server/api/admin/avatars.post.js (the original caller) so server/api/admin/
// reorbit-recyclon-official-avatar-upload.post.js can reuse the exact same validation/resize
// logic instead of re-deriving it. Only the processing is shared; each caller still does its own
// db.avatar.create (they differ in createdById handling, visibility, and what else happens after).
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { createError } from 'h3'
import { MAX_IMAGE_BYTES, sniffImageType } from '@/server/utils/imageUploadValidation'

// Square icon, matches how avatars render everywhere they're used (cMoon top-members list,
// settings picker, etc.) — re-encoding to a fixed size means any reasonably-sized source works.
export const AVATAR_OUTPUT_SIZE = 256
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const MAX_AVATAR_UPLOAD_BYTES = MAX_IMAGE_BYTES + 64 * 1024

/**
 * Validates and re-encodes an uploaded avatar image, writes it into public/avatars (the same
 * directory the free-for-all avatar files live in — see avatars.post.js's own header comment for
 * why), and returns the row-ready fields. Throws an h3 createError on any validation failure.
 *
 * `filenamePrefix` lets each caller keep its own on-disk naming convention (purely cosmetic,
 * never trusted for anything) while still sharing the actual processing.
 */
export async function processAvatarUpload(filePart, { filenamePrefix = 'avatar' } = {}) {
  if (!filePart) throw createError({ statusCode: 400, statusMessage: 'Image file is required.' })
  if (filePart.data.length > MAX_IMAGE_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Image must be 5MB or smaller' })
  }

  const sniffed = sniffImageType(filePart.data)
  if (!sniffed || !ALLOWED_TYPES.includes(sniffed)) {
    throw createError({ statusCode: 400, statusMessage: 'Only PNG, JPEG, or WebP images are allowed' })
  }

  let output
  try {
    output = await sharp(filePart.data, { limitInputPixels: 40_000_000 })
      .timeout({ seconds: 15 })
      .resize({ width: AVATAR_OUTPUT_SIZE, height: AVATAR_OUTPUT_SIZE, fit: 'cover', position: 'attention' })
      .png()
      .toBuffer()
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Could not process that image' })
  }

  const dir = path.resolve('public/avatars')
  await mkdir(dir, { recursive: true })

  // Server-generated name only — never the client's filename or extension.
  const filename = `${filenamePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`
  await writeFile(path.join(dir, filename), output)

  return { filename, imagePath: `/avatars/${filename}`, width: AVATAR_OUTPUT_SIZE, height: AVATAR_OUTPUT_SIZE, mimeType: 'image/png' }
}
