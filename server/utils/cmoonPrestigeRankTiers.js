// server/utils/cmoonPrestigeRankTiers.js
//
// The prestige-exclusive rank ladder — see CMoonPrestigeRankTier's own schema comment for the
// full "how this differs from the universal CMoonRankTier ladder and from CMoonPrestigeLevel"
// explanation. In short: an admin authors ONE global ladder here, exactly like the universal one
// (server/utils/cmoonRankTiers.js), but it is mirrored ONLY onto cMoons flagged isPrestigeCMoon —
// provisioned the moment a cMoon turns that flag on, deprovisioned the moment it turns it off.
//
// Deliberately NOT routed through the Achievement engine the universal ladder uses — that engine
// is a shared, 15+-criteria model with its own admin-form validation rules (see Achievement's own
// schema comment on cMoonRankId/isClaimable), and reusing it here would mean extending that
// delicate shared surface for a feature that would also need to add avatar-bundle support to it
// (see cmoonPrestigeRankRewardBundle.js's own comment). So this ladder is self-contained: its own
// reach/claim functions (maybeRecordCMoonPrestigeRankReach / claimCMoonPrestigeRankReward),
// called from the exact same trigger point the Achievement engine's own
// processAchievementsForUser already is (see that function in server/utils/achievements.js) —
// every existing path that re-evaluates a user's achievements after their cMoonPoints might have
// changed (the periodic cron, a solo/raid win, a TKO win) automatically re-evaluates this ladder
// too, for free.
//
// Reaching a tier and claiming its reward are deliberately split (CMoonPrestigeRankClaim's
// reachedAt vs optionId/claimedAt), same "unlock now, pick-your-prize later" shape
// AchievementUser/AchievementClaim already keep for the universal ladder's own claim-choice.
// Every tier threshold crossed gets its own row — no skip-ahead the way
// User.currentCMoonPrestigeRankId's single "current rank" pointer summarizes it for display — so
// a player who jumps several thresholds in one point gain, or just hasn't claimed yet, can still
// claim each tier's reward independently later.
import { prisma } from '../prisma.js'
import { grantRewardInTx, enqueueCtoonJobs } from './achievements.js'
// Pure validation (name/threshold) lives in its own import-free module so it can be
// unit-tested directly without pulling in Prisma/BullMQ/Discord via achievements.js above — see
// that file's own header comment. Re-exported here so every existing call site (the admin CRUD
// endpoints) can keep importing from this file.
export { PRESTIGE_RANK_THRESHOLD_MAX, parsePrestigeRankTierBody } from './cmoonPrestigeRankValidation.js'

export class PrestigeRankClaimError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

async function provisionTierForOneCMoon(tx, tierId, cMoonId) {
  // Nothing to update on an existing row — a tier's own name/threshold/options live on
  // CMoonPrestigeRankTier itself (unlike the universal ladder's CMoonRank, which denormalizes
  // name/sortOrder onto each per-cMoon copy for its own achievement-title wiring); this mirror
  // row is purely "this cMoon's ladder includes this tier," so upsert's update branch is a no-op.
  await tx.cMoonPrestigeRank.upsert({
    where: { cMoonId_tierId: { cMoonId, tierId } },
    create: { cMoonId, tierId },
    update: {},
  })
}

// Provisions one tier's CMoonPrestigeRank for every CURRENTLY prestige-flagged cMoon — called
// right after that tier is created or edited, so a brand-new/changed rung is immediately
// climbable in every prestige cMoon rather than waiting for one of them to be re-flagged.
export async function provisionTierAcrossPrestigeCMoons(tierId) {
  await prisma.$transaction(async (tx) => {
    const tier = await tx.cMoonPrestigeRankTier.findUnique({ where: { id: tierId }, select: { id: true } })
    if (!tier) return
    const cmoons = await tx.cMoon.findMany({ where: { isPrestigeCMoon: true }, select: { id: true } })
    for (const cmoon of cmoons) await provisionTierForOneCMoon(tx, tierId, cmoon.id)
  }, { timeout: 30_000 })
}

// Provisions EVERY existing tier's rank for one cMoon — called when that cMoon's isPrestigeCMoon
// flips on (at creation or via the admin edit endpoint), so its ladder is immediately complete.
export async function provisionAllPrestigeTiersForCMoon(cMoonId) {
  await prisma.$transaction(async (tx) => {
    const tiers = await tx.cMoonPrestigeRankTier.findMany({ select: { id: true } })
    for (const tier of tiers) await provisionTierForOneCMoon(tx, tier.id, cMoonId)
  }, { timeout: 30_000 })
}

