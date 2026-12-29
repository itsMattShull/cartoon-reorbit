// server/utils/achievements.js
import { prisma } from '../../server/prisma.js'
import { mintQueue } from '../../server/utils/queues.js'
import { announceAchievement, assignDiscordRoleByName } from '../../server/utils/discord.js'
import { getWordleWinCount, getWordleCurrentStreak } from '../../server/utils/wordle.js'
import { getOgGtoonsWinCount } from '../../server/utils/ogGtoonWins.js'
import { createMemoClient } from './memoClient.js'
import { announceCMoonRankUp } from './cmoonDiscordEvents.js'
import { maybeRecordCMoonPrestigeRankReach } from './cmoonPrestigeRankTiers.js'

let cachedAchievements     = null
let cachedAchievementsTime = 0
const ACHIEVEMENTS_TTL_MS  = 10 * 60 * 1000  // 10 minutes

function toIntOrNull(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

async function hasCumulativeActivityDays(db, userId, requiredDays) {
  const days = Math.floor(Number(requiredDays || 0))
  if (!Number.isFinite(days) || days <= 0) return true

  const count = await db.userDailyActivity.count({ where: { userId } })
  return count >= days
}

export async function evaluateUserAgainstAchievement(client, userId, ach) {
  const db = client || prisma
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, createdAt: true, cMoonId: true, cMoonPoints: true } })
  if (!user) {
    // console.log('[achievements] evaluate: user not found', { userId, ach: ach?.slug || ach?.id })
    return false
  }


  // Points
  if (ach.pointsGte != null) {
    const up = await db.userPoints.findUnique({ where: { userId } })
    const pts = up?.points || 0
    if (pts < ach.pointsGte) {
      // console.log('[achievements] evaluate: fail points', { userId, ach: achKey, have: pts, need: ach.pointsGte })
      return false
    }
    // console.log('[achievements] evaluate: pass points', { userId, ach: achKey, have: pts, need: ach.pointsGte })
  }

  // Total cToons (exclude burned)
  if (ach.totalCtoonsGte != null) {
    const total = await db.userCtoon.count({ where: { userId, burnedAt: null } })
    if (total < ach.totalCtoonsGte) {
      // console.log('[achievements] evaluate: fail totalCtoons', { userId, ach: achKey, have: total, need: ach.totalCtoonsGte })
      return false
    }
    // console.log('[achievements] evaluate: pass totalCtoons', { userId, ach: achKey, have: total, need: ach.totalCtoonsGte })
  }

  // Unique cToons (exclude burned)
  if (ach.uniqueCtoonsGte != null) {
    const uniq = await db.userCtoon.findMany({
      where: { userId, burnedAt: null },
      distinct: ['ctoonId'],
      select: { ctoonId: true }
    })
    if (uniq.length < ach.uniqueCtoonsGte) {
      // console.log('[achievements] evaluate: fail uniqueCtoons', { userId, ach: achKey, have: uniq.length, need: ach.uniqueCtoonsGte })
      return false
    }
    // console.log('[achievements] evaluate: pass uniqueCtoons', { userId, ach: achKey, have: uniq.length, need: ach.uniqueCtoonsGte })
  }

  // Auctions won (closed with winner)
  if (ach.auctionsWonGte != null) {
    // cToon auctions only: a sealed-pack auction (trivially repeatable between two accounts) must not feed achievements.
    const won = await db.auction.count({
      where: { winnerId: userId, status: 'CLOSED', kind: 'CTOON' }
    })
    if (won < ach.auctionsWonGte) return false
  }

  // Auctions created (closed with winner)
  if (ach.auctionsCreatedGte != null) {
    const created = await db.auction.count({
      where: { creatorId: userId, status: 'CLOSED', winnerId: { not: null }, kind: 'CTOON' }
    })
    if (created < ach.auctionsCreatedGte) return false
  }

  // Accepted trades (initiator or recipient)
  if (ach.tradesAcceptedGte != null) {
    const trades = await db.tradeOffer.count({
      where: {
        status: 'ACCEPTED',
        OR: [{ initiatorId: userId }, { recipientId: userId }]
      }
    })
    if (trades < ach.tradesAcceptedGte) return false
  }

  // Accepted cToon suggestions
  if (ach.ctoonSuggestionsAcceptedGte != null) {
    const accepted = await db.ctoonUserSuggestion.count({
      where: { userId, status: 'ACCEPTED' }
    })
    if (accepted < ach.ctoonSuggestionsAcceptedGte) return false
  }

  // TKO round wins (counted rounds only)
  if (ach.tkoWinsGte != null) {
    const wins = await db.tkoRound.count({
      where: { winnerUserId: userId, counted: true }
    })
    if (wins < ach.tkoWinsGte) return false
  }

  // cMoon Enemy Battles wins (lifetime, across every cMoon this user has ever belonged to —
  // CMoonEnemyBattle.userId is never cleared on a cMoon change, unlike the per-cMoon rank ladder).
  // Counted regardless of cMoon membership — even a battle with no cMoonId (see that column's own
  // schema comment) still counts as a real defeated enemy for this criterion.
  if (ach.cmoonMonstersDefeatedGte != null) {
    const wins = await db.cMoonEnemyBattle.count({
      where: { userId, outcome: 'WIN' }
    })
    if (wins < ach.cmoonMonstersDefeatedGte) return false
  }

  // Same lifetime WIN-count shape as cmoonMonstersDefeatedGte, each scoped to one CMoonEnemyRank
  // tier via the enemyMember relation — lets an admin require e.g. "10 Underbosses" specifically.
  if (ach.cmoonGoonsDefeatedGte != null) {
    const wins = await db.cMoonEnemyBattle.count({
      where: { userId, outcome: 'WIN', enemyMember: { rank: 'GOON' } }
    })
    if (wins < ach.cmoonGoonsDefeatedGte) return false
  }
  if (ach.cmoonEnforcersDefeatedGte != null) {
    const wins = await db.cMoonEnemyBattle.count({
      where: { userId, outcome: 'WIN', enemyMember: { rank: 'ENFORCER' } }
    })
    if (wins < ach.cmoonEnforcersDefeatedGte) return false
  }
  if (ach.cmoonUnderbossesDefeatedGte != null) {
    const wins = await db.cMoonEnemyBattle.count({
      where: { userId, outcome: 'WIN', enemyMember: { rank: 'UNDERBOSS' } }
    })
    if (wins < ach.cmoonUnderbossesDefeatedGte) return false
  }
  if (ach.cmoonFinalBossesDefeatedGte != null) {
    const wins = await db.cMoonEnemyBattle.count({
      where: { userId, outcome: 'WIN', enemyMember: { rank: 'FINAL_BOSS' } }
    })
    if (wins < ach.cmoonFinalBossesDefeatedGte) return false
  }

  // Wordle crown wins (total lifetime)
  if (ach.wordleWinsGte != null) {
    const wins = await getWordleWinCount(db, userId)
    if (wins < ach.wordleWinsGte) return false
  }

  // Wordle current consecutive crown streak
  if (ach.wordleCurrentStreakGte != null) {
    const streak = await getWordleCurrentStreak(db, userId)
    if (streak < ach.wordleCurrentStreakGte) return false
  }

  // Best Flappy Powerpuff score. Only ranked runs ever write a score row, so unlimited
  // free play cannot farm this.
  if (ach.flappyBestScoreGte != null) {
    const best = await db.flappyPowerpuffScore.aggregate({
      where: { userId },
      _max: { score: true }
    })
    if ((best._max.score ?? 0) < ach.flappyBestScoreGte) return false
  }

  // OG gToons PvP wins (lifetime). Same definition of a win as the OG gToons leaderboard — see
  // server/utils/ogGtoonWins.js — so the count a player sees on their stats is the one checked here.
  if (ach.ogGtoonsWinsGte != null) {
    const wins = await getOgGtoonsWinCount(db, userId)
    if (wins < ach.ogGtoonsWinsGte) return false
  }

  // Henry Orbit's Recyclon: lifetime count of cToons recycled/donated to the Recyclon account.
  if (ach.recyclonDonationsGte != null) {
    const donations = await db.recyclonRecycle.count({ where: { userId } })
    if (donations < ach.recyclonDonationsGte) return false
  }

  // Points contributed to the user's CURRENT cMoon. Only meaningful paired with
  // cMoonRankId (below) — evaluated on its own it would just be "any cMoon member with
  // enough contribution," which isn't a real use case in the admin UI.
  if (ach.cMoonPointsGte != null) {
    if ((user.cMoonPoints || 0) < ach.cMoonPointsGte) return false
  }

  // cMoon rank reward: this achievement only applies to members of the specific cMoon that
  // rank belongs to (unlike every other criterion above, which is evaluated the same way
  // regardless of the user's faction).
  if (ach.cMoonRankId) {
    if (!ach.cMoonRank || user.cMoonId !== ach.cMoonRank.cMoonId) return false
  }

  // Cumulative active days based on activity logs
  if (ach.cumulativeActiveDaysGte != null) {
    const ok = await hasCumulativeActivityDays(db, userId, ach.cumulativeActiveDaysGte)
    if (!ok) return false
  }

  // User created before a given date
  if (ach.userCreatedBefore) {
    const cutoff = new Date(ach.userCreatedBefore)
    const created = user.createdAt ? new Date(user.createdAt) : null
    if (!created || !(created < cutoff)) {
      // console.log('[achievements] evaluate: fail createdBefore', { userId, ach: achKey, userCreatedAt: created?.toISOString?.(), cutoff: cutoff.toISOString() })
      return false
    }
    // console.log('[achievements] evaluate: pass createdBefore', { userId, ach: achKey, userCreatedAt: created.toISOString(), cutoff: cutoff.toISOString() })
  }

  // Required cToon ownership (must own at least one non-burned copy of each)
  const reqCtoons = Array.isArray(ach.requiredCtoons) ? ach.requiredCtoons : []
  for (const rc of reqCtoons) {
    const owned = await db.userCtoon.findFirst({ where: { userId, ctoonId: rc.ctoonId, burnedAt: null } })
    if (!owned) return false
  }

  // Set completion (AND across all sets)
  const setsReq = Array.isArray(ach.setsRequired) ? ach.setsRequired.filter(Boolean) : []
  for (const setName of setsReq) {
    const setCtoons = await db.ctoon.findMany({ where: { set: setName }, select: { id: true } })
    const setIds = setCtoons.map(c => c.id)
    if (setIds.length === 0) {
      // console.log('[achievements] evaluate: fail set empty', { userId, ach: achKey, set: setName })
      return false
    }
    const ownedDistinct = await db.userCtoon.findMany({
      where: { userId, burnedAt: null, ctoonId: { in: setIds } },
      distinct: ['ctoonId'],
      select: { ctoonId: true }
    })
    if (ownedDistinct.length < setIds.length) {
      // console.log('[achievements] evaluate: fail set missing', { userId, ach: achKey, set: setName, have: ownedDistinct.length, need: setIds.length })
      return false
    }
    // console.log('[achievements] evaluate: pass set', { userId, ach: achKey, set: setName })
  }

  // console.log('[achievements] evaluate: success', { userId, ach: achKey })
  return true
}

