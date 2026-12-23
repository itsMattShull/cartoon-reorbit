// server/utils/cmoonAutoBalanceRequest.js
//
// Shared request parsing/validation for the single "Automate difficulty" auto-balance endpoint
// (server/api/admin/cmoon-enemy-members/auto-balance.post.js). The benchmark party itself
// (8 players, 27 hp, every one running a group-heal special — see cmoonRaidBalance.js's header
// comment) is fixed, not admin input, so this only validates maxHp, the admin's own chosen target
// win rate, and whatever wind-up moves are already in the member form.
import { createError } from 'h3'

const MAX_HP_MIN = 1
const MAX_HP_MAX = 10000 // matches CMoonEnemyMember.maxHp's own admin-form bound
const TARGET_WIN_RATE_MIN = 1
const TARGET_WIN_RATE_MAX = 99
const DEFAULT_TARGET_WIN_RATE = 25

export function parseAutoBalanceBody(body) {
  const maxHp = Math.round(Number(body?.maxHp))
  if (!Number.isFinite(maxHp) || maxHp < MAX_HP_MIN || maxHp > MAX_HP_MAX) {
    throw createError({ statusCode: 400, statusMessage: `maxHp must be a whole number between ${MAX_HP_MIN} and ${MAX_HP_MAX}` })
  }

  // Omitted entirely -> the solver's own long-standing 25% default, same target every admin got
  // before this field was ever exposed.
  let targetWinRatePercent = DEFAULT_TARGET_WIN_RATE
  if (body?.targetWinRatePercent !== undefined && body?.targetWinRatePercent !== null && body?.targetWinRatePercent !== '') {
    targetWinRatePercent = Number(body.targetWinRatePercent)
    if (!Number.isFinite(targetWinRatePercent) || targetWinRatePercent < TARGET_WIN_RATE_MIN || targetWinRatePercent > TARGET_WIN_RATE_MAX) {
      throw createError({ statusCode: 400, statusMessage: `targetWinRatePercent must be a number between ${TARGET_WIN_RATE_MIN} and ${TARGET_WIN_RATE_MAX}` })
    }
  }

  // Only meaningful when the admin has turned wind-up on AND actually configured at least one
  // move — otherwise solve with an empty list, same as a boss with the feature off entirely.
  const windUpEnabled = !!body?.windUpEnabled
  const rawMoves = windUpEnabled && Array.isArray(body?.windUpMoves) ? body.windUpMoves : []
  const windUpMoves = rawMoves
    .map(m => ({
      occurrencePercent: Number(m?.occurrencePercent),
      bonusType: m?.bonusType === 'DAMAGE_ENEMY' ? 'DAMAGE_ENEMY' : 'HEAL_PARTY',
      bonusAmount: Number(m?.bonusAmount),
    }))
    .filter(m => Number.isFinite(m.occurrencePercent) && m.occurrencePercent > 0 && Number.isFinite(m.bonusAmount) && m.bonusAmount >= 0)

  return { maxHp, targetWinRatePercent, windUpMoves }
}
