// server/api/admin/round-up-text-boxes/[id].delete.js
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const textBox = await db.roundUpTextBox.findUnique({ where: { id } })
  if (!textBox) throw createError({ statusCode: 404, statusMessage: 'Text box not found' })

  await db.roundUpTextBox.delete({ where: { id } })

  await logAdminChange(db, { userId: me.id, area: 'RoundUpTextBox', key: `delete:${id}`, prevValue: { pageId: textBox.pageId, text: textBox.text }, newValue: null })

  return { ok: true }
})