async function getOrCreateUserPoints(tx, userId) {
  const up = await tx.userPoints.findUnique({ where: { userId } })
  if (up) return up
  return await tx.userPoints.create({ data: { userId, points: 0 } })
}

// Grants a reward bundle (points + backgrounds + avatars + a cMoon cZone border, transactionally)
// to a user. Shared by the auto-grant path (awardAchievementToUser), the claim-your-prize path
// (claimAchievementReward), and cMoon affinity level-ups (server/api/cmoon/[id]/contribute.post.js)
// so all three grant exactly the same way — one reward-granting path rather than a parallel one
// per feature. cToon mint jobs are NOT enqueued here — mintQueue.add isn't rollback-safe, so the
// caller must only enqueue the returned `ctoonJobs` after its transaction has committed (see
// enqueueCtoonJobs).
export async function grantRewardInTx(tx, userId, reward, method, packSource = 'CMOON_ENEMY_REWARD') {
  const summary = { points: 0, backgrounds: 0, avatars: 0, border: false, glow: false, ctoonJobs: [], packs: 0, packGrants: [] }
  if (!reward) return summary

  // Points
  const points = toIntOrNull(reward.points)
  if (points && points > 0) {
    await getOrCreateUserPoints(tx, userId)
    const updated = await tx.userPoints.update({ where: { userId }, data: { points: { increment: points } } })
    await tx.pointsLog.create({ data: { userId, points, total: updated.points, method, direction: 'increase' } })
    summary.points = points
  }

  // Backgrounds
  const bgIds = [...new Set((reward.backgrounds || []).map(b => b.backgroundId))]
  if (bgIds.length) {
    const existing = await tx.userBackground.findMany({
      where: { userId, backgroundId: { in: bgIds } },
      select: { backgroundId: true }
    })
    const existingSet = new Set(existing.map(b => b.backgroundId))
    const newBgIds = bgIds.filter(id => !existingSet.has(id))
    summary.backgrounds = newBgIds.length
    if (newBgIds.length) {
      await tx.userBackground.createMany({
        data: newBgIds.map(backgroundId => ({ userId, backgroundId, source: method })),
        skipDuplicates: true
      })
    }
  }

  // Avatars — same shape as backgrounds above, against the restricted Avatar catalog.
  const avatarIds = [...new Set((reward.avatars || []).map(a => a.avatarId))]
  if (avatarIds.length) {
    const existing = await tx.userAvatar.findMany({
      where: { userId, avatarId: { in: avatarIds } },
      select: { avatarId: true }
    })
    const existingSet = new Set(existing.map(a => a.avatarId))
    const newAvatarIds = avatarIds.filter(id => !existingSet.has(id))
    summary.avatars = newAvatarIds.length
    if (newAvatarIds.length) {
      await tx.userAvatar.createMany({
        data: newAvatarIds.map(avatarId => ({ userId, avatarId, source: method })),
        skipDuplicates: true
      })
    }
  }

  // cMoon border — idempotent grant of a persistent cZone border for one cMoon (upsert rather
  // than create+catch, since re-granting an already-owned border must be a silent no-op, not an
  // error). reward.borderEffectId snapshots which CZoneEffect this border is styled with (see
  // UserCMoonBorder.effectId's schema comment) — set on `update` too, not just `create`, so
  // reaching a LATER, higher affinity level with a different assigned effect moves an already-
  // owned border up to that newer styling rather than leaving it frozen at whatever the first
  // grant happened to be. A caller with no effect to snapshot (or the legacy pre-CZoneEffect
  // callers) simply omits/nulls reward.borderEffectId, which is exactly the "no effect" state
  // resolveBorderStyle already falls back from.
  if (reward.borderCMoonId) {
    await tx.userCMoonBorder.upsert({
      where: { userId_cMoonId: { userId, cMoonId: reward.borderCMoonId } },
      create: { userId, cMoonId: reward.borderCMoonId, effectId: reward.borderEffectId || null },
      update: { effectId: reward.borderEffectId || null }
    })
    summary.border = true
  }

  // cMoon glow — same idempotent-ownership shape as the border above, but a separate cosmetic:
  // border colors the whole cZone container, glow is a pulsing colored glow around it. A member
  // can own both from different levels/cMoons, but only one can be equipped/displayed at a time
  // (see server/api/czone/border.post.js and glow.post.js, which each clear the other's equip
  // field) — ownership here is independent of that display choice. See the border case above for
  // why effectId is set on `update` as well as `create`.
  if (reward.glowCMoonId) {
    await tx.userCMoonGlow.upsert({
      where: { userId_cMoonId: { userId, cMoonId: reward.glowCMoonId } },
      create: { userId, cMoonId: reward.glowCMoonId, effectId: reward.glowEffectId || null },
      update: { effectId: reward.glowEffectId || null }
    })
    summary.glow = true
  }

  // cToons — resolve how many of each can actually be granted (supply-capped), but leave
  // enqueueing the mint jobs to the caller, post-commit.
  for (const rc of (reward.ctoons || [])) {
    const qty = Math.max(1, Number(rc.quantity || 1))
    const minted = await tx.userCtoon.count({ where: { ctoonId: rc.ctoonId } })
    const lim = rc?.ctoon?.quantity
    const canGive = lim == null ? qty : Math.max(0, Math.min(qty, lim - minted))
    if (canGive > 0) {
      summary.ctoonJobs.push({ ctoonId: rc.ctoonId, quantity: canGive, name: rc?.ctoon?.name || rc.ctoonId })
    }
  }

  // Packs — unlike cToons above, these are granted synchronously right here (tx.userPack.create),
  // not queued: a pack has no mint/supply step of its own, so there's nothing to defer post-commit
  // the way mintQueue defers an actual cToon mint. Not dedup'd/ownership-capped like backgrounds/
  // avatars either — every hit grants real new sealed packs, same as several independent CTOON
  // rows each mint their own copies. Tagged by the `packSource` param (never the PURCHASE default)
  // so purchase-limit/analytics queries that key on UserPack.source never see these as a cMart buy
  // — this function has no single natural "claim id" the way CODE/OG_GTOONS_PVP's own grant
  // helpers do (it's shared across many unrelated callers, each passing their own PackSource value
  // — CMOON_ENEMY_REWARD is just the default for the original, oldest caller), so sourceRef/
  // sourceOrdinal are left null here, same as every other reward type this function already grants.
  const packRewards = reward.packs || []
  if (packRewards.length) {
    const packIds = [...new Set(packRewards.map(p => p.packId))]
    const packRows = await tx.pack.findMany({ where: { id: { in: packIds } }, select: { id: true, name: true, imagePath: true } })
    const packById = new Map(packRows.map(p => [p.id, p]))
    const rows = []
    for (const rp of packRewards) {
      const qty = Math.max(1, Number(rp.quantity || 1))
      for (let i = 0; i < qty; i++) rows.push({ userId, packId: rp.packId, opened: false, pricePaid: null, source: packSource })
      summary.packs += qty
      summary.packGrants.push({ packId: rp.packId, name: packById.get(rp.packId)?.name || rp.packId, imagePath: packById.get(rp.packId)?.imagePath || null, quantity: qty })
    }
    // One round trip for every pack copy across every hit reward row, not one `create` per
    // copy — sourceRef/sourceOrdinal are left null on every row here (see comment above), and
    // Postgres treats NULL as distinct in a unique index, so no skipDuplicates is needed.
    await tx.userPack.createMany({ data: rows })
  }

  return summary
}

