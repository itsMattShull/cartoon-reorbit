// server/utils/cmoonAutoBalanceRequest.js
//
// Shared request parsing/validation for the two auto-balance endpoints (auto-balance-7hp.post.js,
// auto-balance-27hp.post.js) — both accept the same shape (maxHp, optional windUpEnabled/
// windUpMoves, optional teamSize), so this is the one place that shape is validated rather than
// duplicated across both files.
import { createError } from 'h3'

const MAX_HP_MIN = 1
const MAX_HP_MAX = 10000 // matches CMoonEnemyMember.maxHp's own admin-form bound
const TEAM_SIZE_MIN = 4
const TEAM_SIZE_MAX = 8
const DEFAULT_TEAM_SIZE = 4

export function parseAutoBalanceBody(body) {
  const maxHp = Math.round(Number(body?.maxHp))
  if (!Number.isFinite(maxHp) || maxHp < MAX_HP_MIN || maxHp > MAX_HP_MAX) {
    throw createError({ statusCode: 400, statusMessage: `maxHp must be a whole number between ${MAX_HP_MIN} and ${MAX_HP_MAX}` })
  }

  // Omitted entirely -> the original fixed 4-player comp (same default cmoonRaidBalance.js itself
  // falls back to), so neither endpoint's behavior changes for an admin who never sees/uses the
  // new team-size input.
  let teamSize = DEFAULT_TEAM_SIZE
  if (body?.teamSize !== undefined && body?.teamSize !== null && body?.teamSize !== '') {
    teamSize = Math.round(Number(body.teamSize))
    if (!Number.isFinite(teamSize) || teamSize < TEAM_SIZE_MIN || teamSize > TEAM_SIZE_MAX) {
      throw createError({ statusCode: 400, statusMessage: `teamSize must be a whole number between ${TEAM_SIZE_MIN} and ${TEAM_SIZE_MAX}` })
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

  return { maxHp, teamSize, windUpMoves }
}
