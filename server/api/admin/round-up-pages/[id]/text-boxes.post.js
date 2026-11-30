// server/api/admin/round-up-pages/[id]/text-boxes.post.js
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseTextBoxBody } from '@/server/utils/roundUp'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const pageId = event.context.params?.id
  const page = await db.roundUpPage.findUnique({ where: { id: pageId } })
  if (!page) throw createError({ statusCode: 404, statusMessage: 'Round-Up page not found' })

  const body = await readBody(event)
  const parsed = parseTextBoxBody(body, undefined)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  const maxSortOrder = await db.roundUpTextBox.aggregate({ where: { pageId }, _max: { sortOrder: true } })
  const sortOrder = body?.sortOrder === undefined ? (maxSortOrder._max.sortOrder ?? -1) + 1 : parsed.data.sortOrder

  const textBox = await db.roundUpTextBox.create({ data: { ...parsed.data, sortOrder, pageId } })

  await logAdminChange(db, { userId: me.id, area: 'RoundUpTextBox', key: `create:${textBox.id}`, prevValue: null, newValue: { id: textBox.id, pageId } })

  return textBox
})
