// POST /api/admin/cmoon-enemy-members/auto-balance-7hp — the "Automate stats for 7hp players"
// button's backend (see server/utils/cmoonRaidBalance.js for the solver itself and the
// assumptions it bakes in). Pure compute — no DB read or write — so it works identically for a
// brand-new, not-yet-saved raid boss as for one already being edited: the admin only needs to
// have chosen a Max HP (and optionally already-entered wind-up moves) in the form. See
// auto-balance-27hp.post.js for the otherwise-identical 27hp-preset sibling of this endpoint.
import { defineEventHandler, readBody, createError } from 'h3'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { solveForTargetWinRate } from '@/server/utils/cmoonRaidBalance'
import { parseAutoBalanceBody } from '@/server/utils/cmoonAutoBalanceRequest'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const { maxHp, teamSize, windUpMoves } = parseAutoBalanceBody(body)

  const result = solveForTargetWinRate({ bossHp: maxHp, windUpMoves, teamSize, playerHp: 7 })

  return result
})
