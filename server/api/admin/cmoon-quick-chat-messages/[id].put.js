// server/api/admin/cmoon-quick-chat-messages/[id].put.js — edit a quick-chat line's text/order.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseQuickChatMessageBody } from '@/server/utils/cmoonQuickChat'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const message = await db.cMoonQuickChatMessage.findUnique({ where: { id } })
  if (!message) throw createError({ statusCode: 404, statusMessage: 'Quick-chat message not found' })

  const body = await readBody(event)
  const parsed = parseQuickChatMessageBody(body, message)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  await db.cMoonQuickChatMessage.update({ where: { id }, data: parsed.data })

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonQuickChatMessage',
    key: `update:${id}`,
    prevValue: { text: message.text, sortOrder: message.sortOrder },
    newValue: parsed.data,
  })

  return { ok: true }
})
