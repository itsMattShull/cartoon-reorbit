// server/api/admin/round-up-pages/[id].delete.js
// Text boxes cascade in the DB (onDelete: Cascade); the page's own image file does not, and is
// unlinked here — same convention as the issue-level delete endpoint's own cleanup.
import { defineEventHandler, createError } from 'h3'
import { unlink } from 'node:fs/promises'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { uploadFsPath } from '@/server/utils/uploadStorage'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const page = await db.roundUpPage.findUnique({ where: { id } })
  if (!page) throw createError({ statusCode: 404, statusMessage: 'Round-Up page not found' })

  await db.roundUpPage.delete({ where: { id } })

  await logAdminChange(db, { userId: me.id, area: 'RoundUpPage', key: `delete:${id}`, prevValue: { issueId: page.issueId, imagePath: page.imagePath }, newValue: null })

  const filename = page.imagePath?.split('/').pop()
  if (filename) { try { await unlink(uploadFsPath('reorbit-round-up', filename)) } catch {} }

  return { ok: true }
})
