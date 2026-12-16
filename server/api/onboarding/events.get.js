import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { getGlobalConfig } from '@/server/utils/cmoon'
import { nextSoloSlotAt } from '@/server/utils/cmoonEnemy'
import { nextRaidBossSlotAt } from '@/server/utils/cmoonEnemyRaid'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })
  }

  const now = new Date()
  const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)

  const [holidayEvents, czoneSearches, czoneContests, config, cmoonUser] = await Promise.all([
    db.holidayEvent.findMany({
      where: {
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gt: now }
      },
      orderBy: { endsAt: 'asc' },
      select: {
        id: true,
        name: true,
        startsAt: true,
        endsAt: true
      }
    }),
    db.cZoneSearch.findMany({
      where: {
        startAt: { lte: now },
        endAt: { gte: now }
      },
      orderBy: { endAt: 'asc' },
      select: {
        id: true,
        name: true,
        linkInOnboarding: true,
        startAt: true,
        endAt: true
      }
    }),
    db.cZoneContest.findMany({
      where: {
        OR: [
          // Active for submission
          { startDate: { lte: now }, endDate: { gte: now } },
          // Active for voting
          { endVotingDate: { not: null, gte: now }, endDate: { lt: now } },
          // Closed but not yet distributed
          {
            distributedAt: null,
            OR: [
              { endVotingDate: null, endDate: { lt: now } },
              { endVotingDate: { not: null, lt: now } }
            ]
          },
          // Closed and distributed within the last 3 days
          { distributedAt: { gte: threeDaysAgo } }
        ]
      },
      orderBy: { endDate: 'asc' },
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        endVotingDate: true,
        distributedAt: true
      }
    }),
    // Cheap to add here: a cached global-config read (see getGlobalConfig's own caching) plus a
    // single indexed primary-key User lookup for a handful of scalar fields — no extra queries
    // beyond this one row, mirroring exactly what /api/cmoon/battle/consider.post.js already reads
    // to gate the popup, so the countdown below can never drift from the real eligibility check.
    getGlobalConfig(),
    db.user.findUnique({
      where: { id: userId },
      select: { cMoonId: true, lastCMoonBattlePopupAt: true, lastCMoonRaidPopupAt: true, allowCMoonEnemyPopups: true }
    })
  ])

  // Mirrors server/api/cmoon/battle/consider.post.js's own cooldown math exactly — this must never
  // compute a different "next available" time than what that endpoint actually enforces.
  let cMoonEnemyCountdown = null
  if (config?.cMoonEnemyBattlesEnabled) {
    if (!cmoonUser?.allowCMoonEnemyPopups) {
      cMoonEnemyCountdown = { enabled: true, optedOut: true, nextAvailableAt: null }
    } else {
      const cooldownMinutes = config?.cMoonBattlePopupCooldownMinutes ?? 0
      let nextAvailableAt = null
      if (cooldownMinutes > 0 && cmoonUser?.lastCMoonBattlePopupAt) {
        const nextAllowed = new Date(cmoonUser.lastCMoonBattlePopupAt.getTime() + cooldownMinutes * 60 * 1000)
        if (nextAllowed > now) nextAvailableAt = nextAllowed.toISOString()
      }
      // Spawn cap too, not just the cooldown — otherwise a capped player sees "may appear now"
      // while consider.post.js won't offer them a solo enemy. Same window and same rows
      // (non-raid CMoonEnemyBattle) that countRecentSoloStarts counts. Only queried when the cap
      // is on. Raid bosses are exempt from the cap and can still appear during this countdown.
      const capCount = config?.cMoonEnemySpawnCapCount ?? 0
      if (capCount > 0) {
        const windowHours = config?.cMoonEnemySpawnCapWindowHours ?? 4
        const windowStart = new Date(now.getTime() - windowHours * 60 * 60 * 1000)
        const starts = await db.cMoonEnemyBattle.findMany({
          where: { userId, raidId: null, startedAt: { gte: windowStart } },
          select: { startedAt: true },
        })
        const capFreesAt = nextSoloSlotAt(starts.map(b => b.startedAt), capCount, windowHours)
        if (capFreesAt && capFreesAt > now && (!nextAvailableAt || capFreesAt.toISOString() > nextAvailableAt)) {
          nextAvailableAt = capFreesAt.toISOString()
        }
      }
      cMoonEnemyCountdown = { enabled: true, optedOut: false, nextAvailableAt }
    }
  }

  // Raid bosses are offered through the exact same popup roll as a solo enemy (see
  // consider.post.js) — same master switch/opt-out, but its OWN independent popup cooldown
  // (GlobalGameConfig.cMoonRaidBattlePopupCooldownMinutes/User.lastCMoonRaidPopupAt — see those
  // fields' own schema comments for why this is no longer the same cooldown as the solo one
  // above) — plus each raid boss ALSO has its own independent availability gate
  // (CMoonEnemyMember.raidOneTime/raidCooldownMinutes/raidDefeatedAt, plus an optional BOSS_LORE
  // riddle lock), reused here via checkRaidBossAvailability (the same function
  // cmoonraid:start/consider.post.js use) so this can never drift from the real gate. Raid bosses
  // need a cMoon to engage at all (no solo-queue-of-one workaround removes that requirement — see
  // consider.post.js's own isRaidBoss:false filter for a cMoon-less player) and are exempt from
  // the solo spawn cap.
  let cMoonRaidCountdown = null
  if (config?.cMoonEnemyBattlesEnabled) {
    if (!cmoonUser?.allowCMoonEnemyPopups) {
      cMoonRaidCountdown = { enabled: true, optedOut: true, needsCMoon: false, noneAvailable: false, nextAvailableAt: null }
    } else if (!cmoonUser?.cMoonId) {
      cMoonRaidCountdown = { enabled: true, optedOut: false, needsCMoon: true, noneAvailable: false, nextAvailableAt: null }
    } else {
      let nextAvailableAt = null
      const cooldownMinutes = config?.cMoonRaidBattlePopupCooldownMinutes ?? 0
      if (cooldownMinutes > 0 && cmoonUser?.lastCMoonRaidPopupAt) {
        const nextAllowed = new Date(cmoonUser.lastCMoonRaidPopupAt.getTime() + cooldownMinutes * 60 * 1000)
        if (nextAllowed > now) nextAvailableAt = nextAllowed
      }

      const raidBosses = await db.cMoonEnemyMember.findMany({
        // defeatedAt (SHARED_POOL-only "at 0 HP" flag, independent of raidDefeatedAt — see that
        // column's own schema comment) must be excluded here too: a member can be BOTH
        // isRaidBoss and SHARED_POOL, and consider.post.js's own candidate query already excludes
        // a defeatedAt member from being offered at all, raid or not. Without this, this
        // countdown could say "available now" for a boss the real popup would never offer.
        where: { active: true, isRaidBoss: true, defeatedAt: null, faction: { active: true } },
        select: { id: true, minPriorDefeats: true, raidOneTime: true, raidCooldownMinutes: true, raidDefeatedAt: true },
      })
      // Same SOLO-win-only gate consider.post.js applies to a raid-boss candidate's
      // minPriorDefeats — a shared raid win must not unlock a harder boss faster than someone's
      // own solo record would.
      const personalSoloWinCount = raidBosses.length
        ? await db.cMoonEnemyBattle.count({ where: { userId, outcome: 'WIN', raidId: null } })
        : 0
      const eligibleIds = raidBosses.filter(m => m.minPriorDefeats <= personalSoloWinCount).map(m => m.id)
      const riddles = eligibleIds.length
        ? await db.cMoonRiddle.findMany({
            where: { kind: 'BOSS_LORE', active: true, enemyMemberId: { in: eligibleIds } },
            select: { enemyMemberId: true, solvedAt: true },
          })
        : []
      const riddleSolvedByEnemyId = new Map(riddles.map(r => [r.enemyMemberId, !!r.solvedAt]))

      const slot = nextRaidBossSlotAt({ bosses: raidBosses, personalSoloWinCount, riddleSolvedByEnemyId, popupNextAvailableAt: nextAvailableAt }, now.getTime())
      cMoonRaidCountdown = {
        enabled: true, optedOut: false, needsCMoon: false, noneAvailable: slot.noneAvailable,
        nextAvailableAt: slot.nextAvailableAt ? slot.nextAvailableAt.toISOString() : null,
      }
    }
  }

  return {
    holidayEvents: holidayEvents.map((row) => ({
      id: row.id,
      name: row.name,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString()
    })),
    czoneSearches: czoneSearches.map((row) => ({
      id: row.id,
      name: row.name,
      linkInOnboarding: row.linkInOnboarding,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString()
    })),
    czoneContests: czoneContests.map((row) => {
      let status = 'closed'
      if (row.startDate <= now && row.endDate >= now) {
        status = 'submission'
      } else if (row.endVotingDate && row.endDate < now && row.endVotingDate >= now) {
        status = 'voting'
      } else if (row.distributedAt) {
        status = 'distributed'
      }

      return {
        id: row.id,
        name: row.name,
        startDate: row.startDate.toISOString(),
        endDate: row.endDate.toISOString(),
        endVotingDate: row.endVotingDate ? row.endVotingDate.toISOString() : null,
        distributedAt: row.distributedAt ? row.distributedAt.toISOString() : null,
        status
      }
    }),
    cMoonEnemyCountdown,
    cMoonRaidCountdown
  }
})
