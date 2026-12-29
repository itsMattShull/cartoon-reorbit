// server/api/czone/recyclon/recycle.post.js
//
// Recycles one owned copy of an over-minted cToon to the Official account (see getOfficialUsername
// in server/utils/systemAccounts.js — same account give-to-official.post.js/insta-bid already use,
// never a separate dedicated account). Ownership is REASSIGNED, never deleted
// (server/utils/recyclonRecycle.js's header comment has the full rationale) — the copy keeps its
// mint number forever and stays fully traceable via CtoonOwnerLog/RecyclonRecycle. The recycled
// copy is flagged UserCtoon.isRecycled so the Official account's own cZone page can show it (zone
// 0 there is a DERIVED query over isRecycled/isFlushed, not a manual placement — see
// server/api/czone/[username].get.js), unlike this feature's original design, which wrote an
// explicit {id, x, y} into a separate account's own cZone layoutData.
import { defineEventHandler, getRequestHeader, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { resolveUserCtoonId } from '@/server/utils/userCtoonId'
import { frozenAmong, FROZEN_OWN_MESSAGE } from '@/server/utils/ogGtoonTournamentFreeze'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { grantRewardInTx, enqueueCtoonJobs, processAchievementsForUser } from '@/server/utils/achievements'
import { recomputeCMoonPointsForUsers } from '@/server/cron/cmoon-points-aggregate'
import { getOfficialUsername } from '@/server/utils/systemAccounts'
import {
  isRecycleEligible, getCirculatingCount, resolveDonationMilestones, DEFAULT_RECYCLON_CIRCULATION_FLOOR
} from '@/server/utils/recyclonRecycle'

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

  // 3. Resolve the Official account — mirrors give-to-official.post.js's identical precondition.
  const officialUsername = getOfficialUsername()
  const official = await db.user.findUnique({ where: { username: officialUsername }, select: { id: true, username: true } })
  if (!official) {
    throw createError({ statusCode: 400, statusMessage: `Official account not found: ${officialUsername}` })
  }
  if (official.id === userId) {
    throw createError({ statusCode: 400, statusMessage: 'The Official account cannot recycle to itself' })
  }

  // 4. Load the admin-configured settings + milestone reward rows up front (read-only, outside
  // the transaction — none of this depends on anything the transaction itself writes). Moved
  // ahead of the eligibility pre-check below (it used to run after step 5's ownership checks)
  // since circulationFloor is now this config row's own field rather than a fixed constant.
  const [config, donationRewardRows] = await Promise.all([
    db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' } }),
    db.reOrbitRecyclonDonationReward.findMany({
      include: { ctoon: { select: { quantity: true, name: true } } }
    })
  ])
  const circulationFloor = config?.circulationFloor ?? DEFAULT_RECYCLON_CIRCULATION_FLOOR

  // 5. Ownership + eligibility checks — same checklist auctions.post.js already uses for "can this
  // copy be moved out of the owner's possession right now" (active auction / pending trade /
  // tournament-deck freeze / lock), since recycling is exactly that kind of move.
  const userCtoonRec = await db.userCtoon.findUnique({
    where: { id: resolvedUserCtoonId },
    select: {
      userId: true,
      ctoonId: true,
      mintNumber: true,
      burnedAt: true,
      lockedByUserId: true,
      ctoon: { select: { totalMinted: true, recyclonRecycledCount: true, name: true } }
    }
  })
  if (!userCtoonRec || userCtoonRec.userId !== userId) {
    throw createError({ statusCode: 403, statusMessage: 'You do not own this cToon' })
  }
  if (userCtoonRec.burnedAt) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon has been burned and cannot be recycled' })
  }
  if (userCtoonRec.mintNumber == null) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon has no mint number yet and cannot be recycled' })
  }
  if (userCtoonRec.lockedByUserId === userId) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon is locked. Unlock it before recycling it.' })
  }
  const activeAuction = await db.auction.findFirst({ where: { userCtoonId: resolvedUserCtoonId, status: 'ACTIVE' }, select: { id: true } })
  if (activeAuction) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon is in an active auction. Please resolve it before recycling.' })
  }
  const inPendingTrade = await db.tradeOfferCtoon.findFirst({
    where: { userCtoonId: resolvedUserCtoonId, tradeOffer: { status: 'PENDING' } },
    select: { id: true }
  })
  if (inPendingTrade) {
    throw createError({ statusCode: 400, statusMessage: 'This cToon is already in a pending trade. Please resolve the trade before recycling it.' })
  }
  if ((await frozenAmong(db, userId, [resolvedUserCtoonId])).length) {
    throw createError({ statusCode: 400, statusMessage: FROZEN_OWN_MESSAGE })
  }
  if (!isRecycleEligible(userCtoonRec.ctoon, circulationFloor)) {
    throw createError({
      statusCode: 409,
      statusMessage: `This cToon can't be recycled — fewer than ${circulationFloor + 1} copies remain in circulation.`
    })
  }

  // 6. Transaction: ownership transfer, audit log, circulating-count decrement, per-donation flat
  // reward, and any milestone rewards the new lifetime count unlocks.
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
        // isRecycled permanently marks this copy as Henry Orbit's Recyclon origin (see
        // UserCtoon.isRecycled's own schema comment) — isFlushed stays null (its default) until
        // a later "Empty" click sets it, which is what actually drops this copy out of the
        // Official cZone's zone-0 display.
        data: { userId: official.id, isTradeable: false, isRecycled: true }
      })
      if (claimed.count !== 1) {
        throw createError({ statusCode: 409, statusMessage: 'This cToon is no longer available to recycle.' })
      }

      // Re-verified here, inside the same transaction, rather than trusted from the pre-check
      // above: that read happens before this transaction even starts, so an auction or trade that
      // gets created in the gap would otherwise still let this claim succeed (ownership doesn't
      // change when either of those is created) and leave a dangling ACTIVE auction/PENDING trade
      // pointing at a copy the Official account now owns.
      const raceAuction = await tx.auction.findFirst({ where: { userCtoonId: resolvedUserCtoonId, status: 'ACTIVE' }, select: { id: true } })
      if (raceAuction) {
        throw createError({ statusCode: 409, statusMessage: 'This cToon is in an active auction. Please resolve it before recycling.' })
      }
      const raceTrade = await tx.tradeOfferCtoon.findFirst({
        where: { userCtoonId: resolvedUserCtoonId, tradeOffer: { status: 'PENDING' } },
        select: { id: true }
      })
      if (raceTrade) {
        throw createError({ statusCode: 409, statusMessage: 'This cToon is already in a pending trade. Please resolve the trade before recycling it.' })
      }

      // Re-enforce the circulation floor atomically here — the earlier isRecycleEligible check
      // (above, outside this transaction) is only a fast pre-check and is NOT race-safe on its
      // own: two concurrent recycles of the same cToon could both pass it while circulation sits
      // at exactly circulationFloor + 1. This single UPDATE...WHERE re-evaluates the floor
      // against whatever recyclonRecycledCount is actually committed at the moment it runs, so
      // the second of two concurrent recycles finds the condition false and is rejected instead
      // of pushing circulation below the floor. Uses the SAME `circulationFloor` value resolved
      // above (not a fresh config read) — the config can't meaningfully change mid-request, and
      // re-reading it here would only let an admin's edit land inconsistently between the two
      // checks of this one request.
      const floorGuard = await tx.$executeRaw`
        UPDATE "Ctoon" SET "recyclonRecycledCount" = "recyclonRecycledCount" + 1
        WHERE id = ${userCtoonRec.ctoonId} AND "totalMinted" - "recyclonRecycledCount" > ${circulationFloor}
      `
      if (floorGuard !== 1) {
        throw createError({
          statusCode: 409,
          statusMessage: `This cToon can't be recycled — fewer than ${circulationFloor + 1} copies remain in circulation.`
        })
      }
      const ctoon = await tx.ctoon.findUnique({
        where: { id: userCtoonRec.ctoonId },
        select: { totalMinted: true, recyclonRecycledCount: true }
      })

      await tx.ctoonOwnerLog.create({
        data: {
          userId: official.id,
          ctoonId: userCtoonRec.ctoonId,
          userCtoonId: resolvedUserCtoonId,
          mintNumber: userCtoonRec.mintNumber,
          method: 'RECYCLON_RECYCLE',
          counterpartyUserId: userId,
          counterpartyUsername: me.username
        }
      })

      // The authoritative "most recently recycled" ordering for the Official cZone's zone-0
      // query (server/api/czone/[username].get.js) — recycledAt here, not this row's own
      // createdAt-equivalent, since UserCtoon itself carries no recycle timestamp (only the
      // permanent isRecycled flag).
      await tx.recyclonRecycle.create({
        data: { userId, ctoonId: userCtoonRec.ctoonId, userCtoonId: resolvedUserCtoonId, mintNumber: userCtoonRec.mintNumber }
      })

      // Per-donation flat reward (every single recycle, not a milestone) — points or cMoon points.
      let perDonationGranted = null
      if (config?.perDonationRewardType === 'POINTS' && (config.perDonationRewardAmount || 0) > 0) {
        await grantRewardInTx(tx, userId, { points: config.perDonationRewardAmount }, 'RECYCLON_RECYCLE')
        perDonationGranted = { type: 'POINTS', amount: config.perDonationRewardAmount }
      } else if (config?.perDonationRewardType === 'CMOON_POINTS' && (config.perDonationRewardAmount || 0) > 0) {
        const recycler = await tx.user.findUnique({
          where: { id: userId },
          select: { cMoonId: true, cMoon: { select: { isPrestigeCMoon: true } } }
        })
        // ReOrbitRecyclonConfig.recyclonCMoonPointsCountTowardPrestige, off: Recyclon grants NO
        // cMoon points at all to a player currently standing in a Prestige cMoon — not even
        // toward that Prestige cMoon's own Prestige Rank climb (getPrestigeEligiblePoints in
        // cmoonPrestige.js backs this up for points already granted before the toggle flipped
        // off mid-tenure). A player in an ordinary cMoon is unaffected either way.
        const blockedInPrestigeCMoon = config?.recyclonCMoonPointsCountTowardPrestige === false && recycler?.cMoon?.isPrestigeCMoon
        if (recycler?.cMoonId && !blockedInPrestigeCMoon) {
          await tx.cMoonScoreLog.create({
            data: { cMoonId: recycler.cMoonId, userId, category: 'RECYCLON_RECYCLE', weekStart: new Date(), detail: 'per-donation', points: config.perDonationRewardAmount }
          })
          perDonationGranted = { type: 'CMOON_POINTS', amount: config.perDonationRewardAmount }
        }
      }

      // Milestone rewards — the user's new lifetime donation count (this recycle included).
      const donationCount = await tx.recyclonRecycle.count({ where: { userId } })
      const allMilestoneRows = resolveDonationMilestones(donationCount, donationRewardRows)

      // Idempotency/audit claim per (userId, threshold, donationCount) — one row per distinct
      // threshold that fired this recycle. This is the actual gate for what gets granted below,
      // not just an audit trail: two overlapping recycle transactions for the same user can
      // compute the same donationCount under READ COMMITTED (each sees its own uncommitted
      // insert plus whatever else already committed), so both would otherwise build and grant the
      // same milestone reward twice. The unique index on (userId, threshold, donationCount) lets
      // only one of them actually claim each threshold; `milestoneRows` below is filtered down to
      // only the thresholds THIS transaction's claim actually won.
      const thresholds = [...new Set(allMilestoneRows.map(r => r.threshold))]
      const wonThresholds = new Set()
      for (const threshold of thresholds) {
        try {
          await tx.reOrbitRecyclonDonationClaim.create({ data: { userId, threshold, donationCount } })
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
        milestoneGranted = await grantRewardInTx(tx, userId, bundle, 'RECYCLON_DONATION_MILESTONE', 'RECYCLON_DONATION_MILESTONE')
      }

      let cmoonMilestonePointsGranted = false
      if (cmoonPointsRows.length) {
        const recycler = await tx.user.findUnique({
          where: { id: userId },
          select: { cMoonId: true, cMoon: { select: { isPrestigeCMoon: true } } }
        })
        // Same Prestige-cMoon gate as the per-donation reward above.
        const blockedInPrestigeCMoon = config?.recyclonCMoonPointsCountTowardPrestige === false && recycler?.cMoon?.isPrestigeCMoon
        if (recycler?.cMoonId && !blockedInPrestigeCMoon) {
          for (const r of cmoonPointsRows) {
            const amount = Math.max(0, Number(r.amount || 0))
            if (amount <= 0) continue
            await tx.cMoonScoreLog.create({
              data: { cMoonId: recycler.cMoonId, userId, category: 'RECYCLON_DONATION_MILESTONE', weekStart: new Date(), detail: r.id, points: amount }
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
    throw createError({ statusCode: 500, statusMessage: 'Failed to recycle this cToon. Please try again.' })
  }

  if (result.ctoonJobs.length) await enqueueCtoonJobs(userId, result.ctoonJobs, 'RECYCLON_DONATION_MILESTONE')
  if (result.cmoonPointsGranted) await recomputeCMoonPointsForUsers([userId])
  // Re-evaluate achievements synchronously — the new RecyclonRecycle row is already committed, so
  // Achievement.recyclonDonationsGte can unlock on this very request rather than waiting for the
  // next unrelated achievement-evaluating action.
  await processAchievementsForUser(userId).catch(() => {})

  return {
    success: true,
    circulatingCount: result.circulatingCount,
    donationCount: result.donationCount,
    perDonationReward: result.perDonationGranted,
    milestoneCount: result.milestoneRows.length,
    soundPath: config?.recycleSoundPath || null
  }
})
