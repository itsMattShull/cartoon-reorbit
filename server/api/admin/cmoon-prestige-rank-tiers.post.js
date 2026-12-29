// server/api/admin/cmoon-prestige-rank-tiers.post.js — add a rung to the prestige-exclusive rank
// ladder (with its reward options) and mirror it onto every cMoon currently flagged
// isPrestigeCMoon. See server/utils/cmoonPrestigeRankTiers.js for the provisioning mechanics.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { parsePrestigeRankTierBody, provisionTierAcrossPrestigeCMoons } from '@/server/utils/cmoonPrestigeRankTiers'
import { parsePrestigeRankOptionsBody, validatePrestigeRankRewardBundleRefs } from '@/server/utils/cmoonPrestigeRankRewardBundle'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const parsed = parsePrestigeRankTierBody(body)
  if (parsed.error) throw createError({ statusCode: 400, statusMessage: parsed.error })
  const { name, sortOrder, pointThreshold } = parsed

  const optionsParsed = parsePrestigeRankOptionsBody(body?.options)
  if (optionsParsed.error) throw createError({ statusCode: 400, statusMessage: optionsParsed.error })
  const { options } = optionsParsed
  await validatePrestigeRankRewardBundleRefs(db, options)

  let createdId
  try {
    createdId = await db.$transaction(async (tx) => {
      const created = await tx.cMoonPrestigeRankTier.create({ data: { name, sortOrder, pointThreshold } })
      for (const opt of options) {
        await tx.cMoonPrestigeRankOption.create({
          data: {
            tierId: created.id, label: opt.label, points: opt.points, sortOrder: opt.sortOrder,
            ctoons: { create: opt.ctoons },
            avatars: { create: opt.avatars },
            backgrounds: { create: opt.backgrounds },
            packs: { create: opt.packs },
          },
        })
      }
      return created.id
    })
  } catch (err) {
    if (err?.code === 'P2002') throw createError({ statusCode: 409, statusMessage: 'Another prestige rank tier already uses that name or order' })
    throw err
  }

  await provisionTierAcrossPrestigeCMoons(createdId)
  await logAdminChange(db, {
    userId: me.id, area: 'CMoonPrestigeRankTier', key: `create:${createdId}`,
    prevValue: null, newValue: { name, sortOrder, pointThreshold, options: options.map(o => ({ label: o.label, points: o.points })) },
  })

  return { id: createdId }
})
