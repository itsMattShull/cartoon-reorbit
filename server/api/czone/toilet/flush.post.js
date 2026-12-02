// server/api/czone/toilet/flush.post.js
//
// Flushes one owned copy of an over-minted cToon to the ReOrbit Toilet system account. Ownership
// is REASSIGNED, never deleted (server/utils/toiletFlush.js's header comment has the full
// rationale) — the copy keeps its mint number forever and stays fully traceable via
// CtoonOwnerLog/ToiletFlush. The flushed copy is also placed, at a random position, onto the
// Toilet account's own cZone — exactly like a normal player's layoutData (see
// server/api/czone/save.post.js's own `{ zones: [{ background, toons: [{ id, x, y }] }] }`
// shape), so the existing cZone rendering pipeline displays it with no client-side special
// casing at all.
import { defineEventHandler, getRequestHeader, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { resolveUserCtoonId } from '@/server/utils/userCtoonId'
import { frozenAmong, FROZEN_OWN_MESSAGE } from '@/server/utils/ogGtoonTournamentFreeze'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { grantRewardInTx, enqueueCtoonJobs, processAchievementsForUser } from '@/server/utils/achievements'
import { recomputeCMoonPointsForUsers } from '@/server/cron/cmoon-points-aggregate'
import {
  getToiletUsername, isFlushEligible, getCirculatingCount, pickRandomPlacement,
  resolveDonationMilestones, TOILET_CIRCULATION_FLOOR
} from '@/server/utils/toiletFlush'

export default defineEventHandler(async (event) => {
  // 1. Authenticate
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const userId = me?.id
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  assertSameOrigin(event)

  // 2. Parse body
  const body = (await readBody(event)) || {}
  const resolvedUserCtoonId = await resolveUserCtoonId(body.userCtoonId)
  if (!resolvedUserCtoonId) throw createError({ statusCode: 400, statusMessage: 'Invalid cToon reference' })

  // 3. Resolve the Toilet account — mirrors give-to-official.post.js's identical precondition.
  const toiletUsername = getToiletUsername()
  const toilet = await db.user.findUnique({ where: { username: toiletUsername }, select: { id: true, username: true } })
  if (!toilet) {
    throw createError({ statusCode: 400, statusMessage: `ReOrbit Toilet account not found: ${toiletUsername}` })
  }
  if (toilet.id === userId) {
    throw createError({ statusCode: 400, statusMessage: 'The ReOrbit Toilet account cannot flush to itself' })
  }

  // 4. Ownership + eligibility checks — same checklist auctions.post.js already uses for "can this
  // copy be moved out of the owner's possession right now" (active auction / pending trade /
  // tournament-deck freeze / lock), since flushing is exactly that kind of move.
  const userCtoonRec = await db.userCtoon.findUnique({
    where: { id: resolvedUserCtoonId },
    select: {
      userId: true,
      ctoonId: true,
      mintNumber: true,
      burnedAt: true,
      lockedByUserId: true,
      ctoon: { select: { totalMinted: true, toiletFlushedCount: true, name: true } }
    }
  })
  if (!userCtoonRec || userCtoonRec.userId !== userId) {
    throw createError({ statusCode: 403, statusMessage: 'You do not own this cToon' })
  }
  if (userCtoonRec.burnedAt) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon has been burned and cannot be flushed' })
  }
  if (userCtoonRec.mintNumber == null) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon has no mint number yet and cannot be flushed' })
  }
  if (userCtoonRec.lockedByUserId === userId) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon is locked. Unlock it before flushing it.' })
  }
  const activeAuction = await db.auction.findFirst({ where: { userCtoonId: resolvedUserCtoonId, status: 'ACTIVE' }, select: { id: true } })
  if (activeAuction) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon is in an active auction. Please resolve it before flushing.' })
  }
  const inPendingTrade = await db.tradeOfferCtoon.findFirst({
    where: { userCtoonId: resolvedUserCtoonId, tradeOffer: { status: 'PENDING' } },
    select: { id: true }
  })
  if (inPendingTrade) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon is already in a pending trade. Please resolve the trade before flushing it.' })
  }
  if ((await frozenAmong(db, userId, [resolvedUserCtoonId])).length) {
    throw createError({ statusCode: 400, statusMessage: FROZEN_OWN_MESSAGE })
  }
  if (!isFlushEligible(userCtoonRec.ctoon)) {
    throw createError({
      statusCode: 409,
      statusMessage: `This cToon can't be flushed — fewer than ${TOILET_CIRCULATION_FLOOR + 1} copies remain in circulation.`
    })
  }

  // 5. Load the admin-configured settings + milestone reward rows up front (read-only, outside
  // the transaction — none of this depends on anything the transaction itself writes).
  const [config, donationRewardRows] = await Promise.all([
    db.reOrbitToiletConfig.findUnique({ where: { id: 'singleton' } }),
    db.reOrbitToiletDonationReward.findMany({
      include: { ctoon: { select: { quantity: true, name: true } } }
    })
  ])

  // 6. Transaction: ownership transfer, audit log, circulating-count decrement, cZone placement,
  // per-donation flat reward, and any milestone rewards the new lifetime count unlocks.
  let result
  try {
    result = await db.$transaction(async (tx) => {
      // Claim the copy FIRST (same reasoning as auctions.post.js's own identical comment): the
      // conditional updateMany is both the ownership re-check and the race guard, so a concurrent
      // trade-accept/auction-win for this same copy can't also succeed. "Not locked by me" is
      // spelled out (not `lockedByUserId: { not: userId }` alone) for the same reason
      // auctions.post.js's own identical clause gives: a NULL column is neither equal nor unequal
      // to a value in SQL, so the terser form would silently exclude every un-locked copy.
      const claimed = await tx.userCtoon.updateMany({
        where: {
          id: resolvedUserCtoonId, userId, burnedAt: null,
          OR: [{ lockedByUserId: null }, { lockedByUserId: { not: userId } }]
        },
        data: { userId: toilet.id, isTradeable: false }
      })
      if (claimed.count !== 1) {
        throw createError({ statusCode: 409, statusMessage: 'This cToon is no longer available to flush.' })
      }

      // Re-verified here, inside the same transaction, rather than trusted from the pre-check
      // above: that read happens before this transaction even starts, so an auction or trade that
      // gets created in the gap would otherwise still let this claim succeed (ownership doesn't
      // change when either of those is created) and leave a dangling ACTIVE auction/PENDING trade
      // pointing at a copy the Toilet account now owns.
      const raceAuction = await tx.auction.findFirst({ where: { userCtoonId: resolvedUserCtoonId, status: 'ACTIVE' }, select: { id: true } })
      if (raceAuction) {
        throw createError({ statusCode: 409, statusMessage: 'This cToon is in an active auction. Please resolve it before flushing.' })
      }
      const raceTrade = await tx.tradeOfferCtoon.findFirst({
        where: { userCtoonId: resolvedUserCtoonId, tradeOffer: { status: 'PENDING' } },
        select: { id: true }
      })
      if (raceTrade) {
        throw createError({ statusCode: 409, statusMessage: 'This cToon is already in a pending trade. Please resolve the trade before flushing it.' })
      }

      // Re-enforce the circulation floor atomically here — the earlier isFlushEligible check
      // (above, outside this transaction) is only a fast pre-check and is NOT race-safe on its
      // own: two concurrent flushes of the same cToon could both pass it while circulation sits
      // at exactly 501. This single UPDATE...WHERE re-evaluates the floor against whatever
      // toiletFlushedCount is actually committed at the moment it runs, so the second of two
      // concurrent flushes finds the condition false and is rejected instead of pushing
      // circulation below the floor.
      const floorGuard = await tx.$executeRaw`
        UPDATE "Ctoon" SET "toiletFlushedCount" = "toiletFlushedCount" + 1
        WHERE id = ${userCtoonRec.ctoonId} AND "totalMinted" - "toiletFlushedCount" > ${TOILET_CIRCULATION_FLOOR}
      `
      if (floorGuard !== 1) {
        throw createError({
          statusCode: 409,
          statusMessage: `This cToon can't be flushed — fewer than ${TOILET_CIRCULATION_FLOOR + 1} copies remain in circulation.`
        })
      }
      const ctoon = await tx.ctoon.findUnique({
        where: { id: userCtoonRec.ctoonId },
        select: { totalMinted: true, toiletFlushedCount: true }
      })

      await tx.ctoonOwnerLog.create({
        data: {
          userId: toilet.id,
          ctoonId: userCtoonRec.ctoonId,
          userCtoonId: resolvedUserCtoonId,
          mintNumber: userCtoonRec.mintNumber,
          method: 'TOILET_FLUSH',
          counterpartyUserId: userId,
          counterpartyUsername: me.username
        }
      })

      await tx.toiletFlush.create({
        data: { userId, ctoonId: userCtoonRec.ctoonId, userCtoonId: resolvedUserCtoonId, mintNumber: userCtoonRec.mintNumber }
      })

      // Place the flushed copy onto the Toilet's own cZone display (zone 0) — row-locked so two
      // concurrent flushes can't both read the same layoutData and overwrite each other's append.
      // `FOR UPDATE` locks nothing if the row doesn't exist yet, so the row is guaranteed to exist
      // (a cheap no-op upsert on every flush after the first) BEFORE the lock is taken.
      await tx.cZone.upsert({
        where: { userId: toilet.id },
        create: { userId: toilet.id, background: '', layoutData: { zones: [{ background: '', toons: [] }] } },
        update: { updatedAt: new Date() }
      })
      await tx.$executeRaw`SELECT 1 FROM "CZone" WHERE "userId" = ${toilet.id} FOR UPDATE`
      const czoneRow = await tx.cZone.findUnique({ where: { userId: toilet.id }, select: { layoutData: true } })
      const existingZones = (czoneRow?.layoutData && typeof czoneRow.layoutData === 'object' && Array.isArray(czoneRow.layoutData.zones))
        ? czoneRow.layoutData.zones
        : [{ background: '', toons: [] }]
      const zone0 = existingZones[0] || { background: '', toons: [] }
      const placement = pickRandomPlacement(zone0.toons || [])
      const newZones = [
        { background: zone0.background || '', toons: [...(zone0.toons || []), { id: resolvedUserCtoonId, x: placement.x, y: placement.y }] },
        ...existingZones.slice(1)
      ]
      await tx.cZone.upsert({
        where: { userId: toilet.id },
        create: { userId: toilet.id, background: '', layoutData: { zones: newZones } },
        update: { layoutData: { zones: newZones } }
      })

      // Per-donation flat reward (every single flush, not a milestone) — points or cMoon points.
      let perDonationGranted = null
      if (config?.perDonationRewardType === 'POINTS' && (config.perDonationRewardAmount || 0) > 0) {
        await grantRewardInTx(tx, userId, { points: config.perDonationRewardAmount }, 'TOILET_FLUSH')
        perDonationGranted = { type: 'POINTS', amount: config.perDonationRewardAmount }
      } else if (config?.perDonationRewardType === 'CMOON_POINTS' && (config.perDonationRewardAmount || 0) > 0) {
        const flusher = await tx.user.findUnique({ where: { id: userId }, select: { cMoonId: true } })
        if (flusher?.cMoonId) {
          await tx.cMoonScoreLog.create({
            data: { cMoonId: flusher.cMoonId, userId, category: 'TOILET_FLUSH', weekStart: new Date(), detail: 'per-donation', points: config.perDonationRewardAmount }
          })
          perDonationGranted = { type: 'CMOON_POINTS', amount: config.perDonationRewardAmount }
        }
      }

      // Milestone rewards — the user's new lifetime donation count (this flush included).
      const donationCount = await tx.toiletFlush.count({ where: { userId } })
      const allMilestoneRows = resolveDonationMilestones(donationCount, donationRewardRows)

      // Idempotency/audit claim per (userId, threshold, donationCount) — one row per distinct
      // threshold that fired this flush. This is the actual gate for what gets granted below, not
      // just an audit trail: two overlapping flush transactions for the same user can compute the
      // same donationCount under READ COMMITTED (each sees its own uncommitted insert plus
      // whatever else already committed), so both would otherwise build and grant the same
      // milestone reward twice. The unique index on (userId, threshold, donationCount) lets only
      // one of them actually claim each threshold; `milestoneRows` below is filtered down to only
      // the thresholds THIS transaction's claim actually won.
      const thresholds = [...new Set(allMilestoneRows.map(r => r.threshold))]
      const wonThresholds = new Set()
      for (const threshold of thresholds) {
        try {
          await tx.reOrbitToiletDonationClaim.create({ data: { userId, threshold, donationCount } })
          wonThresholds.add(threshold)
        } catch (err) {
          if (err?.code !== 'P2002') throw err
        }
      }
      const milestoneRows = allMilestoneRows.filter(r => wonThresholds.has(r.threshold))

      const bundle = { points: 0, ctoons: [], packs: [], backgrounds: [], avatars: [] }
      const cmoonPointsRows = []
      for (const r of milestoneRows) {
        const amount = Math.max(0, Number(r.amount || 0))
        if (r.rewardType === 'POINTS') bundle.points += amount
        else if (r.rewardType === 'CTOON' && r.ctoonId) bundle.ctoons.push({ ctoonId: r.ctoonId, quantity: Math.max(1, amount || 1), ctoon: r.ctoon })
        else if (r.rewardType === 'PACK' && r.packId) bundle.packs.push({ packId: r.packId, quantity: Math.max(1, amount || 1) })
        else if (r.rewardType === 'BACKGROUND' && r.backgroundId) bundle.backgrounds.push({ backgroundId: r.backgroundId })
        else if (r.rewardType === 'AVATAR' && r.avatarId) bundle.avatars.push({ avatarId: r.avatarId })
        else if (r.rewardType === 'CMOON_POINTS') cmoonPointsRows.push(r)
      }

      let milestoneGranted = { ctoonJobs: [] }
      if (bundle.points || bundle.ctoons.length || bundle.packs.length || bundle.backgrounds.length || bundle.avatars.length) {
        milestoneGranted = await grantRewardInTx(tx, userId, bundle, 'TOILET_DONATION_MILESTONE', 'TOILET_DONATION_MILESTONE')
      }

      let cmoonMilestonePointsGranted = false
      if (cmoonPointsRows.length) {
        const flusher = await tx.user.findUnique({ where: { id: userId }, select: { cMoonId: true } })
        if (flusher?.cMoonId) {
          for (const r of cmoonPointsRows) {
            const amount = Math.max(0, Number(r.amount || 0))
            if (amount <= 0) continue
            await tx.cMoonScoreLog.create({
              data: { cMoonId: flusher.cMoonId, userId, category: 'TOILET_DONATION_MILESTONE', weekStart: new Date(), detail: r.id, points: amount }
            })
            cmoonMilestonePointsGranted = true
          }
        }
      }

      return {
        circulatingCount: getCirculatingCount(ctoon),
        donationCount,
        perDonationGranted,
        milestoneRows,
        ctoonJobs: milestoneGranted.ctoonJobs || [],
        // Only CMOON_POINTS rows (per-donation or milestone) write a CMoonScoreLog row — a plain
        // POINTS per-donation reward never does, so it must not trigger a recompute.
        cmoonPointsGranted: perDonationGranted?.type === 'CMOON_POINTS' || cmoonMilestonePointsGranted
      }
    })
  } catch (err) {
    if (err?.statusCode) throw err
    throw createError({ statusCode: 500, statusMessage: 'Failed to flush this cToon. Please try again.' })
  }

  if (result.ctoonJobs.length) await enqueueCtoonJobs(userId, result.ctoonJobs, 'TOILET_DONATION_MILESTONE')
  if (result.cmoonPointsGranted) await recomputeCMoonPointsForUsers([userId])
  // Re-evaluate achievements synchronously — the new ToiletFlush row is already committed, so
  // Achievement.toiletDonationsGte can unlock on this very request rather than waiting for the
  // next unrelated achievement-evaluating action.
  await processAchievementsForUser(userId).catch(() => {})

  return {
    success: true,
    circulatingCount: result.circulatingCount,
    donationCount: result.donationCount,
    perDonationReward: result.perDonationGranted,
    milestoneCount: result.milestoneRows.length,
    soundPath: config?.flushSoundPath || null
  }
})