// Enqueues the mint jobs returned by grantRewardInTx, once the caller's transaction has
// safely committed. Returns the same `{ name, quantity }[]` shape the old inline logic did.
// Exported so any other caller of grantRewardInTx (e.g. cMoon enemy battle wins) can reuse this
// exact post-commit step instead of re-implementing the mintQueue loop.
export async function enqueueCtoonJobs(userId, ctoonJobs, method) {
  const granted = []
  for (const job of ctoonJobs) {
    for (let i = 0; i < job.quantity; i++) {
      await mintQueue.add('mintCtoon', { userId, ctoonId: job.ctoonId, isSpecial: true, method })
    }
    granted.push({ name: job.name, quantity: job.quantity })
  }
  return granted
}

// Grants a cMoon rank if it outranks the user's current rank for that same cMoon. Locks the
// user row (FOR UPDATE) so two concurrent rank-ups for the same user can't both read a stale
// "current rank" and race. Returns { id, name, sortOrder } if a new rank was granted, else null
// (no rank achieved yet — the user's already at/above it, or they've since left that cMoon).
// sortOrder is passed straight through to announceCMoonRankUp's own min-rank floor check.
async function grantCMoonRank(tx, userId, cMoonRankId) {
  const newRank = await tx.cMoonRank.findUnique({
    where: { id: cMoonRankId },
    select: { id: true, name: true, sortOrder: true, cMoonId: true }
  })
  if (!newRank) return null

  const [locked] = await tx.$queryRaw`
    SELECT "cMoonId", "currentCMoonRankId" FROM "User" WHERE id = ${userId} FOR UPDATE
  `
  if (!locked || locked.cMoonId !== newRank.cMoonId) return null

  let currentSortOrder = -Infinity
  if (locked.currentCMoonRankId) {
    const current = await tx.cMoonRank.findUnique({ where: { id: locked.currentCMoonRankId }, select: { sortOrder: true } })
    currentSortOrder = current?.sortOrder ?? -Infinity
  }
  if (newRank.sortOrder <= currentSortOrder) return null

  // Reset the role-grant cursor so syncCMoonDiscordRoles picks up and grants the NEW rank's
  // Discord role too — it's add-only, so the previous rank's role (if any) is left in place.
  await tx.user.update({ where: { id: userId }, data: { currentCMoonRankId: newRank.id, cMoonRankRoleGrantedAt: null } })
  return { id: newRank.id, name: newRank.name, sortOrder: newRank.sortOrder }
}

