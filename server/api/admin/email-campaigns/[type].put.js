// server/api/admin/email-campaigns/[type].put.js
// Saves one campaign's settings: on/off, timing, how long each code stays valid, and the rewards
// every one-off code awards.
import { defineEventHandler, readBody, getRouterParam, createError } from 'h3'
import { prisma } from '../../../prisma.js'
import { requireAdmin, assertSameOrigin } from '../../../utils/requireAdmin.js'
import { logAdminChange } from '../../../utils/adminChangeLog.js'
import { EMAIL_CAMPAIGN_TYPES, validateCampaignInput, summarizeRewards } from '../../../utils/emailCampaignRules.js'
import { saveCampaign, assertRewardsExist } from '../../../utils/emailCampaigns.js'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const type = getRouterParam(event, 'type')
  if (!EMAIL_CAMPAIGN_TYPES.includes(type)) throw createError({ statusCode: 404, statusMessage: 'Unknown email type.' })

  const input = validateCampaignInput(type, await readBody(event))
  await assertRewardsExist(prisma, input.rewards)

  const { before, after } = await saveCampaign(prisma, type, input)

  const brief = (c) => ({
    enabled: c.enabled, delayValue: c.delayValue, codeValidDays: c.codeValidDays, rewards: summarizeRewards(c.rewards) || 'none'
  })
  await logAdminChange(prisma, {
    userId: me.id,
    area: 'Admin:EmailCampaign',
    key: type,
    prevValue: brief(before),
    newValue: brief(after)
  })

  return { ok: true, enabled: after.enabled, enabledAt: after.enabledAt }
})
