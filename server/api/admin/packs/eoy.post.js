// POST /api/admin/packs/eoy
// Creates the End of Year pack from the cToons the admin reviewed: not live, placeholder image,
// goes on sale at midnight Central on the coming January 1st, limited to 2 buys per user per day.
//
// Body: { name, price, sellOutBehavior, ctoonIds: [] }

import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { schedulePackToggle, bestEffort } from '@/server/utils/queues'
import { getEoyCandidates } from '@/server/utils/eoyPack'
import { buildEoyPackContents, EOY_DAILY_LIMIT, EOY_PLACEHOLDER_IMAGE } from '@/utils/eoyPack'

const SELL_OUT_BEHAVIORS = ['REMOVE_ON_ANY_RARITY_EMPTY', 'KEEP_IF_SINGLE_RARITY_EMPTY']

const fail = (statusCode, statusMessage) => { throw createError({ statusCode, statusMessage }) }

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  await requireAdmin(event)

  const body = await readBody(event)
  const name = String(body?.name || '').trim()
  const price = Number(body?.price)
  const sellOutBehavior = body?.sellOutBehavior || 'KEEP_IF_SINGLE_RARITY_EMPTY'
  const ctoonIds = Array.isArray(body?.ctoonIds) ? [...new Set(body.ctoonIds)] : []

  if (!name) fail(400, 'Missing name')
  if (!Number.isInteger(price) || price < 0) fail(400, 'Price must be a whole number of points')
  if (!SELL_OUT_BEHAVIORS.includes(sellOutBehavior)) fail(400, 'Invalid sellOutBehavior value')
  if (!ctoonIds.length) fail(400, 'Select at least one cToon')

  const { year, releaseAt, ctoons } = await getEoyCandidates(db)

  // What gets created must match what was reviewed.
  const byId = new Map(ctoons.map(c => [c.id, c]))
  if (ctoonIds.some(id => !byId.has(id))) {
    fail(409, 'Some of these cToons are no longer available. Reload the list and review it again.')
  }

  const { rarityConfigs, ctoonOptions } = buildEoyPackContents(ctoonIds.map(id => byId.get(id)))

  const pack = await db.$transaction(async (tx) => {
    // Serialise on the name so a double submit can't create two.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`eoypack:${name}`}))`
    if (await tx.pack.findFirst({ where: { name }, select: { id: true } })) {
      fail(409, `A pack named "${name}" already exists`)
    }

    return tx.pack.create({
      data: {
        name,
        price,
        description: `Pack exclusive cToons from ${year} that are still available.`,
        imagePath: EOY_PLACEHOLDER_IMAGE,
        inCmart: false,
        scheduledAt: releaseAt,
        sellOutBehavior,
        // Explicit, since Pack.autoBalanceOdds now defaults to false (manual) — this pack's own
        // weights are already a balanced split (see buildEoyPackContents), and auto mode is what
        // lets a later sellout recompute them from remaining supply instead of just renormalizing
        // whatever's on file, same as it always has for EOY packs.
        autoBalanceOdds: true,
        dailyPurchaseLimit: EOY_DAILY_LIMIT,
        maxBuysPerUser: null, // only the daily limit applies
        rarityConfigs: { create: rarityConfigs },
        ctoonOptions: { create: ctoonOptions }
      }
    })
  })

  // Exact-time go-live (the cron sweep is only the safety net).
  await bestEffort('pack schedule', () => schedulePackToggle(pack.id, releaseAt, null))

  return { id: pack.id }
})