// Called when a cMoon's isPrestigeCMoon flips OFF — this cMoon is no longer a prestige
// destination, so its mirrored ladder has nothing left to be "the prestige ladder" for. Deleting
// these rows cascades User.currentCMoonPrestigeRankId to null for anyone who held one (see that
// field's own onDelete: SetNull), which is the correct behavior: a rank earned on a ladder that
// no longer exists for this cMoon isn't a real rank anymore.
export async function deprovisionCMoonPrestigeRanks(cMoonId) {
  await prisma.cMoonPrestigeRank.deleteMany({ where: { cMoonId } })
}

// Whether a tier can be safely deleted: false the instant any player has EVER reached it (has a
// CMoonPrestigeRankClaim row for it, claimed or still pending) — never silently take away an
// earned rank or a reward a player is still entitled to claim, same "Restrict"-style caution
// CMoonPrizeCtoon's own ctoon FK and the universal ladder's tierEarnedCount already take
// elsewhere in this codebase.
export async function tierHolderCount(tierId) {
  return prisma.cMoonPrestigeRankClaim.count({ where: { tierId } })
}

// Deletes a tier and every cMoon's mirror of it — but only after RE-CHECKING holder count inside
// the same transaction as the delete, closing the TOCTOU window between the admin endpoint's own
// earlier tierHolderCount() call and this call: a player can reach this exact tier
// (maybeRecordCMoonPrestigeRankReach, its own concurrent transaction) in that gap, and without
// this recheck the delete would proceed anyway, cascading their just-earned claim row away with
// no trace. Returns `{ ok: false, holders }` instead of deleting if the recheck finds a holder
// (the caller maps this to the same 409 the earlier check already produces); `{ ok: true }` once
// actually deleted. onDelete: Cascade on CMoonPrestigeRankClaim.tier and CMoonPrestigeRank.tier
// means the claim rows and mirror rows (and in turn, via SetNull, any holder's
// currentCMoonPrestigeRankId — reconfirmed empty here) are cleaned up by the database itself; no
// separate deleteMany needed, unlike the universal ladder's own deleteTierAndProvisionedRows,
// whose CMoonRank relation has no such cascade.
export async function deleteTierAndProvisionedRows(tierId) {
  return prisma.$transaction(async (tx) => {
    const holders = await tx.cMoonPrestigeRankClaim.count({ where: { tierId } })
    if (holders > 0) return { ok: false, holders }
    await tx.cMoonPrestigeRankTier.delete({ where: { id: tierId } })
    return { ok: true }
  })
}

// Converts one chosen CMoonPrestigeRankOption row into the duck-typed reward shape
// grantRewardInTx (server/utils/achievements.js) already knows how to grant — the exact same
// shape an AchievementReward row's relations present (plus avatars, which that shape also
// supports but the Achievement engine's own bundle never populates) — so this reuses that
// function's ctoon-supply-cap math, avatar/background ownership dedup, and pack-grant batching
// verbatim instead of re-implementing any of it.
function buildOptionRewardShape(option) {
  return {
    points: option.points ?? undefined,
    ctoons: option.ctoons.map(c => ({ ctoonId: c.ctoonId, quantity: c.quantity, ctoon: c.ctoon })),
    avatars: option.avatars.map(a => ({ avatarId: a.avatarId })),
    backgrounds: option.backgrounds.map(b => ({ backgroundId: b.backgroundId })),
    packs: option.packs.map(p => ({ packId: p.packId, quantity: p.quantity })),
  }
}

