// server/api/admin/email-campaigns/index.get.js
// Manage Emails: the three campaigns' settings, how many players are due each right now, and whether
// SMTP is ready. Stats and the recent-emails list come from ./stats.get.js.
import { defineEventHandler } from 'h3'
import { prisma } from '../../../prisma.js'
import { requireAdmin } from '../../../utils/requireAdmin.js'
import { getSmtpConfig, dailyEmailLimit } from '../../../utils/mailer.js'
import { EMAIL_CAMPAIGN_TYPES, CAMPAIGN_META } from '../../../utils/emailCampaignRules.js'
import { getCampaigns, countDue, countSentLast24h, assertRewardsExist } from '../../../utils/emailCampaigns.js'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const smtp = getSmtpConfig()
  const now = new Date()
  const campaigns = await getCampaigns(prisma)

  const list = await Promise.all(EMAIL_CAMPAIGN_TYPES.map(async (type) => {
    const c = campaigns[type]
    const m = CAMPAIGN_META[type]
    let rewardsProblem = null
    try { await assertRewardsExist(prisma, c.rewards) } catch (e) { rewardsProblem = e?.statusMessage || e?.message }
    return {
      type,
      label: m.label,
      blurb: m.blurb,
      delayUnit: m.delayUnit,
      delayLabel: m.delayLabel,
      delayMin: m.delayMin,
      delayMax: m.delayMax,
      discordCta: m.discordCta,
      enabled: c.enabled,
      enabledAt: c.enabledAt,
      delayValue: c.delayValue,
      codeValidDays: c.codeValidDays,
      rewards: c.rewards,
      rewardsProblem,
      dueNow: await countDue(prisma, type, c, now)
    }
  }))

  return {
    smtp: { configured: smtp.configured, host: smtp.host, from: smtp.fromEmail || null },
    discordInviteConfigured: Boolean((process.env.DISCORD_INVITE || '').trim()),
    dailyLimit: dailyEmailLimit(),
    sentLast24h: await countSentLast24h(prisma, now),
    campaigns: list
  }
})
