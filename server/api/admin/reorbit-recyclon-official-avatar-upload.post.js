// server/api/admin/reorbit-recyclon-official-avatar-upload.post.js
//
// Uploads a brand-new custom avatar reserved exclusively for the Official account — mirrors
// server/api/admin/backgrounds.post.js's OFFICIAL_ONLY path exactly, applied to the Avatar
// catalog instead of Background: create the catalog row as OFFICIAL_ONLY (never listed in any
// other picker — see AvatarVisibility's schema comment), auto-grant ownership so the row is
// actually equippable, then set it as Official's current avatar right away so the upload takes
// effect without a separate "choose existing" step.
import { defineEventHandler, readMultipartFormData, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getOfficialUsername, grantAvatarToOfficialAccount } from '@/server/utils/systemAccounts'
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

  const labelPart = parts.find(p => p.name === 'label' && !p.filename)
  const label = labelPart ? Buffer.from(labelPart.data).toString('utf-8').trim().slice(0, 100) || null : null

  const official = await db.user.findUnique({ where: { username: getOfficialUsername() }, select: { id: true, avatar: true } })
  if (!official) throw createError({ statusCode: 400, statusMessage: 'Official account not found' })

  const { filename, imagePath, width, height, mimeType } = await processAvatarUpload(filePart, { filenamePrefix: 'official' })

  const created = await db.avatar.create({
    data: { label, filename, imagePath, width, height, mimeType, createdById: me.id, visibility: 'OFFICIAL_ONLY' },
  })

  await grantAvatarToOfficialAccount(db, created.id)

  const prevAvatar = official.avatar
  await db.user.update({ where: { id: official.id }, data: { avatar: filename } })

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitRecyclon', key: 'officialAvatar', prevValue: prevAvatar, newValue: filename })

  return { avatar: filename, imagePath, label }
})