export async function awardAchievementToUser(client, userId, achievement) {
  const db = client || prisma

  const txResult = await db.$transaction(async (tx) => {
    // Create marker (will throw on duplicate due to unique)
    await tx.achievementUser.create({ data: { achievementId: achievement.id, userId } })

    // Rank grant is independent of isClaimable/rewards below — a rank-up achievement is
    // never claimable (enforced at save time) and may carry no `AchievementReward` row at all.
    const cMoonRank = achievement.cMoonRankId
      ? await grantCMoonRank(tx, userId, achievement.cMoonRankId)
      : null

    // Claimable achievements don't auto-grant a reward — the user picks one of
    // up to 4 options via POST /api/achievements/:id/claim instead.
    if (achievement.isClaimable) {
      return { points: 0, backgrounds: 0, ctoonJobs: [], packs: 0, packGrants: [], cMoonRank }
    }

    // Excludes reward rows owned by a claim option (belt-and-suspenders: isClaimable=false
    // achievements shouldn't have any, but this keeps the two reward tracks unambiguous).
    const reward = await tx.achievementReward.findFirst({
      where: { achievementId: achievement.id, claimOption: null },
      include: {
        ctoons:      { select: { ctoonId: true, quantity: true, ctoon: { select: { quantity: true, name: true } } } },
        backgrounds: { select: { backgroundId: true } },
        packs:       { select: { packId: true, quantity: true } },
      }
    })

    const granted = await grantRewardInTx(tx, userId, reward, `achievement:${achievement.slug}`, 'ACHIEVEMENT')
    return { ...granted, cMoonRank }
  })

  const ctoons = await enqueueCtoonJobs(userId, txResult.ctoonJobs, 'ACHIEVEMENT')
  const awardSummary = { points: txResult.points, ctoons, backgrounds: txResult.backgrounds, packs: txResult.packGrants, cMoonRank: txResult.cMoonRank }

  // Non-transactional side-effects. cMoon-rank Discord roles are deliberately NOT granted
  // here — they go through the nightly syncCMoonDiscordRoles reconciliation cron instead,
  // the same add-only convention the base cMoon role already uses (see server/utils/discord.js
  // and server/cron/jobHandlers.js), so this stays the achievement-role convention
  // (assign by name, synchronously) without also inventing a second synchronous, snowflake-
  // based grant path here.
  let assignedRoleName = null
  if (achievement?.discordRoleName) {
    try {
      assignedRoleName = await assignDiscordRoleByName(db, userId, achievement.discordRoleName)
    } catch {}
  }

  if (achievement?.notifyDiscord) {
    try {
      await announceAchievement(db, userId, achievement.title, awardSummary, assignedRoleName)
    } catch {}
  }

  // Separate from the achievement-channel announcement above (achievementDiscordChannelId) —
  // this posts to the player's OWN cMoon team channel instead, gated on its own admin toggle
  // (GlobalGameConfig.cMoonRankUpAnnounceEnabled), so a team can celebrate the promotion in its
  // own channel regardless of whether this achievement also notifies the global one.
  if (awardSummary.cMoonRank?.name) {
    announceCMoonRankUp(userId, awardSummary.cMoonRank.name, awardSummary.cMoonRank.sortOrder).catch(() => {})
  }
}

