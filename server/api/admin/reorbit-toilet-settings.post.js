// server/api/admin/reorbit-toilet-settings.post.js — dedicated config endpoint for the ReOrbit
// Toilet feature, kept separate from any general global-config endpoint, same "keep each feature
// area independently rip-out-able" rationale cmoon-pvp-settings.post.js's own header gives.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

const PER_DONATION_REWARD_TYPES = Object.freeze(['NONE', 'POINTS', 'CMOON_POINTS'])

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const existing = await db.reOrbitToiletConfig.findUnique({ where: { id: 'singleton' } })
  const data = {}

  if (body?.perDonationRewardType !== undefined) {
    const type = typeof body.perDonationRewardType === 'string' ? body.perDonationRewardType.trim() : ''
    if (!PER_DONATION_REWARD_TYPES.includes(type)) {
      throw createError({ statusCode: 400, statusMessage: `perDonationRewardType must be one of ${PER_DONATION_REWARD_TYPES.join(', ')}` })
    }
    data.perDonationRewardType = type
    // NONE carries no amount — clear it rather than leaving a stale value a later switch back
    // to POINTS/CMOON_POINTS would silently resurrect.
    if (type === 'NONE') data.perDonationRewardAmount = null
  }

  // The client's settings object always carries both fields together (AdminReOrbitToilet.vue's
  // saveSettings() POSTs `{...settings}` whole), so a switch to NONE arrives alongside whatever
  // amount was last typed into the now-hidden input. Skip the amount entirely once the effective
  // type (just set above, or the already-stored one) is NONE — otherwise this block would
  // immediately overwrite the `data.perDonationRewardAmount = null` the NONE branch above just set.
  const effectiveType = data.perDonationRewardType ?? existing?.perDonationRewardType ?? 'NONE'
  if (effectiveType !== 'NONE' && body?.perDonationRewardAmount !== undefined && body.perDonationRewardAmount !== null) {
    const amount = Number(body.perDonationRewardAmount)
    if (!Number.isInteger(amount) || amount < 1 || amount > 100000) {
      throw createError({ statusCode: 400, statusMessage: 'Per-donation reward amount must be a whole number between 1 and 100000' })
    }
    data.perDonationRewardAmount = amount
  }

  if (body?.plungeCooldownSeconds !== undefined) {
    const seconds = Number(body.plungeCooldownSeconds)
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
      throw createError({ statusCode: 400, statusMessage: 'Plunge cooldown must be a whole number of seconds between 0 and 86400' })
    }
    data.plungeCooldownSeconds = seconds
  }

  const updated = await db.reOrbitToiletConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', ...data },
    update: data
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'ReOrbitToilet',
    key: 'settings',
    prevValue: existing ? {
      perDonationRewardType: existing.perDonationRewardType,
      perDonationRewardAmount: existing.perDonationRewardAmount,
      plungeCooldownSeconds: existing.plungeCooldownSeconds
    } : null,
    newValue: {
      perDonationRewardType: updated.perDonationRewardType,
      perDonationRewardAmount: updated.perDonationRewardAmount,
      plungeCooldownSeconds: updated.plungeCooldownSeconds
    }
  })

  return {
    perDonationRewardType: updated.perDonationRewardType,
    perDonationRewardAmount: updated.perDonationRewardAmount,
    plungeCooldownSeconds: updated.plungeCooldownSeconds,
    flushSoundPath: updated.flushSoundPath || null
  }
})
