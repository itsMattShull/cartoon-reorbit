// server/api/cmoon/prestige-rank-claim.post.js
// Claims one reward option for a prestige-rank tier the caller has already reached — see
// claimCMoonPrestigeRankReward in server/utils/cmoonPrestigeRankTiers.js. Mirrors
// server/api/achievements/[id]/claim.post.js's own shape/error-mapping convention.
import { defineEventHandler, readBody, createError } from 'h3'
import { claimCMoonPrestigeRankReward, PrestigeRankClaimError } from '@/server/utils/cmoonPrestigeRankTiers'
import { assertSameOrigin } from '@/server/utils/requireAdmin'

const ERROR_STATUS = {
  NOT_REACHED: { statusCode: 403, statusMessage: 'You have not reached this prestige rank' },
  ALREADY_CLAIMED: { statusCode: 409, statusMessage: 'You already claimed a reward for this prestige rank' },
  INVALID_OPTION: { statusCode: 400, statusMessage: 'Invalid reward option' },
}

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  assertSameOrigin(event)

  const body = await readBody(event)
  const tierId = typeof body?.tierId === 'string' ? body.tierId : ''
  const optionId = typeof body?.optionId === 'string' ? body.optionId : ''
  if (!tierId) throw createError({ statusCode: 400, statusMessage: 'tierId is required' })
  if (!optionId) throw createError({ statusCode: 400, statusMessage: 'optionId is required' })

  try {
    const result = await claimCMoonPrestigeRankReward(userId, tierId, optionId)
    return { ok: true, ...result }
  } catch (err) {
    if (err instanceof PrestigeRankClaimError) {
      throw createError(ERROR_STATUS[err.code] || { statusCode: 400, statusMessage: 'Unable to claim reward' })
    }
    throw createError({ statusCode: 500, statusMessage: 'Unable to claim reward' })
  }
})
