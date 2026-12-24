// POST /api/admin/cmoon-enemy-members/auto-balance — the "Automate difficulty" button's backend
// (see server/utils/cmoonRaidBalance.js for the solver itself and the assumptions it bakes in).
// Replaces the old auto-balance-7hp/auto-balance-27hp two-button, admin-picks-team-size design
// with one tool against one fixed, deliberately punishing benchmark: 8 players at 27 hp, every
// one running a special that heals the whole party instead of ever hitting the boss. Pure
// compute — no DB read or write — so it works identically for a brand-new, not-yet-saved raid
// boss as for one already being edited: the admin only needs to have chosen a Max HP (and
// optionally already-entered wind-up moves / a custom target win rate) in the form.
import { defineEventHandler, readBody, createError } from 'h3'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { solveFullAutoBalance } from '@/server/utils/cmoonRaidBalance'
import { parseAutoBalanceBody } from '@/server/utils/cmoonAutoBalanceRequest'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const { maxHp, targetWinRatePercent, windUpMoves } = parseAutoBalanceBody(body)

  const result = solveFullAutoBalance({ bossHp: maxHp, targetWinRatePercent, windUpMoves })

  return result
})
