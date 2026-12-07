// server/api/admin/reorbit-recyclon-settings.post.js — dedicated config endpoint for the Henry
// Orbit's Recyclon feature, kept separate from any general global-config endpoint, same "keep
// each feature area independently rip-out-able" rationale cmoon-pvp-settings.post.js's own
// header gives.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

const PER_DONATION_REWARD_TYPES = Object.freeze(['NONE', 'POINTS', 'CMOON_POINTS'])

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const existing = await db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } })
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

  // The client's settings object always carries both fields together (AdminReOrbitRecyclon.vue's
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

  if (body?.emptyCooldownSeconds !== undefined) {
    const seconds = Number(body.emptyCooldownSeconds)
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
      throw createError({ statusCode: 400, statusMessage: 'Empty cooldown must be a whole number of seconds between 0 and 86400' })
    }
    data.emptyCooldownSeconds = seconds
  }

  // How many copies of a cToon must remain in circulation before it stops being recycle-eligible
  // (server/utils/recyclonRecycle.js's isRecycleEligible) — see that column's own schema comment.
  // Bounded 0-1000000, the same "big number but sane" range this codebase already uses for
  // similar admin-tunable thresholds (e.g. cmoon-settings.post.js's points milestone interval).
  if (body?.circulationFloor !== undefined) {
    const floor = Number(body.circulationFloor)
    if (!Number.isInteger(floor) || floor < 0 || floor > 1000000) {
      throw createError({ statusCode: 400, statusMessage: 'Circulation floor must be a whole number between 0 and 1000000' })
    }
    data.circulationFloor = floor
  }

  // Whether cMoon points earned from recycling count toward cMoon Prestige eligibility (they
  // always count toward the normal cMoon rank/score either way) — see cmoonPrestige.js's own
  // getPrestigeEligiblePoints comment.
  if (body?.recyclonCMoonPointsCountTowardPrestige !== undefined) {
    data.recyclonCMoonPointsCountTowardPrestige = !!body.recyclonCMoonPointsCountTowardPrestige
  }

  const updated = await db.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', ...data },
    update: data
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'ReOrbitRecyclon',
    key: 'settings',
    prevValue: existing ? {
      perDonationRewardType: existing.perDonationRewardType,
      perDonationRewardAmount: existing.perDonationRewardAmount,
      emptyCooldownSeconds: existing.emptyCooldownSeconds,
      circulationFloor: existing.circulationFloor,
      recyclonCMoonPointsCountTowardPrestige: existing.recyclonCMoonPointsCountTowardPrestige
    } : null,
    newValue: {
      perDonationRewardType: updated.perDonationRewardType,
      perDonationRewardAmount: updated.perDonationRewardAmount,
      emptyCooldownSeconds: updated.emptyCooldownSeconds,
      circulationFloor: updated.circulationFloor,
      recyclonCMoonPointsCountTowardPrestige: updated.recyclonCMoonPointsCountTowardPrestige
    }
  })

  return {
    perDonationRewardType: updated.perDonationRewardType,
    perDonationRewardAmount: updated.perDonationRewardAmount,
    emptyCooldownSeconds: updated.emptyCooldownSeconds,
    recycleSoundPath: updated.recycleSoundPath || null,
    emptySoundPath: updated.emptySoundPath || null,
    circulationFloor: updated.circulationFloor,
    recyclonCMoonPointsCountTowardPrestige: updated.recyclonCMoonPointsCountTowardPrestige
  }
})