export async function processAchievementsForUser(userId) {
  // Only process active + non-banned users
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, active: true, banned: true, cMoonId: true } })
  if (!user) {
    // console.log('[achievements] process: skip no user', { userId })
    return { awarded: 0 }
  }
  if (!user.active || user.banned) {
    // console.log('[achievements] process: skip inactive/banned', { userId, active: user.active, banned: user.banned })
    return { awarded: 0 }
  }

  // Prestige-exclusive rank ladder (server/utils/cmoonPrestigeRankTiers.js) — piggybacks on this
  // function's own existing trigger set (the cMoonPoints-aggregate cron, a solo/raid win, a TKO
  // win) rather than needing a trigger of its own; no-ops instantly for anyone not currently a
  // member of a prestige cMoon. Deliberately swallowed: a failure here must never block the
  // achievement loop below from running for this same user.
  await maybeRecordCMoonPrestigeRankReach(userId).catch((err) => {
    console.error('[achievements] maybeRecordCMoonPrestigeRankReach failed:', { userId, error: err?.message })
  })

  if (!cachedAchievements || Date.now() - cachedAchievementsTime > ACHIEVEMENTS_TTL_MS) {
    cachedAchievements     = await prisma.achievement.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      include: {
        requiredCtoons: { select: { ctoonId: true } },
        cMoonRank:      { select: { id: true, cMoonId: true, sortOrder: true } },
      }
    })
    cachedAchievementsTime = Date.now()
  }
  const achievements = cachedAchievements

  // Everything this user already has, in ONE query (this used to be an achievementUser lookup per
  // achievement), and a per-pass memo so the same user/points/cToon-count reads that many
  // achievements share are executed once instead of once per achievement.
  const owned = new Set(
    (await prisma.achievementUser.findMany({ where: { userId }, select: { achievementId: true } }))
      .map(r => r.achievementId)
  )
  const memo = createMemoClient(prisma)

  let awarded = 0
  for (const ach of achievements) {
    // Cheap, in-memory pre-filter before either DB round trip below: a cMoon-rank achievement
    // only ever applies to members of the specific cMoon that rank belongs to (the same rule
    // evaluateUserAgainstAchievement enforces), so skip it immediately for every other member
    // instead of paying a full evaluate call for it. Without this, a universal rank tier's
    // N-cMoons-worth of auto-provisioned achievements (see server/utils/cmoonRankTiers.js) would
    // mean nearly all of them are wasted work for any given user — only one cMoon's copy is ever
    // relevant to them at a time.
    if (ach.cMoonRankId && ach.cMoonRank && ach.cMoonRank.cMoonId !== user.cMoonId) {
      continue
    }

    // Skip if already achieved
    if (owned.has(ach.id)) continue

    const ok = await evaluateUserAgainstAchievement(memo, userId, ach)
    if (!ok) continue

    try {
      // The award itself runs on the real client (its transaction and writes must not be memoized).
      await awardAchievementToUser(prisma, userId, ach)
      awarded++
      owned.add(ach.id)
      // An award can change what later achievements see (points, cToons, cMoon rank), so drop
      // the memoized reads before evaluating the next one.
      memo.clear()
    } catch (err) {
      // uniqueness or other issue — skip; continue others
    }
  }

  // console.log('[achievements] process: complete', { userId, awarded })
  return { awarded }
}

