// server/api/admin/cmoon-quick-chat-messages.post.js — add one quick-chat line.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseQuickChatMessageBody } from '@/server/utils/cmoonQuickChat'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const parsed = parseQuickChatMessageBody(body, undefined)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  const created = await db.cMoonQuickChatMessage.create({ data: parsed.data })

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonQuickChatMessage',
    key: `create:${created.id}`,
    prevValue: null,
    newValue: parsed.data,
  })

  return { id: created.id }
})
