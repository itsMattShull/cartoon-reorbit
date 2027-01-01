// Turns one game on or off: `{ slot, on }`.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { isGameOn } from '@/server/utils/gameSwitches'
import { invalidateClashConfigCache } from '@/server/utils/clashConfig'
import { invalidateOgGtoonsConfigCache } from '@/server/utils/ogGtoonsConfig'
import { invalidateAssets } from '@/server/utils/pokemonBattleAssets'
import { gameSwitchBySlot } from '@/utils/gameSwitches'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const body = await readBody(event)
  const game = gameSwitchBySlot(body?.slot)
  if (!game) throw createError({ statusCode: 400, statusMessage: 'Unknown game' })
  if (typeof body.on !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: '"on" must be true or false' })
  }

  const wasOn = await isGameOn(db, game.slot)
  const data = { [game.column]: body.on ? game.onValue : !game.onValue }
  await db.gameConfig.upsert({
    where: { gameName: game.gameName },
    create: { gameName: game.gameName, ...data },
    update: data
  })

  // These three read their switch through a cache of their own.
  if (game.slot === 'clash') invalidateClashConfigCache()
  if (game.slot === 'gtoonsclassic') invalidateOgGtoonsConfigCache()
  if (game.slot === 'pokemonbattle') invalidateAssets()

  if (wasOn !== body.on) {
    await logAdminChange(db, {
      userId: me.id, area: `GameConfig:${game.gameName}`, key: 'gameOn', prevValue: wasOn, newValue: body.on
    })
  }
  return { slot: game.slot, on: body.on }
})
