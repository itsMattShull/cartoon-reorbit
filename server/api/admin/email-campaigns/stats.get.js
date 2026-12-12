// server/api/admin/email-campaigns/stats.get.js
// Manage Emails stats: per-campaign and total counts, plus the most recent emails (optionally one
// campaign: ?type=WELCOME) with their Sent / Opened / Redeemed status.
import { defineEventHandler, getQuery } from 'h3'
import { prisma } from '../../../prisma.js'
import { requireAdmin } from '../../../utils/requireAdmin.js'
import { EMAIL_CAMPAIGN_TYPES } from '../../../utils/emailCampaignRules.js'
import { getEmailStats, getRecentEmails } from '../../../utils/emailCampaigns.js'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const type = EMAIL_CAMPAIGN_TYPES.includes(q.type) ? q.type : null
  const limit = parseInt(q.limit || '50', 10) || 50
  const [stats, recent] = await Promise.all([getEmailStats(prisma), getRecentEmails(prisma, { type, limit })])
  return { ...stats, recent }
})
