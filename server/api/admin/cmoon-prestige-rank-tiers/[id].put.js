// server/api/admin/cmoon-prestige-rank-tiers/[id].put.js — edit a prestige-exclusive rank rung
// and its reward options.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { parsePrestigeRankTierBody, provisionTierAcrossPrestigeCMoons } from '@/server/utils/cmoonPrestigeRankTiers'
import { parsePrestigeRankOptionsBody, validatePrestigeRankRewardBundleRefs } from '@/server/utils/cmoonPrestigeRankRewardBundle'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const tier = await db.cMoonPrestigeRankTier.findUnique({ where: { id } })
  if (!tier) throw createError({ statusCode: 404, statusMessage: 'Prestige rank tier not found' })

  const body = await readBody(event)
  const parsed = parsePrestigeRankTierBody(body, tier)
  if (parsed.error) throw createError({ statusCode: 400, statusMessage: parsed.error })
  const { name, sortOrder, pointThreshold } = parsed

  const optionsParsed = parsePrestigeRankOptionsBody(body?.options)
  if (optionsParsed.error) throw createError({ statusCode: 400, statusMessage: optionsParsed.error })
  const { options } = optionsParsed
  await validatePrestigeRankRewardBundleRefs(db, options)

  // Submitted options may each carry the `id` of an existing CMoonPrestigeRankOption (kept/
  // edited) or omit one (brand new). Any EXISTING option not present in the submitted set would
  // be deleted — blocked here if any player has already reached-or-claimed it
  // (CMoonPrestigeRankClaim.optionId is onDelete: Restrict specifically so that can never happen
  // silently; this check just turns the resulting DB error into a clear 409 up front).
  const existingOptions = await db.cMoonPrestigeRankOption.findMany({
    where: { tierId: id },
    select: { id: true, label: true, _count: { select: { claims: true } } },
  })
  const submittedIds = new Set(options.filter(o => o.id).map(o => o.id))
  const toRemove = existingOptions.filter(o => !submittedIds.has(o.id))
  const blockedRemoval = toRemove.find(o => o._count.claims > 0)
  if (blockedRemoval) {
    throw createError({
      statusCode: 409,
      statusMessage: `Option "${blockedRemoval.label}" has already been claimed by at least one player and can't be removed`,
    })
  }
  // Also validate any submitted `id` actually belongs to this tier — an admin UI bug or a crafted
  // request pointing an id at some OTHER tier's option must not let this edit silently adopt it.
  const existingIds = new Set(existingOptions.map(o => o.id))
  for (const opt of options) {
    if (opt.id && !existingIds.has(opt.id)) throw createError({ statusCode: 400, statusMessage: 'One or more options reference an unknown option id' })
  }

  try {
    await db.$transaction(async (tx) => {
      await tx.cMoonPrestigeRankTier.update({ where: { id }, data: { name, sortOrder, pointThreshold } })

      for (const stale of toRemove) {
        await tx.cMoonPrestigeRankOption.delete({ where: { id: stale.id } })
      }

      for (const opt of options) {
        if (opt.id) {
          // Child bundle rows carry no Restrict FK of their own (only the option row itself
          // does, via CMoonPrestigeRankClaim) — safe to delete-and-recreate regardless of
          // whether this option has already been claimed; a past claim's actual grant already
          // happened and is untouched by replacing the option's own template rows.
          await tx.cMoonPrestigeRankOptionCtoon.deleteMany({ where: { optionId: opt.id } })
          await tx.cMoonPrestigeRankOptionAvatar.deleteMany({ where: { optionId: opt.id } })
          await tx.cMoonPrestigeRankOptionBackground.deleteMany({ where: { optionId: opt.id } })
          await tx.cMoonPrestigeRankOptionPack.deleteMany({ where: { optionId: opt.id } })
          await tx.cMoonPrestigeRankOption.update({
            where: { id: opt.id },
            data: {
              label: opt.label, points: opt.points, sortOrder: opt.sortOrder,
              ctoons: { create: opt.ctoons },
              avatars: { create: opt.avatars },
              backgrounds: { create: opt.backgrounds },
              packs: { create: opt.packs },
            },
          })
        } else {
          await tx.cMoonPrestigeRankOption.create({
            data: {
              tierId: id, label: opt.label, points: opt.points, sortOrder: opt.sortOrder,
              ctoons: { create: opt.ctoons },
              avatars: { create: opt.avatars },
              backgrounds: { create: opt.backgrounds },
              packs: { create: opt.packs },
            },
          })
        }
      }
    })
  } catch (err) {
    if (err?.code === 'P2002') throw createError({ statusCode: 409, statusMessage: 'Another prestige rank tier already uses that name or order' })
    throw err
  }

  // Re-provision in case sortOrder/name changed — the mirror rows themselves carry no
  // denormalized copy of either (see provisionTierForOneCMoon's own comment), so there's nothing
  // to actually update on them, but this still catches the case where this tier is brand new to
  // some prestige cMoon created after it (the upsert's create branch fills that gap).
  await provisionTierAcrossPrestigeCMoons(id)

  await logAdminChange(db, {
    userId: me.id, area: 'CMoonPrestigeRankTier', key: `update:${id}`,
    prevValue: { name: tier.name, sortOrder: tier.sortOrder, pointThreshold: tier.pointThreshold },
    newValue: { name, sortOrder, pointThreshold, options: options.map(o => ({ label: o.label, points: o.points })) },
  })

  return { ok: true }
})