export class AchievementClaimError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

// User picks exactly one of an achievement's claim options. The unique
// constraint on AchievementClaim(achievementId, userId) is the atomic guard
// against double-claiming (concurrent double-submit both racing to insert —
// the second insert throws P2002 and is treated as ALREADY_CLAIMED here).
export async function claimAchievementReward(userId, achievementId, optionId) {
  const achieved = await prisma.achievementUser.findUnique({
    where: { achievementId_userId: { achievementId, userId } },
  })
  if (!achieved) throw new AchievementClaimError('NOT_UNLOCKED')

  const ach = await prisma.achievement.findUnique({
    where: { id: achievementId },
    select: { isClaimable: true, cMoonRankTierId: true, cMoonRank: { select: { cMoon: { select: { isPrestigeCMoon: true } } } } },
  })
  if (!ach?.isClaimable) throw new AchievementClaimError('NOT_CLAIMABLE')
  // A prestige cMoon's own copy of this tier is exempt from the cross-cMoon guard below — see
  // that check's own comment for why it exists at all. Prestiging resets cMoonPoints to 0 and
  // (by design) lets a player re-climb the universal ladder from scratch in their new cMoon, so
  // re-claiming the SAME tier's reward there is the intended, repeatable payoff of prestiging
  // again — not the cMoon-hopping exploit that guard was built to close.
  const isPrestigeCMoonTier = !!ach.cMoonRank?.cMoon?.isPrestigeCMoon

  const option = await prisma.achievementClaimOption.findUnique({
    where: { id: optionId },
    include: {
      reward: {
        include: {
          ctoons:      { select: { ctoonId: true, quantity: true, ctoon: { select: { quantity: true, name: true } } } },
          backgrounds: { select: { backgroundId: true } },
          packs:       { select: { packId: true, quantity: true } },
        }
      }
    },
  })
  // Load-bearing anti-abuse check: without this a user could unlock a cheap achievement and
  // then claim an option that belongs to a different, more valuable achievement's option list.
  if (!option || option.achievementId !== achievementId) throw new AchievementClaimError('INVALID_OPTION')

  let txResult
  try {
    txResult = await prisma.$transaction(async (tx) => {
      // A universal rank tier's reward is meant to be claimed ONCE, ever — but each cMoon gets
      // its own copy of the tier's achievement (see server/utils/cmoonRankTiers.js), and
      // User.cMoonPoints restarts on every cMoon reassignment, so without this guard a player
      // could hop cMoon A -> B -> C, re-earn each cMoon's copy of the same tier from zero, and
      // re-claim the "universal" reward again in every cMoon visited. The advisory lock (keyed
      // to this user+tier, released automatically at transaction end) closes the race where two
      // concurrent claims — one against cMoon A's achievement, one against cMoon B's — could
      // otherwise both read zero prior claims before either commits.
      if (ach.cMoonRankTierId && !isPrestigeCMoonTier) {
        // $executeRaw, not $queryRaw: pg_advisory_xact_lock returns void, and Prisma's $queryRaw
        // can't deserialize a void column ("Failed to deserialize column of type 'void'"), which
        // made every cMoon-rank-tier claim fail with a 500 before this fix — pre-existing, found
        // while wiring up the rank-reveal modal to this same claim path.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${userId}:${ach.cMoonRankTierId}`}))`
        // Excludes a prior claim on THIS SAME achievement — that case is a same-cMoon
        // double-submit retry, not a cross-cMoon re-claim, and must fall through to the
        // ordinary create() below so it reports ALREADY_CLAIMED (via the unique constraint),
        // not the more alarming, and here simply wrong, "claimed in another cMoon" message.
        const alreadyClaimedTier = await tx.achievementClaim.count({
          where: { userId, achievementId: { not: achievementId }, achievement: { cMoonRankTierId: ach.cMoonRankTierId } },
        })
        if (alreadyClaimedTier > 0) throw new AchievementClaimError('TIER_ALREADY_CLAIMED')
      }

      await tx.achievementClaim.create({ data: { achievementId, userId, optionId } })
      return grantRewardInTx(tx, userId, option.reward, `achievementClaim:${achievementId}`, 'ACHIEVEMENT')
    })
  } catch (err) {
    if (err instanceof AchievementClaimError) throw err
    if (err?.code === 'P2002') throw new AchievementClaimError('ALREADY_CLAIMED')
    throw err
  }

  // Minting is not transactional (queue add can't roll back), so it runs after
  // the claim row has safely committed — same pattern as awardAchievementToUser.
  const ctoons = await enqueueCtoonJobs(userId, txResult.ctoonJobs, 'ACHIEVEMENT_CLAIM')

  // Read-only and unrelated to the reward grant, so it stays outside the transaction above.
  // Scoped strictly to this same `userId` — never client-suppliable — so a claim can only ever
  // surface the caller's own cMoon effect, never another user's.
  const claimant = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      cMoon: {
        select: {
          effectType: true,
          customJoinEffect: { select: { backgroundColor: true, vignette: true, imagePath: true, text: true, textColor: true, textPosition: true } },
        },
      },
    },
  })
  const cMoonEffectType = claimant?.cMoon?.effectType || null
  const cMoonCustomJoinEffect = claimant?.cMoon?.customJoinEffect || null

  return { label: option.label, points: option.reward.points, ctoons, backgrounds: txResult.backgrounds, packs: txResult.packGrants, cMoonEffectType, cMoonCustomJoinEffect }
}
