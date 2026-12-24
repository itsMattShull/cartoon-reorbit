import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { normalizeDiscordUsername } from '@/server/utils/devSignupGate'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const discordUsername = normalizeDiscordUsername(body?.discordUsername)
  if (!discordUsername) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a Discord username: 2-32 letters, numbers, underscores or periods'
    })
  }

  let created
  try {
    created = await db.devSignupAllowlist.create({ data: { discordUsername, addedBy: me.username } })
  } catch (err) {
    if (err?.code === 'P2002') {
      throw createError({ statusCode: 409, statusMessage: 'That username is already on the list' })
    }
    throw err
  }

  await logAdminChange(db, {
    userId: me.id, area: 'DevSignupAllowlist', key: `create:${created.id}`,
    prevValue: null, newValue: { discordUsername }
  })

  return { id: created.id, discordUsername }
})