// The reach check — called from processAchievementsForUser (server/utils/achievements.js) on
// every one of its existing triggers, so this never needs a trigger path of its own. No-ops
// instantly for anyone not currently a member of a prestige cMoon. Locks the user row (FOR
// UPDATE) so two concurrent calls for the same user can't both read a stale cMoonPoints/cMoonId
// and race on creating the same claim rows — same guard the universal ladder's own grantCMoonRank
// uses. Creates one pending (unclaimed) CMoonPrestigeRankClaim for EVERY tier whose threshold is
// now met and that doesn't already have one — never just the highest, so no tier's reward is ever
// permanently skipped the way the old single-reward auto-grant's "only the top one" picker used
// to skip lower tiers reached in the same point jump. Advances User.currentCMoonPrestigeRankId to
// the new highest tier reached (display/badge purposes only — see that field's own schema
// comment), same as it always did. Returns the list of newly-reached tiers, or [] if none.
export async function maybeRecordCMoonPrestigeRankReach(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, cMoonId: true, cMoonPoints: true, cMoon: { select: { isPrestigeCMoon: true } } },
  })
  if (!user?.cMoonId || !user.cMoon?.isPrestigeCMoon) return []

  const eligibleRanks = await prisma.cMoonPrestigeRank.findMany({
    where: { cMoonId: user.cMoonId, tier: { pointThreshold: { lte: user.cMoonPoints } } },
    include: { tier: { select: { id: true, sortOrder: true, pointThreshold: true } } },
  })
  if (!eligibleRanks.length) return []

  const newlyReached = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw`
      SELECT "cMoonId", "cMoonPoints", "currentCMoonPrestigeRankId" FROM "User" WHERE id = ${userId} FOR UPDATE
    `
    if (!locked || locked.cMoonId !== user.cMoonId) return []

    const stillEligible = eligibleRanks.filter(r => r.tier.pointThreshold <= locked.cMoonPoints)
    if (!stillEligible.length) return []

    const already = await tx.cMoonPrestigeRankClaim.findMany({
      where: { userId, tierId: { in: stillEligible.map(r => r.tier.id) } },
      select: { tierId: true },
    })
    const alreadySet = new Set(already.map(a => a.tierId))
    const toReach = stillEligible.filter(r => !alreadySet.has(r.tier.id))
    if (!toReach.length) return []

    await tx.cMoonPrestigeRankClaim.createMany({
      data: toReach.map(r => ({ tierId: r.tier.id, userId })),
      skipDuplicates: true,
    })

    const highest = toReach.reduce((a, b) => (a.tier.sortOrder > b.tier.sortOrder ? a : b))
    let currentSortOrder = -Infinity
    if (locked.currentCMoonPrestigeRankId) {
      const currentRank = await tx.cMoonPrestigeRank.findUnique({
        where: { id: locked.currentCMoonPrestigeRankId }, select: { tier: { select: { sortOrder: true } } },
      })
      currentSortOrder = currentRank?.tier?.sortOrder ?? -Infinity
    }
    if (highest.tier.sortOrder > currentSortOrder) {
      await tx.user.update({ where: { id: userId }, data: { currentCMoonPrestigeRankId: highest.id } })
    }

    return toReach.map(r => ({ id: r.tier.id, sortOrder: r.tier.sortOrder }))
  })

  return newlyReached
}

// User picks exactly one of a reached tier's options. The unique constraint on
// CMoonPrestigeRankClaim(tierId, userId) plus the `claimedAt: null` guard on the update below is
// the atomic double-claim guard (concurrent double-submit both racing to claim — the loser's
// updateMany affects zero rows and is treated as ALREADY_CLAIMED here), same shape
// claimAchievementReward (server/utils/achievements.js) uses its unique-constraint race guard for.
export async function claimCMoonPrestigeRankReward(userId, tierId, optionId) {
  const claim = await prisma.cMoonPrestigeRankClaim.findUnique({ where: { tierId_userId: { tierId, userId } } })
  if (!claim) throw new PrestigeRankClaimError('NOT_REACHED')
  if (claim.claimedAt) throw new PrestigeRankClaimError('ALREADY_CLAIMED')

  const option = await prisma.cMoonPrestigeRankOption.findUnique({
    where: { id: optionId },
    include: {
      ctoons: { select: { ctoonId: true, quantity: true, ctoon: { select: { quantity: true, name: true } } } },
      avatars: { select: { avatarId: true } },
      backgrounds: { select: { backgroundId: true } },
      packs: { select: { packId: true, quantity: true } },
    },
  })
  // Load-bearing anti-abuse check: without this a user could reach a cheap tier and then claim
  // an option that belongs to a different, harder-to-reach tier's option list.
  if (!option || option.tierId !== tierId) throw new PrestigeRankClaimError('INVALID_OPTION')

  let txResult
  try {
    txResult = await prisma.$transaction(async (tx) => {
      const { count } = await tx.cMoonPrestigeRankClaim.updateMany({
        where: { tierId, userId, claimedAt: null },
        data: { optionId, claimedAt: new Date() },
      })
      if (count === 0) throw new PrestigeRankClaimError('ALREADY_CLAIMED')
      return grantRewardInTx(tx, userId, buildOptionRewardShape(option), `cmoon-prestige-rank:${tierId}`, 'CMOON_PRESTIGE_RANK')
    })
  } catch (err) {
    if (err instanceof PrestigeRankClaimError) throw err
    throw err
  }

  // Mint jobs are not transactional (same reasoning grantCMoonPrizes/awardAchievementToUser's own
  // calls document) — enqueued only now that the transaction above has safely committed.
  const ctoons = await enqueueCtoonJobs(userId, txResult.ctoonJobs, 'CMOON_PRESTIGE_RANK_CLAIM')

  return { label: option.label, points: option.points, ctoons, backgrounds: txResult.backgrounds, avatars: txResult.avatars, packs: txResult.packGrants }
}
