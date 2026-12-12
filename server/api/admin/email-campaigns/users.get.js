// server/api/admin/email-campaigns/users.get.js
// Player search for Manage Emails' "send a test to a player" picker. Returns usernames only (never
// email addresses) and says which players can't be emailed and why.
import { defineEventHandler, getQuery } from 'h3'
import { prisma } from '../../../prisma.js'
import { requireAdmin } from '../../../utils/requireAdmin.js'
import { searchTestRecipients } from '../../../utils/emailCampaigns.js'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { q = '' } = getQuery(event)
  return { items: await searchTestRecipients(prisma, q) }
})
