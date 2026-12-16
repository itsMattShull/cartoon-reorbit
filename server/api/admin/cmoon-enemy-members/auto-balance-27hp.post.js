// POST /api/admin/cmoon-enemy-members/auto-balance-27hp — the "Automate stats for 27hp players"
// button's backend. Identical to auto-balance-7hp.post.js except for the HP preset the solver
// targets (27 instead of 7) — see server/utils/cmoonRaidBalance.js for the solver itself and the
// assumptions it bakes in, and auto-balance-7hp.post.js for the 7hp sibling of this endpoint.
// Pure compute — no DB read or write.
import { defineEventHandler, readBody } from 'h3'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { solveForTargetWinRate } from '@/server/utils/cmoonRaidBalance'
import { parseAutoBalanceBody } from '@/server/utils/cmoonAutoBalanceRequest'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const { maxHp, teamSize, windUpMoves } = parseAutoBalanceBody(body)

  const result = solveForTargetWinRate({ bossHp: maxHp, windUpMoves, teamSize, playerHp: 27 })

  return result
})
