// server/api/admin/avatar-catalog/index.post.js — create a new Avatar catalog row from the
// standalone "Upload Avatar" admin tool, with a 3-way visibility choice (public / prize-only /
// code-only), mirroring server/api/admin/backgrounds.post.js's visibility mapping. Reuses the
// same image pipeline as server/api/admin/avatars.post.js (the cMoons page's own upload form,
// left untouched) via processAvatarUpload — this is a separate endpoint so that tool's upload UI
// and permissions are never affected by this one.
import { defineEventHandler, readMultipartFormData, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { processAvatarUpload, MAX_AVATAR_UPLOAD_BYTES } from '@/server/utils/avatarCatalogUpload'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const contentLength = Number(getRequestHeader(event, 'content-length') || 0)
  if (contentLength > MAX_AVATAR_UPLOAD_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Image must be 5MB or smaller' })
  }

  const parts = await readMultipartFormData(event)
  if (!parts?.length) throw createError({ statusCode: 400, statusMessage: 'No form data' })

  const filePart = parts.find(p => p.filename)

  const fieldText = (name) => {
    const part = parts.find(p => p.name === name && !p.filename)
    return part ? Buffer.from(part.data).toString('utf-8').trim() : ''
  }

  const label = fieldText('label').slice(0, 100) || null

  const visibilityRaw = fieldText('visibility').toLowerCase() || 'public'
  const VISIBILITY_MAP = { 'public': 'PUBLIC', 'code-only': 'CODE_ONLY', 'prize-only': 'NORMAL' }
  const visibility = VISIBILITY_MAP[visibilityRaw]
  if (!visibility) throw createError({ statusCode: 400, statusMessage: 'Invalid visibility' })

  const { filename, imagePath, width, height, mimeType } = await processAvatarUpload(filePart, { filenamePrefix: 'catalog' })

  const created = await db.avatar.create({
    data: { label, filename, imagePath, width, height, mimeType, createdById: me.id, visibility }
  })

  await logAdminChange(db, { userId: me.id, area: 'Avatar', key: `create:${created.id}`, prevValue: null, newValue: { id: created.id, filename, visibility: created.visibility } })

  return created
})
