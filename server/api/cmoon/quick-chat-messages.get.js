// server/api/cmoon/quick-chat-messages.get.js
// Lists every admin-configured CMoonQuickChatMessage, for the quick-chat picker on the raid lobby/
// battle screen (pages/cmoon-raid/[id].vue). Any logged-in player — these are the canned lines
// everyone in a raid is meant to be able to fire off, nothing admin-only about reading the list.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const messages = await db.cMoonQuickChatMessage.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, text: true },
  })

  return { messages }
})
