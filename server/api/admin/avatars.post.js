// server/api/admin/avatars.post.js — upload a new restricted/exclusive avatar into the Avatar
// catalog, for use as a cMoon affinity level reward.
//
// Written directly into public/avatars (NOT the uploadStorage.js CDN-split convention used by
// Background/cMoon uploads) so it's served at the same `/avatars/<filename>` URL the existing
// free-for-all avatar files use — server/api/avatars.get.js and pages/settings.vue's
// <img :src="`/avatars/${img}`"> both assume every avatar lives under that one path. Validation
// mirrors server/api/admin/cmoons/[id]/image.post.js: content-length pre-check, magic-byte
// sniffing (never the client-declared mime type), re-encoded through sharp, server-generated
// filename only — see server/utils/avatarCatalogUpload.js for the shared pipeline.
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

  const labelPart = parts.find(p => p.name === 'label' && !p.filename)
  const label = labelPart ? Buffer.from(labelPart.data).toString('utf-8').trim().slice(0, 100) || null : null

  // Default off: an avatar created here behaves exactly as before this toggle existed (listed in
  // every existing reward picker). Checking it hides the new avatar from those pickers and makes
  // it selectable only as a ClaimCode reward (server/api/admin/list-avatars.get.js) — see
  // AvatarVisibility's own schema comment.
  const codeOnlyPart = parts.find(p => p.name === 'codeOnly' && !p.filename)
  const codeOnly = codeOnlyPart ? ['true', '1', 'on'].includes(Buffer.from(codeOnlyPart.data).toString('utf-8').trim().toLowerCase()) : false

  const { filename, imagePath, width, height, mimeType } = await processAvatarUpload(filePart, { filenamePrefix: 'affinity' })

  const created = await db.avatar.create({
    data: { label, filename, imagePath, width, height, mimeType, createdById: me.id, visibility: codeOnly ? 'CODE_ONLY' : 'NORMAL' },
  })

  await logAdminChange(db, { userId: me.id, area: 'Avatar', key: `create:${created.id}`, prevValue: null, newValue: { id: created.id, filename, visibility: created.visibility } })

  return { id: created.id, filename: created.filename, imagePath: created.imagePath, label: created.label, visibility: created.visibility }
})
