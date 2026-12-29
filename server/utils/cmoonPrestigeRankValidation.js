// server/utils/cmoonPrestigeRankValidation.js
//
// Pure validation for a CMoonPrestigeRankTier's own fields (name/sortOrder/pointThreshold) —
// kept free of any Prisma/achievements.js import (unlike server/utils/cmoonPrestigeRankTiers.js,
// which re-exports this and does the actual DB provisioning/granting) so this can be
// unit-tested directly without pulling in Prisma/BullMQ/Discord, same "pure logic has no heavy
// imports" split server/utils/cmoonPrestigeLevels.js (vs cmoonPrestige.js) and server/utils/
// cmoonEnemyRaid.js already use. A tier's reward OPTIONS are a separate concern, validated by
// server/utils/cmoonPrestigeRankRewardBundle.js instead (see that module).

export const PRESTIGE_RANK_THRESHOLD_MAX = 5_000_000

// Same discipline as cmoonEnemy.js's own toNumber (not exported there, so mirrored here rather
// than widening that file's public API for one tiny internal helper).
function toNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return NaN
}

// Parses + validates a create/edit request body's tier fields into the tier's column values, or
// { error: '<message>' } if invalid. `existing` supplies the fallback for an edit's omitted
// fields; omit it for a create.
export function parsePrestigeRankTierBody(body, existing = null) {
  const name = body?.name === undefined && existing ? existing.name : (typeof body?.name === 'string' ? body.name.trim() : '')
  const sortOrder = body?.sortOrder === undefined && existing ? existing.sortOrder : Math.trunc(toNumber(body?.sortOrder))
  const pointThreshold = body?.pointThreshold === undefined && existing ? existing.pointThreshold : Math.trunc(toNumber(body?.pointThreshold))

  if (!name) return { error: 'Name is required' }
  if (!Number.isInteger(sortOrder)) return { error: 'Sort order must be a whole number' }
  if (!Number.isInteger(pointThreshold) || pointThreshold < 0 || pointThreshold > PRESTIGE_RANK_THRESHOLD_MAX) {
    return { error: `Point threshold must be a non-negative whole number up to ${PRESTIGE_RANK_THRESHOLD_MAX}` }
  }

  return { name, sortOrder, pointThreshold }
}
