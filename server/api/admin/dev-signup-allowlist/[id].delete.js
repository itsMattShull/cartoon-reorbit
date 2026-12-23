import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const row = await db.devSignupAllowlist.findUnique({ where: { id } })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  await db.devSignupAllowlist.delete({ where: { id } })

  await logAdminChange(db, {
    userId: me.id, area: 'DevSignupAllowlist', key: `delete:${id}`,
    prevValue: { discordUsername: row.discordUsername }, newValue: null
  })

  return { ok: true }
})
