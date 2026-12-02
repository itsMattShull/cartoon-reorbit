// Pure validator for one ReOrbitRecyclonDonationReward row (Admin > Manage Henry Orbit's
// Recyclon). Same import-free, DB-free contract as server/utils/dailyStreakReward.js — the route
// handler does its own DB existence checks (does this ctoonId/packId/backgroundId/avatarId
// actually exist) and the actual create/delete.
export const RECYCLON_DONATION_REWARD_TYPES = Object.freeze(['CTOON', 'PACK', 'POINTS', 'CMOON_POINTS', 'BACKGROUND', 'AVATAR'])
export const RECYCLON_DONATION_THRESHOLD_MIN = 1
export const RECYCLON_DONATION_THRESHOLD_MAX = 100000
export const RECYCLON_DONATION_AMOUNT_MIN = 1
export const RECYCLON_DONATION_AMOUNT_MAX = 100000
// Same reasoning as DailyStreakReward's own DAILY_STREAK_COPY_AMOUNT_MAX: a CTOON/PACK amount is
// a copy count granted to every qualifying donor, not a points value, so it gets a much tighter
// ceiling than POINTS/CMOON_POINTS.
export const RECYCLON_DONATION_COPY_AMOUNT_MAX = 20

function toNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return NaN
}

const ID_FIELDS_BY_TYPE = {
  CTOON: 'ctoonId',
  PACK: 'packId',
  BACKGROUND: 'backgroundId',
  AVATAR: 'avatarId'
}

/**
 * `body` is the raw request body for creating ONE reward row. Returns `{ ok: true, data }` with
 * `data` shaped exactly like the Prisma create input (`threshold`, `rewardType`, plus exactly the
 * one id/amount field that reward type needs, every other id field explicitly null) or
 * `{ ok: false, message }`.
 */
export function parseRecyclonDonationRewardBody(body) {
  const threshold = toNumber(body?.threshold)
  if (!Number.isInteger(threshold) || threshold < RECYCLON_DONATION_THRESHOLD_MIN || threshold > RECYCLON_DONATION_THRESHOLD_MAX) {
    return { ok: false, message: `Threshold must be a whole number between ${RECYCLON_DONATION_THRESHOLD_MIN} and ${RECYCLON_DONATION_THRESHOLD_MAX}` }
  }

  const rewardType = typeof body?.rewardType === 'string' ? body.rewardType.trim() : ''
  if (!RECYCLON_DONATION_REWARD_TYPES.includes(rewardType)) {
    return { ok: false, message: `Reward type must be one of ${RECYCLON_DONATION_REWARD_TYPES.join(', ')}` }
  }

  const ids = { ctoonId: null, packId: null, backgroundId: null, avatarId: null }
  const requiredField = ID_FIELDS_BY_TYPE[rewardType]
  for (const field of Object.keys(ids)) {
    const raw = body?.[field]
    const value = typeof raw === 'string' && raw ? raw : null
    if (field === requiredField) {
      if (!value) return { ok: false, message: `${field} is required when the reward type is ${rewardType}` }
      ids[field] = value
    } else if (value) {
      return { ok: false, message: `Reward type ${rewardType} must not set ${field}` }
    }
  }

  // `amount` means a copy count for CTOON/PACK, a points amount for POINTS/CMOON_POINTS, and is
  // not used at all for BACKGROUND/AVATAR (those grant exactly one cosmetic, nothing to count).
  let amount = null
  if (rewardType === 'POINTS' || rewardType === 'CMOON_POINTS' || rewardType === 'CTOON' || rewardType === 'PACK') {
    const amountMax = (rewardType === 'CTOON' || rewardType === 'PACK') ? RECYCLON_DONATION_COPY_AMOUNT_MAX : RECYCLON_DONATION_AMOUNT_MAX
    const parsedAmount = toNumber(body?.amount)
    if (!Number.isInteger(parsedAmount) || parsedAmount < RECYCLON_DONATION_AMOUNT_MIN || parsedAmount > amountMax) {
      return { ok: false, message: `Amount must be a whole number between ${RECYCLON_DONATION_AMOUNT_MIN} and ${amountMax}` }
    }
    amount = parsedAmount
  } else if (body?.amount != null && String(body.amount).trim() !== '') {
    return { ok: false, message: `Reward type ${rewardType} must not set an amount` }
  }

  return { ok: true, data: { threshold, rewardType, amount, ...ids } }
}
