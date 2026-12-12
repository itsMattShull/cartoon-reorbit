// server/api/admin/email-campaigns/queue.get.js
// Manage Emails: the held / waiting queue. Why isn't an email out yet (paused, daily limit, missing
// rewards, retrying, failed), and who is waiting. Read-only.
import { defineEventHandler } from 'h3'
import { prisma } from '../../../prisma.js'
import { requireAdmin } from '../../../utils/requireAdmin.js'
import { getEmailQueue } from '../../../utils/emailCampaigns.js'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  return getEmailQueue(prisma)
})
