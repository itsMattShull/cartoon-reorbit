// server/api/admin/cmoon-quick-chat-messages.post.js — add one quick-chat line.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseQuickChatMessageBody, parseQuickChatCMoonIds } from '@/server/utils/cmoonQuickChat'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const parsed = parseQuickChatMessageBody(body, undefined)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }
  // Omitted (or explicitly null) on create (unlike PUT) means "unrestricted" — there's no existing
  // assignment to preserve yet.
  const cMoonIdsParsed = parseQuickChatCMoonIds(body?.cMoonIds == null ? [] : body.cMoonIds)
  if (!cMoonIdsParsed.ok) {
    throw createError({ statusCode: 400, statusMessage: cMoonIdsParsed.message })
  }
  const { cMoonIds } = cMoonIdsParsed
  if (cMoonIds.length) {
    const count = await db.cMoon.count({ where: { id: { in: cMoonIds } } })
    if (count !== cMoonIds.length) throw createError({ statusCode: 400, statusMessage: 'One or more cMoons do not exist' })
  }

  const created = await db.$transaction(async (tx) => {
    const row = await tx.cMoonQuickChatMessage.create({ data: parsed.data })
    if (cMoonIds.length) {
      await tx.cMoonQuickChatMessageCMoon.createMany({
        data: cMoonIds.map(cMoonId => ({ messageId: row.id, cMoonId })),
      })
    }
    return row
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonQuickChatMessage',
    key: `create:${created.id}`,
    prevValue: null,
    newValue: { ...parsed.data, cMoonIds },
  })

  return { id: created.id }
})
