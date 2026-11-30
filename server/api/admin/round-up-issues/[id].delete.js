// server/api/admin/round-up-issues/[id].delete.js
// Deleting an issue cascades its RoundUpPage/RoundUpTextBox rows in the DB (onDelete: Cascade),
// but image files on disk are never cleaned up by a DB cascade — fetched and unlinked here first,
// same reasoning as server/api/admin/encyclopedia-entries/[id].delete.js's own cleanup.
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
  const issue = await db.roundUpIssue.findUnique({ where: { id }, include: { pages: { select: { imagePath: true } } } })
  if (!issue) throw createError({ statusCode: 404, statusMessage: 'Round-Up issue not found' })

  await db.roundUpIssue.delete({ where: { id } })

  await logAdminChange(db, { userId: me.id, area: 'RoundUpIssue', key: `delete:${id}`, prevValue: { title: issue.title, slug: issue.slug }, newValue: null })

  for (const page of issue.pages) {
    const filename = page.imagePath?.split('/').pop()
    if (filename) { try { await unlink(uploadFsPath('reorbit-round-up', filename)) } catch {} }
  }

  return { ok: true }
})
