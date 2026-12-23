import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { isDevSignupRestricted } from '@/server/utils/devSignupGate'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const rows = await db.devSignupAllowlist.findMany({ orderBy: { discordUsername: 'asc' } })
  return {
    // Whether the list is being enforced on the site the admin is looking at.
    enforced: isDevSignupRestricted(event),
    entries: rows.map(r => ({
      id: r.id,
      discordUsername: r.discordUsername,
      addedBy: r.addedBy,
      createdAt: r.createdAt
    }))
  }
})
