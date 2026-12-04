// server/api/admin/codes.put.js
import { defineEventHandler, readBody, getRequestHeader, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { normalizeRewardPacks, assertRewardPackLimits, assertPacksExist } from '@/server/utils/codeRewardPacks'
import { clearPublicCodesCache } from '@/server/utils/publicCodes'

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try { me = await $fetch('/api/auth/me', { headers: { cookie } }) } catch { throw createError({ statusCode: 401, statusMessage: 'Unauthorized' }) }
  if (!me?.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })

  const body = (await readBody(event)) || {}
  const { code, maxClaims, startsAt, expiresAt, rewards, prerequisites, prereqMinOwned, isPublic, publicAfter } = body

  if (!code || typeof code !== 'string') throw createError({ statusCode: 400, statusMessage: 'Code is required.' })
  if (typeof maxClaims !== 'number' || maxClaims < 1) throw createError({ statusCode: 400, statusMessage: 'maxClaims must be >= 1.' })

  if (isPublic != null && typeof isPublic !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'isPublic must be true or false.' })

  // "Public After": present-but-empty clears it; a missing field is handled below (keeps the stored value).
  let publicAfterInput = null
  if (publicAfter) {
    const dt = new Date(publicAfter)
    if (isNaN(dt.getTime())) throw createError({ statusCode: 400, statusMessage: 'Invalid publicAfter.' })
    publicAfterInput = dt
  }

  let startsDate = null
  if (startsAt) {
    const dt = new Date(startsAt)
    if (isNaN(dt.getTime())) throw createError({ statusCode: 400, statusMessage: 'Invalid startsAt.' })
    startsDate = dt
  }

  let expiresDate = null
  if (expiresAt) {
    const dt = new Date(expiresAt)
    if (isNaN(dt.getTime())) throw createError({ statusCode: 400, statusMessage: 'Invalid expiresAt.' })
    expiresDate = dt
  }
  if (!Array.isArray(rewards) || rewards.length === 0) throw createError({ statusCode: 400, statusMessage: 'At least one reward batch is required.' })
  if (prerequisites && !Array.isArray(prerequisites)) throw createError({ statusCode: 400, statusMessage: 'prerequisites must be an array.' })

  // A ctoon's End Bonus Date/Time must be after both "now" and the code's own
  // (newly submitted) start date/time, if that start date/time is still in the future.
  const now = new Date()
  const endBonusMin = startsDate && startsDate > now ? startsDate : now
  function parseEndBonusAt(raw, where) {
    if (raw == null || raw === '') return null
    const dt = new Date(raw)
    if (isNaN(dt.getTime())) throw createError({ statusCode: 400, statusMessage: `Invalid endBonusAt in ${where}.` })
    if (dt <= endBonusMin) throw createError({ statusCode: 400, statusMessage: `endBonusAt in ${where} must be after the code's start date/time and after now.` })
    return dt
  }

  const existing = await prisma.claimCode.findUnique({
    where: { code },
    include: {
      rewards: { include: { ctoons: true, poolCtoons: true, backgrounds: true, packs: true } },
      prerequisites: true
    }
  })
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'Code not found.' })
  const codeId = existing.id
  // "Public code" (shown in the site-wide marquee). A request that leaves it out keeps the
  // stored value, so an older client or script can never switch a code's visibility by omission.
  const publicFlag = typeof isPublic === 'boolean' ? isPublic : existing.isPublic
  // Same rule for "Public After": only a request that names the field can change or clear it.
  const publicAfterDate = 'publicAfter' in body ? publicAfterInput : existing.publicAfter

  function normBgIds(arr, where) {
    if (!Array.isArray(arr)) return []
    return arr.map((b, idx) => {
      const id = typeof b === 'string' ? b : b?.backgroundId ?? b?.id
      if (!id || typeof id !== 'string') throw createError({ statusCode: 400, statusMessage: `Invalid backgroundId in ${where}[${idx}]` })
      return id
    })
  }

  const packBatches = rewards.map((r, i) => normalizeRewardPacks(r?.packs, `rewards[${i}].packs`))
  assertRewardPackLimits(packBatches)
  await assertPacksExist(prisma, packBatches)
  const packCreatesFor = (i) => packBatches[i].length ? { packs: { create: packBatches[i] } } : {}

  const rewardCreates = rewards.map((r, i) => {
    const { points } = r || {}
    if (points != null && (typeof points !== 'number' || points < 0)) throw createError({ statusCode: 400, statusMessage: `Invalid points in rewards[${i}].` })

    const usePool = r?.pool && typeof r.pool.uniqueCount === 'number' && r.pool.uniqueCount > 0
    const hasFixed = Array.isArray(r?.ctoons) && r.ctoons.length > 0
    if (usePool && hasFixed) throw createError({ statusCode: 400, statusMessage: `Choose either pooled or fixed cToons in rewards[${i}].` })

    const bgIds = [
      ...normBgIds(r?.backgrounds, `rewards[${i}].backgrounds`),
      ...normBgIds(r?.backgroundIds, `rewards[${i}].backgroundIds`)
    ]
    const bgCreates = bgIds.map(id => ({ backgroundId: id }))

    if (usePool) {
      if (!Array.isArray(r.pool.items) || r.pool.items.length === 0) throw createError({ statusCode: 400, statusMessage: `rewards[${i}].pool.items must be a non-empty array.` })
      const poolCreates = r.pool.items.map((it, j) => {
        const id = it?.ctoonId
        const weight = Number(it?.weight ?? 1)
        if (!id || typeof id !== 'string') throw createError({ statusCode: 400, statusMessage: `Invalid ctoonId in rewards[${i}].pool.items[${j}].` })
        if (!Number.isFinite(weight) || weight < 1) throw createError({ statusCode: 400, statusMessage: `Invalid weight in rewards[${i}].pool.items[${j}].` })
        return { ctoonId: id, weight }
      })
      return {
        points: points ?? 0,
        pooledUniqueCount: r.pool.uniqueCount,
        poolCtoons: { create: poolCreates },
        ...packCreatesFor(i),
        ...(bgCreates.length ? { backgrounds: { create: bgCreates } } : {})
      }
    }

    if (!Array.isArray(r?.ctoons)) throw createError({ statusCode: 400, statusMessage: `ctoons must be an array in rewards[${i}].` })
    const fixedCreates = r.ctoons.map((c, j) => {
      if (!c?.ctoonId || typeof c.ctoonId !== 'string') throw createError({ statusCode: 400, statusMessage: `Invalid ctoonId in rewards[${i}].ctoons[${j}].` })
      if (typeof c.quantity !== 'number' || c.quantity < 1) throw createError({ statusCode: 400, statusMessage: `Invalid quantity in rewards[${i}].ctoons[${j}].` })
      const endBonusAt = parseEndBonusAt(c.endBonusAt, `rewards[${i}].ctoons[${j}]`)
      return { ctoonId: c.ctoonId, quantity: c.quantity, endBonusAt }
    })
    return {
      points: points ?? 0,
      ctoons: { create: fixedCreates },
      ...packCreatesFor(i),
      ...(bgCreates.length ? { backgrounds: { create: bgCreates } } : {})
    }
  })

  const prereqCreates = (prerequisites || []).map((p, i) => {
    if (!p?.ctoonId || typeof p.ctoonId !== 'string') throw createError({ statusCode: 400, statusMessage: `Invalid ctoonId in prerequisites[${i}].` })
    return { ctoonId: p.ctoonId }
  })

  let prereqMin = null
  if (prereqMinOwned != null) {
    if (!Number.isInteger(prereqMinOwned) || prereqMinOwned < 1) throw createError({ statusCode: 400, statusMessage: 'prereqMinOwned must be a positive integer.' })
    if (prereqCreates.length === 0) throw createError({ statusCode: 400, statusMessage: 'prereqMinOwned requires at least one prerequisite cToon.' })
    if (prereqMinOwned > prereqCreates.length) throw createError({ statusCode: 400, statusMessage: 'prereqMinOwned cannot exceed the number of prerequisite cToons.' })
    prereqMin = prereqMinOwned
  }

  const results = await prisma.$transaction([
    prisma.rewardCtoon.deleteMany({ where: { reward: { codeId } } }),
    prisma.rewardCtoonPool.deleteMany({ where: { reward: { codeId } } }), // NEW
    prisma.rewardBackground.deleteMany({ where: { reward: { codeId } } }),
    // RewardPack has no ON DELETE CASCADE: leaving this out makes editing any code that awards a pack fail on the FK.
    prisma.rewardPack.deleteMany({ where: { reward: { codeId } } }),
    prisma.claimCodeReward.deleteMany({ where: { codeId } }),
    prisma.claimCodePrerequisite.deleteMany({ where: { codeId } }),
    prisma.claimCode.update({
      where: { code },
      data: { isPublic: publicFlag, publicAfter: publicAfterDate, maxClaims, startsAt: startsDate, expiresAt: expiresDate, prereqMinOwned: prereqMin, rewards: { create: rewardCreates }, prerequisites: { create: prereqCreates } }
    })
  ])
  const updated = await prisma.claimCode.findUnique({
    where: { code },
    include: {
      rewards: { include: { ctoons: true, poolCtoons: true, backgrounds: true, packs: true } },
      prerequisites: true
    }
  })

  // Log changes best-effort
  function simplify(cc) {
    return {
      maxClaims: cc.maxClaims,
      startsAt: cc.startsAt ? new Date(cc.startsAt).toISOString() : null,
      expiresAt: cc.expiresAt ? new Date(cc.expiresAt).toISOString() : null,
      rewards: (cc.rewards || []).map(r => ({
        points: r.points ?? 0,
        pooledUniqueCount: r.pooledUniqueCount ?? null,
        ctoons: (r.ctoons || []).map(x => ({ ctoonId: x.ctoonId, quantity: x.quantity, endBonusAt: x.endBonusAt ? new Date(x.endBonusAt).toISOString() : null })),
        pool: (r.poolCtoons || []).map(x => ({ ctoonId: x.ctoonId, weight: x.weight })),
        backgrounds: (r.backgrounds || []).map(b => b.backgroundId),
        packs: (r.packs || []).map(x => ({ packId: x.packId, quantity: x.quantity })).sort((a, b) => (a.packId < b.packId ? -1 : 1))
      })),
      prerequisites: (cc.prerequisites || []).map(p => p.ctoonId)
    }
  }
  try {
    const area = `ClaimCode:${code}`
    // scalar diffs
    if (existing.maxClaims !== maxClaims) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'maxClaims', prevValue: existing.maxClaims, newValue: maxClaims })
    }
    const prevStarts = existing.startsAt ? new Date(existing.startsAt).toISOString() : null
    const nextStarts = startsDate ? new Date(startsDate).toISOString() : null
    if (prevStarts !== nextStarts) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'startsAt', prevValue: existing.startsAt, newValue: startsDate })
    }
    const prevExp = existing.expiresAt ? new Date(existing.expiresAt).toISOString() : null
    const nextExp = expiresDate ? new Date(expiresDate).toISOString() : null
    if (prevExp !== nextExp) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'expiresAt', prevValue: existing.expiresAt, newValue: expiresDate })
    }
    if (existing.isPublic !== publicFlag) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'isPublic', prevValue: existing.isPublic, newValue: publicFlag })
    }
    const prevPubAfter = existing.publicAfter ? new Date(existing.publicAfter).toISOString() : null
    const nextPubAfter = publicAfterDate ? new Date(publicAfterDate).toISOString() : null
    if (prevPubAfter !== nextPubAfter) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'publicAfter', prevValue: existing.publicAfter, newValue: publicAfterDate })
    }
    if ((existing.prereqMinOwned ?? null) !== prereqMin) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'prereqMinOwned', prevValue: existing.prereqMinOwned ?? null, newValue: prereqMin })
    }
    // structural diffs
    const prevStruct = simplify(existing)
    const nextStruct = simplify(updated)
    const prevRw = JSON.stringify(prevStruct.rewards)
    const nextRw = JSON.stringify(nextStruct.rewards)
    if (prevRw !== nextRw) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'rewards', prevValue: prevStruct.rewards, newValue: nextStruct.rewards })
    }
    const prevPre = JSON.stringify(prevStruct.prerequisites)
    const nextPre = JSON.stringify(nextStruct.prerequisites)
    if (prevPre !== nextPre) {
      await logAdminChange(prisma, { userId: me.id, area, key: 'prerequisites', prevValue: prevStruct.prerequisites, newValue: nextStruct.prerequisites })
    }
  } catch {}

  // The marquee list is cached for a few seconds; drop it so this save shows on the next read.
  clearPublicCodesCache()
  return results[results.length - 1]
})
