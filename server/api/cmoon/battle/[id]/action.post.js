// server/api/cmoon/battle/[id]/action.post.js
// Resolves ONE round of an in-progress cMoon Enemy Battle. Body: { action, roundNumber }.
// `action` is the ONLY thing ever trusted from the client — the enemy's move is always rolled
// here, server-side, and every HP change is computed from that roll plus the player's action,
// never from anything the client asserts about the outcome. `roundNumber` is a staleness/replay
// guard (see the atomic claim below), not itself trusted for anything else.
//
// `action` may also be SPECIAL_ACTION ('SPECIAL_ATTACK') — "spend this round firing your cMoon's
// special attack instead of attacking/blocking" (see CMoonSpecialAttack's own schema comment).
// That's the only action requiring server-side gating beyond shape (battle.playerSpecialCharged
// must be true, and the battle's own cMoon must actually have one assigned) — everything else
// about how a special attack changes the fight (damage/heal/paralyze/attack-stat mods) is pure
// arithmetic applied directly below, then folded into the SAME round-resolution call every other
// action already goes through (resolveRound), so a special-attack round still produces a normal
// roundEntry/roundLog shape — just one where the player's own action never lands a lane hit.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { getGlobalConfig } from '@/server/utils/cmoon'
import { grantRewardInTx, enqueueCtoonJobs, processAchievementsForUser } from '@/server/utils/achievements'
import { recomputeCMoonPointsForUsers } from '@/server/cron/cmoon-points-aggregate'
import { announceTeamEnemiesMilestone, checkAndAnnounceSeasonGoalReached, announceSharedPoolBossDefeated } from '@/server/utils/cmoonDiscordEvents'
import {
  isValidPlayerSubmittedAction, resolveRound, rollEnemyRewards, buildGrantableReward,
  serializeBattleForClient, MAX_ROUNDS_SAFETY, HEAL_ON_SUCCESSFUL_BLOCK,
  SPECIAL_ACTION, HIT_STREAK_THRESHOLD, shouldForcePityReward, forcePickOneReward, grantSummaryIsEmpty,
  isAttack, isBlock, pickEffectiveSpecialAttack, SPECIAL_ATTACK_SELECT, applySoloCleanseSelfHeal,
  pickEnemySpecialAttack, enemySpecialAttackRequiredHitStreak, rollCatchAttempt,
  pickEffectiveElement, resolveElementalMultiplierPercent, detectElementShiftsCrossed,
} from '@/server/utils/cmoonEnemyBattle'

// Selected on both the enemy's own element and the player's chosenElement below — just
// otherElementId/kind/value, the only shape resolveElementalMultiplierPercent ever reads (never
// the full CMoonElementMatchup row, same "plain data in, plain data out" stance this whole file's
// DB-free combat math takes).
const ELEMENT_MATCHUPS_SELECT = { select: { otherElementId: true, kind: true, value: true } }

// `user: { chosenSpecialAttack }` — this player's own special-attack choice (see
// User.chosenSpecialAttackId), re-validated against CMoonSpecialAttack.playerChoice by
// pickEffectiveSpecialAttack below rather than ever trusted on its own.
const BATTLE_INCLUDE = {
  enemyMember: {
    include: {
      faction: {
        include: {
          appearEffect: true,
          specialAttack: true,
          taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
        },
      },
      // This member's OWN unique taunts (see CMoonEnemyMemberTaunt) — merged with the faction's
      // shared pool above by mergeTauntPools in cmoonEnemyBattle.js.
      taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
      // This member's OWN special-attack overrides (see pickEnemySpecialAttack in
      // cmoonEnemyBattle.js) — when any exist, they ALWAYS win over the faction's shared
      // specialAttack above, "regardless of their faction's special attack."
      specialAttacks: { include: { specialAttack: true }, orderBy: { sortOrder: 'asc' } },
      // This enemy's own cMoon Element (see CMoonElement/CMoonEnemyMember.elementId's own schema
      // comments) — null unless an admin assigned one, in which case resolveElementalMultiplierPercent
      // below reads its matchupsFrom to see if it's STRONG_AGAINST the player's own element.
      element: { select: { id: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } },
      // This member's own mid-fight element-shift rules (see CMoonEnemyElementShift's own schema
      // comment) — detectElementShiftsCrossed below walks these every round to see if this
      // battle's own currentElementId should move. Ordered so detectElementShiftsCrossed's own
      // "last crossed row wins ties" rule is admin-controlled via sortOrder.
      elementShifts: {
        orderBy: { sortOrder: 'asc' },
        include: { toElement: { select: { id: true, name: true, color: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } } },
      },
    },
  },
  cMoon: { include: { specialAttack: true } },
  user: {
    select: {
      chosenSpecialAttack: { select: SPECIAL_ATTACK_SELECT },
      // `playerChoice` selected here (not just assumed from the FK) so pickEffectiveElement can
      // re-validate it live, same stance chosenSpecialAttack's own playerChoice re-check takes.
      chosenElement: { select: { id: true, playerChoice: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } },
    },
  },
  // This battle's own mid-fight element override, if a shift has already fired on an earlier
  // round (see CMoonEnemyBattle.currentElementId's own schema comment) — null on a fight where
  // nothing has shifted yet. Preferred over enemyMember.element everywhere this battle's own
  // elemental math/display reads "the enemy's element" below.
  currentElement: { select: { id: true, name: true, color: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } },
}

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const battleId = event.context.params?.id
  if (!battleId) throw createError({ statusCode: 400, statusMessage: 'Missing battle id' })

  const body = await readBody(event)
  const playerAction = body?.action
  const submittedRound = Number(body?.roundNumber)
  if (!isValidPlayerSubmittedAction(playerAction)) throw createError({ statusCode: 400, statusMessage: 'Invalid action' })
  if (!Number.isInteger(submittedRound) || submittedRound < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid roundNumber' })
  }
  const isSpecial = playerAction === SPECIAL_ACTION

  const battle = await db.cMoonEnemyBattle.findUnique({ where: { id: battleId }, include: BATTLE_INCLUDE })
  if (!battle || battle.userId !== userId) throw createError({ statusCode: 404, statusMessage: 'Battle not found' })
  if (battle.status !== 'IN_PROGRESS') throw createError({ statusCode: 409, statusMessage: 'This battle has already ended' })

  // Atomically claim this round: only succeeds if the battle is still exactly where the client
  // thinks it is. A stale resubmission (double-click, retried request after a slow response
  // already landed) matches nothing and is rejected — it can never apply a second time.
  const claim = await db.cMoonEnemyBattle.updateMany({
    where: { id: battleId, userId, status: 'IN_PROGRESS', roundNumber: submittedRound },
    data: { lastActionAt: new Date() },
  })
  if (claim.count === 0) throw createError({ statusCode: 409, statusMessage: 'Stale round — reload this battle' })

  if (isSpecial && !battle.playerSpecialCharged) {
    throw createError({ statusCode: 409, statusMessage: 'Your special attack is not charged yet' })
  }
  const playerSpecialAttack = pickEffectiveSpecialAttack(battle.user?.chosenSpecialAttack, battle.cMoon?.specialAttack)
  if (isSpecial && !playerSpecialAttack) {
    throw createError({ statusCode: 409, statusMessage: 'Your cMoon has no special attack assigned' })
  }
  // A paralyzed player can't act at all this round — including firing an already-charged
  // special (see resolveRound's own PARALYZED_ACTION override for the normal 4 moves; this is
  // the equivalent guard for the 5th, since the special's effect applies BEFORE that override
  // would otherwise catch it). The charge itself is untouched — the player tried and failed to
  // act, not chose not to, so it's still there to fire the moment paralysis wears off.
  // CLEANSE_SELF is the one exception: its entire job is curing this player's OWN active
  // paralysis, so blocking it exactly while paralyzed would make the effect permanently
  // unreachable in its primary use case.
  if (isSpecial && battle.playerParalyzedTurns > 0 && playerSpecialAttack?.effectType !== 'CLEANSE_SELF') {
    throw createError({ statusCode: 409, statusMessage: `You're paralyzed and can't act for ${battle.playerParalyzedTurns} more round(s)` })
  }
  // Stamina gate (see CMoonEnemyBattle.playerStamina's own schema comment) — the actual point of
  // the mechanic: an attack submission is flatly rejected once the pool hits 0, forcing at least
  // one block before swinging again. Skipped while paralyzed: that round's action is about to be
  // silently overridden to PARALYZED_ACTION by resolveRound regardless of what was submitted
  // (same as the ordinary 4-move case, which has never rejected a submission on that basis), so
  // rejecting here first would surface the wrong reason for a round that couldn't have cost
  // stamina either way. Never fires when playerMaxStamina <= 0 (mechanic off for this battle).
  if (!isSpecial && isAttack(playerAction) && battle.playerParalyzedTurns <= 0
    && battle.playerMaxStamina > 0 && battle.playerStamina <= 0) {
    throw createError({ statusCode: 409, statusMessage: "You're out of stamina — block to recover before attacking again" })
  }

  const isSharedPool = battle.enemyMember.battleMode === 'SHARED_POOL'
  // Only read when stamina is actually active for this battle — same "don't query for nothing"
  // discipline consider.post.js's own spawn-cap/pity reads already follow.
  const blockCounterDamage = battle.playerMaxStamina > 0
    ? Math.max(0, Number((await getGlobalConfig())?.cMoonEnemyBattleBlockCounterDamage) || 0)
    : 0

  // ── Local working copies of every per-round-mutable field — applied to the DB once, at the
  // bottom, in a single update (or folded into resolveWin/resolveLoss/resolveAbandoned on a
  // terminal round). `enemyHp` is read fresh for SHARED_POOL (another player may have landed a
  // hit since this player's last round) rather than trusted from the battle's own snapshot.
  let playerHp = battle.playerHpRemaining
  let playerAtkBonus = battle.playerAtkBonus
  let enemyAtkBonus = battle.enemyAtkBonus
  let playerParalyzedTurns = battle.playerParalyzedTurns
  let enemyParalyzedTurns = battle.enemyParalyzedTurns
  let playerStamina = battle.playerStamina
  let playerHitStreak = battle.playerHitStreak
  let playerSpecialCharged = battle.playerSpecialCharged
  let enemyHitStreak = battle.enemyHitStreak
  // Running total of real damage THIS battle's own player has dealt — see
  // CMoonEnemyBattle.damageDealt's own schema comment for why this exists (closing the
  // SHARED_POOL "snipe a nearly-dead community boss for a free win" gap). Only ever incremented
  // by damageEnemy()'s own return value, which is 0 whenever the pool was already at 0 the
  // instant that call ran — so a round that merely OBSERVES the enemy already dead (someone
  // else's hit) contributes nothing here, exactly as it should.
  let totalDamageDealt = battle.damageDealt || 0
  // Set true only by a successful CATCH_ATTEMPT roll below — checked BEFORE the ordinary
  // win/loss HP checks further down, since a capture ends the battle regardless of either side's
  // remaining HP (see resolveCapture's own comment on why this is a full sibling of resolveWin/
  // resolveLoss, not a variant of either).
  let captured = false
  const specialEvents = []
  // REFLECT_DAMAGE/SIPHON_HEALTH cast by the PLAYER can't resolve in step 1 below — both need
  // this round's REAL outcome (actual damage dealt, or whether the enemy's own rolled action this
  // round was a block), which doesn't exist until resolveRound (step 2) runs. Queued here, applied
  // in step "2.5" right after that call. The enemy's own auto-fire (step 4) already happens AFTER
  // step 2, so it needs no such deferral.
  let pendingPlayerReflect = null
  let pendingPlayerSiphon = null
  // Set true only by THIS request's own decrement actually bringing the shared pool from >0 to
  // 0 — see damageEnemy's own comment below for why a simultaneous other caller who merely
  // observes an already-0 pool can never also set this, so the Discord announcement after the
  // WIN branch below can never double-fire for the same kill.
  let sharedPoolJustDefeated = false

  let enemyHp = isSharedPool
    ? (await db.cMoonEnemyMember.findUnique({ where: { id: battle.enemyMemberId }, select: { currentHp: true } })).currentHp
    : battle.enemyHpRemaining
  // Snapshotted BEFORE anything this round does to the enemy's HP — detectElementShiftsCrossed
  // below needs the before/after pair for THIS round alone, same "before" snapshot
  // cmoonRaidSocket.js's own closeRound takes (enemyHpBeforeRound) for the identical reason.
  const enemyHpBeforeRound = enemyHp

  // Flat damage against the enemy, honoring SHARED_POOL's atomic concurrency rules — same
  // GREATEST-clamped conditional UPDATE a normal landed hit already used, reused here so a
  // special attack's guaranteed damage can never race another player's hit into a negative pool.
  // Returns the REAL amount this call actually removed from the pool (0 if the pool was already
  // dead when it ran) — the caller accumulates this into totalDamageDealt, see that variable's
  // own comment above for why a merely-observed-already-dead pool must never count.
  async function damageEnemy(amount) {
    if (amount <= 0 || enemyHp <= 0) return 0
    if (!isSharedPool) {
      const before = enemyHp
      enemyHp = Math.max(0, enemyHp - amount)
      return before - enemyHp
    }
    const rows = await db.$queryRaw`
      UPDATE "CMoonEnemyMember" SET "currentHp" = GREATEST("currentHp" - ${amount}, 0)
      WHERE id = ${battle.enemyMemberId} AND "currentHp" > 0
      RETURNING "currentHp"
    `
    // rows.length === 0 means the WHERE "currentHp" > 0 clause matched nothing — the pool was
    // ALREADY at 0 from some other player's hit by the time this UPDATE ran, so this request
    // never caused a transition. rows.length === 1 means THIS UPDATE is what moved it, and
    // GREATEST floors it at 0, so rows[0].currentHp <= 0 here means this exact request just
    // landed the killing blow — the only signal announceSharedPoolBossDefeated below is allowed
    // to fire on, so two simultaneous finishing hits can never both announce the same kill.
    enemyHp = rows.length ? rows[0].currentHp : 0
    if (rows.length && enemyHp <= 0) {
      sharedPoolJustDefeated = true
      await db.cMoonEnemyMember.update({ where: { id: battle.enemyMemberId }, data: { defeatedAt: new Date() } })
    }
    // rows.length > 0 means the WHERE matched a genuinely positive pool — a real contribution,
    // even in the rare edge case where GREATEST's floor clamped the exact numeric delta below
    // `amount` (the pool had less than `amount` left); the exact magnitude doesn't matter here,
    // only that it's non-zero.
    return rows.length ? amount : 0
  }
  async function healEnemy(amount) {
    if (amount <= 0 || enemyHp <= 0) return // never revives an already-defeated shared pool
    if (!isSharedPool) { enemyHp = Math.min(battle.enemyMember.maxHp, enemyHp + amount); return }
    const rows = await db.$queryRaw`
      UPDATE "CMoonEnemyMember" SET "currentHp" = LEAST("currentHp" + ${amount}, "maxHp")
      WHERE id = ${battle.enemyMemberId} AND "currentHp" > 0
      RETURNING "currentHp"
    `
    enemyHp = rows.length ? rows[0].currentHp : enemyHp
  }

  // ── 1. The player's own special attack, if they chose to fire it this round — resolved BEFORE
  // this round's lane exchange below, so e.g. a freshly-cast PARALYZE_OPPONENT also neutralizes
  // the enemy's action in this very round, not just future ones. ─────────────────────────────
  if (isSpecial) {
    playerHitStreak = 0
    playerSpecialCharged = false
    const playerSpecialEvent = {
      side: 'PLAYER', name: playerSpecialAttack.name,
      effectType: playerSpecialAttack.effectType, amount: playerSpecialAttack.amount,
      soundPath: playerSpecialAttack.soundPath || null,
    }
    specialEvents.push(playerSpecialEvent)
    // Accuracy roll (see CMoonSpecialAttack.accuracyPercent's own schema comment, and
    // applyRaidSpecialAttack's identical roll on the raid side) — runs FIRST, before any
    // effect-specific branch, so a miss is a miss regardless of what the enemy does this round.
    const playerAccuracy = Math.max(0, Math.min(100, Number(playerSpecialAttack.accuracyPercent ?? 100)))
    if (Math.random() * 100 >= playerAccuracy) {
      playerSpecialEvent.missed = true
    } else if (playerSpecialAttack.effectType === 'DAMAGE_OPPONENT') totalDamageDealt += await damageEnemy(playerSpecialAttack.amount)
    else if (playerSpecialAttack.effectType === 'HEAL_SELF') playerHp = Math.min(battle.playerMaxHp, playerHp + playerSpecialAttack.amount)
    // CLEANSE_SELF: cures this player's own active paralysis (there's no separate poison state
    // in a solo battle — POISON_OPPONENT, the only thing that could ever apply one, is genuinely
    // raid-only, see that effect's own schema comment — so "self only, unless healsAllies" has
    // nothing left to do here; healsAllies itself is a raid-only concept too, no allies to heal
    // solo). Optional HP top-up (cleanseAlsoHeals), same shape as HEAL_SELF just above. Setting
    // playerParalyzedTurns here, before step 2's resolveRound call below reads it, means a
    // same-round cure also lets THIS round's own lane exchange go through unparalyzed — same
    // "instant, not deferred" timing PARALYZE_OPPONENT's own opposite-direction branch relies on.
    else if (playerSpecialAttack.effectType === 'CLEANSE_SELF') {
      playerParalyzedTurns = 0
      playerHp = applySoloCleanseSelfHeal(playerHp, battle.playerMaxHp, playerSpecialAttack.cleanseAlsoHeals, playerSpecialAttack.amount)
    }
    else if (playerSpecialAttack.effectType === 'PARALYZE_OPPONENT') enemyParalyzedTurns += playerSpecialAttack.amount
    else if (playerSpecialAttack.effectType === 'LOWER_OPPONENT_ATTACK') enemyAtkBonus -= playerSpecialAttack.amount
    else if (playerSpecialAttack.effectType === 'RAISE_ALLY_ATTACK') playerAtkBonus += playerSpecialAttack.amount
    // See pendingPlayerReflect/pendingPlayerSiphon's own comment above — resolved in step 2.5.
    else if (playerSpecialAttack.effectType === 'REFLECT_DAMAGE') pendingPlayerReflect = playerSpecialAttack
    else if (playerSpecialAttack.effectType === 'SIPHON_HEALTH') pendingPlayerSiphon = playerSpecialAttack
    // "Throw Pokeball" — the ONE success roll is this member's own catchRatePercent (already
    // forced to 0 server-side for a non-catchable member, see parseMemberBody), not the accuracy
    // roll above (forced to 100 for this effectType, so playerSpecialEvent.missed can never be
    // set here — see parseSpecialAttackBody's own comment). On success, `captured` short-circuits
    // the round's own outcome checks further down regardless of either side's HP. On failure,
    // this round otherwise resolves completely normally — the player simply forwent their lane
    // action to make the attempt, same cost as every other special attack.
    else if (playerSpecialAttack.effectType === 'CATCH_ATTEMPT') {
      if (rollCatchAttempt(battle.enemyMember.catchRatePercent)) captured = true
      else playerSpecialEvent.brokeFree = true
    }
  }

  // ── 2. This round's lane exchange — unchanged mechanics, now paralysis/attack-bonus aware.
  // When isSpecial, playerAction here is SPECIAL_ACTION itself: resolveRound's own isAttack/
  // isBlock treat that as "neither attacks nor blocks", so this call can never ALSO score a lane
  // hit for the player on a special-attack round (no double-counting against totalEnemyDamage
  // below), while the enemy still rolls (and lands, if not paralyzed) normally. ───────────────
  // Resolved ONCE per round from this battle's already-fetched enemyMember.element/
  // user.chosenElement (see BATTLE_INCLUDE above) — not re-fetched, this battle's enemy and the
  // player's own choice can't change mid-round. pickEffectiveElement re-validates playerChoice
  // live, same stance pickEffectiveSpecialAttack already takes above.
  const effectiveElement = pickEffectiveElement(battle.user?.chosenElement)
  // The enemy's EFFECTIVE element for this round's own math — battle.currentElement (a
  // CMoonEnemyElementShift that already fired on an earlier round) always wins over the member's
  // own base element, same "override wins outright" stance CMoonEnemyMember.overrideMapId
  // already takes for maps. Falls back to the member's own element when nothing has shifted yet.
  const effectiveEnemyElementId = battle.currentElementId || battle.enemyMember.elementId
  const effectiveEnemyElementMatchups = battle.currentElement?.matchupsFrom || battle.enemyMember.element?.matchupsFrom
  const enemyToPlayerElementalPercent = resolveElementalMultiplierPercent({
    attackerElementId: effectiveEnemyElementId, attackerMatchups: effectiveEnemyElementMatchups,
    defenderElementId: effectiveElement?.id, defenderMatchups: effectiveElement?.matchupsFrom,
  })
  const playerToEnemyElementalPercent = resolveElementalMultiplierPercent({
    attackerElementId: effectiveElement?.id, attackerMatchups: effectiveElement?.matchupsFrom,
    defenderElementId: effectiveEnemyElementId, defenderMatchups: effectiveEnemyElementMatchups,
  })

  const {
    roundEntry: roundCore, newPlayerHp, enemyHit, enemyBlocked, enemyDamage,
    newPlayerParalyzedTurns, newEnemyParalyzedTurns, newPlayerStamina,
  } = resolveRound({
    playerAction, enemyMember: battle.enemyMember, playerHpRemaining: playerHp, playerMaxHp: battle.playerMaxHp,
    playerAtkBonus, enemyAtkBonus, playerParalyzedTurns, enemyParalyzedTurns,
    playerStamina, playerMaxStamina: battle.playerMaxStamina, blockCounterDamage,
    enemyToPlayerElementalPercent, playerToEnemyElementalPercent,
  })
  playerHp = newPlayerHp
  playerParalyzedTurns = newPlayerParalyzedTurns
  enemyParalyzedTurns = newEnemyParalyzedTurns
  playerStamina = newPlayerStamina

  // enemyDamage > 0 (not the narrower enemyHit) is the right trigger here — see resolveRound's
  // own comment: enemyDamage is nonzero whenever EITHER a normal attack landed (enemyHit) OR a
  // successful player block countered (playerBlocked + blockCounterDamage > 0), and those two
  // cases are mutually exclusive. Gating on enemyHit alone would silently drop every counter-hit:
  // the round would still SHOW the damage (roundEntry.enemyDamage, the floating-number UI) but
  // never actually apply it via damageEnemy() — cosmetic only, the one bug that would have made
  // this whole mechanic pointless.
  if (enemyDamage > 0) totalDamageDealt += await damageEnemy(enemyDamage)
  else if (enemyBlocked) await healEnemy(HEAL_ON_SUCCESSFUL_BLOCK)

  // ── 2.5. Resolve any player-cast Reflect Damage / Siphon Health queued in step 1 — now that
  // this round's real outcome is known. "If the enemy blocks, nothing is reflected" falls out
  // naturally: roundCore.playerDamage is already 0 whenever the enemy's attack didn't land
  // (including when its own rolled action this round was a block). Siphon instead checks the
  // enemy's own chosen action directly (roundCore.enemyAction) — unlike every other special, it's
  // the one effect an opponent's own block can stop outright. ──────────────────────────────────
  if (pendingPlayerReflect) {
    const reflected = Math.round(roundCore.playerDamage * pendingPlayerReflect.reflectPercent / 100)
    if (reflected > 0) totalDamageDealt += await damageEnemy(reflected)
  }
  if (pendingPlayerSiphon && !isBlock(roundCore.enemyAction)) {
    totalDamageDealt += await damageEnemy(pendingPlayerSiphon.amount)
    const siphonHeal = Math.round(pendingPlayerSiphon.amount * pendingPlayerSiphon.siphonPercent / 100)
    if (siphonHeal > 0) playerHp = Math.min(battle.playerMaxHp, playerHp + siphonHeal)
  }

  // ── 3. Hit-streak bookkeeping, both sides — see CMoonEnemyBattle.playerHitStreak/
  // enemyHitStreak's own schema comment for the reset/latch rules. ───────────────────────────
  if (!isSpecial) {
    playerHitStreak = roundCore.enemyHit ? playerHitStreak + 1 : 0
    // This player's own effective special's requiredHitStreak (1-10, default 3) replaces the old
    // one-size-fits-all HIT_STREAK_THRESHOLD — see that column's own schema comment. No captain
    // boost here: that reduction is raid-only (see effectiveHitStreakThreshold in
    // cmoonEnemyRaid.js), unrelated to this solo battle.
    if (playerHitStreak >= (playerSpecialAttack?.requiredHitStreak ?? HIT_STREAK_THRESHOLD)) playerSpecialCharged = true
  }
  enemyHitStreak = roundCore.playerHit ? enemyHitStreak + 1 : 0

  // ── 4. The NPC has no choice to make — the instant ITS OWN streak caps out, its special fires
  // automatically as a bonus on top of whatever this round already did. "Its special" is a fresh
  // weighted pick among this member's own configured overrides when it has any — see
  // pickEnemySpecialAttack's own comment in cmoonEnemyBattle.js for why — falling back to its
  // faction's single shared attack otherwise. Readiness (the threshold check) deliberately stays
  // independent of which attack eventually fires — see enemySpecialAttackRequiredHitStreak's own
  // comment for why gating on any one candidate's own requiredHitStreak would be wrong here.
  const hasAnyEnemySpecial = !!(battle.enemyMember.faction?.specialAttack || battle.enemyMember.specialAttacks?.length)
  if (hasAnyEnemySpecial && enemyHitStreak >= enemySpecialAttackRequiredHitStreak(battle.enemyMember)) {
    enemyHitStreak = 0
    const enemySpecialAttack = pickEnemySpecialAttack(battle.enemyMember)
    const enemySpecialEvent = {
      side: 'ENEMY', name: enemySpecialAttack.name,
      effectType: enemySpecialAttack.effectType, amount: enemySpecialAttack.amount,
      soundPath: enemySpecialAttack.soundPath || null,
    }
    specialEvents.push(enemySpecialEvent)
    // Same accuracy roll as the player's own cast in step 1 above, applied here before any of
    // this branch's effects — a miss still announces (the push above) but changes nothing else.
    const enemyAccuracy = Math.max(0, Math.min(100, Number(enemySpecialAttack.accuracyPercent ?? 100)))
    if (Math.random() * 100 >= enemyAccuracy) {
      enemySpecialEvent.missed = true
    } else if (enemySpecialAttack.effectType === 'DAMAGE_OPPONENT') playerHp = Math.max(0, playerHp - enemySpecialAttack.amount)
    else if (enemySpecialAttack.effectType === 'HEAL_SELF') await healEnemy(enemySpecialAttack.amount)
    else if (enemySpecialAttack.effectType === 'PARALYZE_OPPONENT') playerParalyzedTurns += enemySpecialAttack.amount
    else if (enemySpecialAttack.effectType === 'LOWER_OPPONENT_ATTACK') playerAtkBonus -= enemySpecialAttack.amount
    else if (enemySpecialAttack.effectType === 'RAISE_ALLY_ATTACK') enemyAtkBonus += enemySpecialAttack.amount
    // This bonus already happens AFTER the round's real outcome is known (unlike the player's own
    // cast, see step 2.5 above) — no deferral needed, `enemyDamage`/`roundCore.playerAction` are
    // already in scope from step 2's resolveRound call.
    else if (enemySpecialAttack.effectType === 'REFLECT_DAMAGE') {
      const reflected = Math.round(enemyDamage * enemySpecialAttack.reflectPercent / 100)
      if (reflected > 0) playerHp = Math.max(0, playerHp - reflected)
    } else if (enemySpecialAttack.effectType === 'SIPHON_HEALTH' && !isBlock(roundCore.playerAction)) {
      playerHp = Math.max(0, playerHp - enemySpecialAttack.amount)
      await healEnemy(Math.round(enemySpecialAttack.amount * enemySpecialAttack.siphonPercent / 100))
    }
  }

  const newEnemyHp = enemyHp

  // ── Mid-fight element shift (CMoonEnemyElementShift) — evaluated AFTER this round's own HP
  // change is final, same ordering as cmoonRaidSocket.js's own phase-breakpoint detection, so a
  // shift that fires THIS round only starts affecting the elemental math (above) on the NEXT one,
  // never retroactively changing a round that already resolved.
  //
  // SHARED_POOL ONLY: deliberately SKIPPED. currentElementId/firedElementShiftIds live on this
  // per-player CMoonEnemyBattle row, but a SHARED_POOL member's own HP pool is read fresh every
  // round (enemyHp above, straight off CMoonEnemyMember.currentHp) and shared across every
  // player's own INDEPENDENT battle row against it. Letting each row detect-and-fire on its own
  // would let different players watching the very same community boss see it shift to different
  // elements at different moments — unlike every other per-row status field this battle already
  // tracks independently (enemyAtkBonus, enemyParalyzedTurns, enemyHitStreak), a mismatched
  // ELEMENT is directly visible on the shared ID-card badge, so this one mechanic stays off for
  // this mode rather than shipping a visibly inconsistent shared fight. A SHARED_POOL member's
  // own STATIC elementId (admin-assigned, never shifted) still applies and still displays
  // identically for everyone, exactly as it did before this feature existed.
  const { firedIds: elementShiftFiredIds, shift: elementShift } = isSharedPool
    ? { firedIds: [], shift: null }
    : detectElementShiftsCrossed(
        battle.enemyMember.elementShifts || [],
        { roundNumber: submittedRound, hpBefore: enemyHpBeforeRound, hpAfter: newEnemyHp, maxHp: battle.enemyMember.maxHp },
        battle.firedElementShiftIds || [],
      )
  const firedElementShiftIds = elementShiftFiredIds.length
    ? [...(battle.firedElementShiftIds || []), ...elementShiftFiredIds]
    : (battle.firedElementShiftIds || [])
  const currentElementId = elementShift ? elementShift.toElementId : battle.currentElementId

  const roundEntry = {
    round: submittedRound, ...roundCore,
    ...(specialEvents.length ? { specials: specialEvents } : {}),
    ...(elementShift ? { elementShifted: { toElementName: elementShift.toElement?.name || null, toElementColor: elementShift.toElement?.color || null } } : {}),
  }
  const roundLog = [...(Array.isArray(battle.roundLog) ? battle.roundLog : []), roundEntry]
  const statMods = {
    playerAtkBonus, enemyAtkBonus, playerParalyzedTurns, enemyParalyzedTurns,
    playerHitStreak, playerSpecialCharged, enemyHitStreak, playerStamina,
  }

  // A capture takes priority over EVERYTHING else this round might have also produced (a lethal
  // hit either way, a mutual KO) — see CMoonEnemyBattleOutcome.CAPTURED's own schema comment on
  // why this is a full sibling of WIN/LOSS, not a variant of either, and why it's checked first.
  // Exception: a SHARED_POOL community boss that's already dead (newEnemyHp <= 0 — someone else's
  // hit, possibly from the very round that raced this one) has nothing left to catch. The roll
  // itself is HP-independent, so without this guard a capture could still fire against an enemy
  // that's already defeated — the same "snipe" class of bug totalDamageDealt > 0 below closes for
  // an ordinary WIN. Falling through instead lands on that exact check: CATCH_ATTEMPT deals no
  // damage, so totalDamageDealt stays whatever it already was and this resolves as UNCREDITED.
  if (captured && !(isSharedPool && newEnemyHp <= 0)) {
    const result = await resolveCapture(battle, roundLog, submittedRound, playerHp, newEnemyHp, totalDamageDealt, playerStamina, currentElementId, firedElementShiftIds)
    // The ONE global, universal-regardless-of-faction capture music track (see
    // GlobalGameConfig.cMoonEnemyCaptureMusicPath's own schema comment) — fetched here rather
    // than folded into serializeBattleForClient since it's only ever relevant at the exact
    // instant a capture happens, never on any other battle read.
    const captureMusicPath = (await getGlobalConfig())?.cMoonEnemyCaptureMusicPath || null
    return { round: roundEntry, battle: serializeBattleForClient(result), captureMusicPath }
  }
  // WIN takes priority over a same-round mutual KO (both sides would have hit 0 hp this round)
  // — the player still gets credit for the kill rather than being denied a reward on a technicality.
  if (newEnemyHp <= 0) {
    if (sharedPoolJustDefeated) announceSharedPoolBossDefeated(battle.enemyMember.name).catch(() => {})
    // totalDamageDealt > 0 gates whether THIS player's own battle gets credited as a WIN — see
    // CMoonEnemyBattle.damageDealt's own schema comment. Always true for a real PER_PLAYER win
    // (nothing else can move that mode's HP), so this only ever changes behavior for the
    // SHARED_POOL snipe this closes: a battle whose player contributed zero damage resolves as
    // UNCREDITED instead, with no reward/points/achievement/leaderboard credit — the team
    // already got full credit via whichever OTHER player's own battle actually landed the kill.
    if (totalDamageDealt > 0) {
      const { battle: resultBattle, isFirstWinAgainstThisEnemy } = await resolveWin(battle, roundLog, submittedRound, playerHp, totalDamageDealt, playerStamina, currentElementId, firedElementShiftIds)
      return { round: roundEntry, battle: serializeBattleForClient(resultBattle), isFirstWinAgainstThisEnemy }
    }
    const uncredited = await resolveUncredited(battle, roundLog, submittedRound, playerHp, playerStamina, currentElementId, firedElementShiftIds)
    return { round: roundEntry, battle: serializeBattleForClient(uncredited), isFirstWinAgainstThisEnemy: false }
  }
  if (playerHp <= 0) {
    const result = await resolveLoss(battle, roundLog, submittedRound, newEnemyHp, totalDamageDealt, playerStamina, currentElementId, firedElementShiftIds)
    return { round: roundEntry, battle: serializeBattleForClient(result) }
  }
  // Neither side reached 0 this round — under a pathological RNG streak (see this constant's own
  // comment) a battle could otherwise run indefinitely, one round per request, so cap it here the
  // same way an idle timeout does: no penalty, just ended.
  if (submittedRound + 1 >= MAX_ROUNDS_SAFETY) {
    const result = await resolveAbandoned(battle, roundLog, submittedRound, playerHp, newEnemyHp, totalDamageDealt, playerStamina, currentElementId, firedElementShiftIds)
    return { round: roundEntry, battle: serializeBattleForClient(result) }
  }

  const updated = await db.cMoonEnemyBattle.update({
    where: { id: battleId },
    data: {
      roundNumber: submittedRound + 1, playerHpRemaining: playerHp, enemyHpRemaining: newEnemyHp, roundLog,
      damageDealt: totalDamageDealt, currentElementId, firedElementShiftIds,
      ...statMods,
    },
    include: BATTLE_INCLUDE,
  })
  return { round: roundEntry, battle: serializeBattleForClient(updated) }
})

// Reward rows that could never actually grant anything to this user right now — an AVATAR/
// BACKGROUND they already own (grantRewardInTx's own ownership dedup — see that function's own
// comment) or a CTOON whose configured supply cap is already fully minted out (mirrors
// grantRewardInTx's own canGive computation) — are excluded from pity's forced pick, so pity's
// one "guaranteed" reward never lands on a row that would itself grant nothing. A POINTS row is
// always grantable (no ownership/supply concept) and always passes through unfiltered. Read-only;
// called inside the same transaction as the eventual grant so it sees a consistent snapshot.
// Exported for a direct Prisma smoke test against real ownership/supply-cap rows.
export async function filterForcePityCandidates(tx, userId, rewardRows) {
  const avatarIds = [...new Set(rewardRows.filter(r => r.rewardType === 'AVATAR').map(r => r.avatarId))]
  const backgroundIds = [...new Set(rewardRows.filter(r => r.rewardType === 'BACKGROUND').map(r => r.backgroundId))]
  const [ownedAvatars, ownedBackgrounds] = await Promise.all([
    avatarIds.length ? tx.userAvatar.findMany({ where: { userId, avatarId: { in: avatarIds } }, select: { avatarId: true } }) : [],
    backgroundIds.length ? tx.userBackground.findMany({ where: { userId, backgroundId: { in: backgroundIds } }, select: { backgroundId: true } }) : [],
  ])
  const ownedAvatarSet = new Set(ownedAvatars.map(a => a.avatarId))
  const ownedBackgroundSet = new Set(ownedBackgrounds.map(b => b.backgroundId))

  const candidates = []
  for (const row of rewardRows) {
    if (row.rewardType === 'AVATAR' && ownedAvatarSet.has(row.avatarId)) continue
    if (row.rewardType === 'BACKGROUND' && ownedBackgroundSet.has(row.backgroundId)) continue
    if (row.rewardType === 'CTOON' && row.ctoon?.quantity != null) {
      const minted = await tx.userCtoon.count({ where: { ctoonId: row.ctoonId } })
      if (minted >= row.ctoon.quantity) continue
    }
    candidates.push(row)
  }
  return candidates
}

async function resolveWin(battle, roundLog, submittedRound, playerHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds) {
  // Whether this player has ever beaten THIS SPECIFIC enemy member before — read before the
  // transaction below creates this win's own row, so it's naturally excluded from the count (no
  // off-by-one guard needed). Display-only (a "First victory!" toast — see
  // CMoonBattlePopupHost.vue), never gates anything; distinct from minPriorDefeats' own lifetime
  // ANY-enemy win count used for the popup-consider unlock gate.
  const priorWinsAgainstThisEnemy = await db.cMoonEnemyBattle.count({
    where: { userId: battle.userId, enemyMemberId: battle.enemyMemberId, outcome: 'WIN' },
  })
  const isFirstWinAgainstThisEnemy = priorWinsAgainstThisEnemy === 0

  const rewardRows = await db.cMoonEnemyReward.findMany({
    where: { enemyMemberId: battle.enemyMemberId },
    include: { ctoon: { select: { quantity: true, name: true } } },
  })
  let hitRewards = rollEnemyRewards(rewardRows)
  // A player with no cMoon (battle.cMoonId is null — see that column's own schema comment) never
  // earns cMoon points: there's no team to credit, and crediting one anyway would misattribute a
  // non-member's win. Every other reward type and achievement progress below still applies. The
  // first-win bonus follows the exact same cMoon-required gate as the base reward, since it's
  // still cMoonPointsReward money, just conditional on isFirstWinAgainstThisEnemy.
  const basePoints = Math.max(0, Number(battle.enemyMember.cMoonPointsReward) || 0)
  const firstWinBonus = isFirstWinAgainstThisEnemy ? Math.max(0, Number(battle.enemyMember.firstWinBonusPoints) || 0) : 0
  const pointsAwarded = battle.cMoonId ? (basePoints + firstWinBonus) : 0

  const txResult = await db.$transaction(async (tx) => {
    // Grant whatever actually rolled FIRST — an empty hitRewards array, or one whose only hit
    // was an avatar/background the player already owns, resolves to a fully zeroed, side-
    // effect-free summary (grantRewardInTx's own ownership dedup), so this is always safe to
    // call unconditionally rather than branching on hitRewards.length up front.
    let grantable = buildGrantableReward(hitRewards)
    let summary = await grantRewardInTx(tx, battle.userId, grantable, 'CMOON_ENEMY_BATTLE_WIN')

    // Reward pity (see CMoonEnemyMember.pityThreshold's own schema comment) — SOLO BATTLES ONLY.
    // Keyed off whether the player actually walked away with something tangible (the GRANT's own
    // outcome), never the raw roll — a hit that only landed on an already-owned avatar/background
    // is just as empty-handed as rolling nothing at all, and must count as an empty win for pity
    // purposes rather than silently resetting the streak for a reward the player never received.
    const grantedNothing = grantSummaryIsEmpty(summary)

    if (grantedNothing && battle.enemyMember.pityThreshold > 0 && rewardRows.length > 0) {
      const pity = await tx.cMoonEnemyRewardPity.upsert({
        where: { userId_enemyMemberId: { userId: battle.userId, enemyMemberId: battle.enemyMemberId } },
        create: { userId: battle.userId, enemyMemberId: battle.enemyMemberId, emptyWinStreak: 1 },
        update: { emptyWinStreak: { increment: 1 } },
      })
      if (shouldForcePityReward(pity.emptyWinStreak, battle.enemyMember.pityThreshold)) {
        // Force-pick only from rows that can ACTUALLY grant something right now — forcing a dead
        // row (an owned avatar/background, a sold-out cToon) would make pity's one "guaranteed"
        // reward just as empty-handed as the streak it exists to end.
        const candidates = await filterForcePityCandidates(tx, battle.userId, rewardRows)
        const forced = forcePickOneReward(candidates)
        if (forced) {
          hitRewards = [forced]
          grantable = buildGrantableReward(hitRewards)
          summary = await grantRewardInTx(tx, battle.userId, grantable, 'CMOON_ENEMY_BATTLE_WIN')
          await tx.cMoonEnemyRewardPity.update({ where: { id: pity.id }, data: { emptyWinStreak: 0 } })
        }
        // If every configured row is currently a dead end (e.g. the player already owns every
        // avatar/background this member offers), there's nothing pity CAN force — the streak
        // stays incremented and tries again on the next win, same as any other miss.
      }
    } else if (!grantedNothing) {
      // A real reward was actually granted — reset any existing streak back to 0 (no-op, not an
      // upsert, if this user/member never had a pity row to begin with).
      await tx.cMoonEnemyRewardPity.updateMany({
        where: { userId: battle.userId, enemyMemberId: battle.enemyMemberId },
        data: { emptyWinStreak: 0 },
      })
    }

    if (pointsAwarded > 0) {
      // cMoonPoints is a fully-recomputed aggregate (see server/cron/cmoon-points-aggregate.js),
      // never incremented directly — a direct increment here would just get silently overwritten
      // on that job's next tick. A CMoonScoreLog row is the only correct way to award it; this
      // also naturally flows into the cMoon's teamScore on its own next recompute, matching
      // "cMoons work together" better than a purely personal stat would.
      await tx.cMoonScoreLog.create({
        data: {
          cMoonId: battle.cMoonId, userId: battle.userId, category: 'ENEMY_BATTLE_WIN',
          detail: battle.id, points: pointsAwarded, weekStart: new Date(),
        },
      })
    }

    // No cMoon to credit a win to for a null-cMoonId battle — see pointsAwarded's own comment.
    let updatedCMoon = null
    if (battle.cMoonId) {
      updatedCMoon = await tx.cMoon.update({ where: { id: battle.cMoonId }, data: { battleWins: { increment: 1 } } })
    }

    const rewardsGranted = [
      ...(summary.points ? [{ type: 'POINTS', quantity: summary.points }] : []),
      ...(summary.backgrounds ? [{ type: 'BACKGROUND', quantity: summary.backgrounds }] : []),
      ...(summary.avatars ? [{ type: 'AVATAR', quantity: summary.avatars }] : []),
      ...summary.ctoonJobs.map(j => ({ type: 'CTOON', name: j.name, quantity: j.quantity })),
      ...summary.packGrants.map(p => ({ type: 'PACK', name: p.name, quantity: p.quantity })),
    ]

    const updated = await tx.cMoonEnemyBattle.update({
      where: { id: battle.id },
      data: {
        status: 'RESOLVED', outcome: 'WIN', roundNumber: submittedRound + 1,
        playerHpRemaining, enemyHpRemaining: 0, damageDealt, playerStamina, currentElementId, firedElementShiftIds,
        roundLog, pointsAwarded, rewardsGranted, endedAt: new Date(), activeUserId: null,
      },
      include: BATTLE_INCLUDE,
    })

    return { updated, ctoonJobs: summary.ctoonJobs, updatedCMoon }
  })

  if (txResult.ctoonJobs.length) await enqueueCtoonJobs(battle.userId, txResult.ctoonJobs, 'CMOON_ENEMY_BATTLE_WIN')
  if (pointsAwarded > 0) await recomputeCMoonPointsForUsers([battle.userId])
  // Team enemies-defeated milestone — compares the pre-increment value already loaded on `battle`
  // (from this handler's own findUnique, before this win's transaction ran) against the just-
  // committed post-increment value, so no extra read is needed. Also checks the server-wide
  // season "enemies defeated" goal, which has nothing to do with any one team's own battleWins.
  if (txResult.updatedCMoon) {
    announceTeamEnemiesMilestone(battle.cMoonId, battle.cMoon?.battleWins, txResult.updatedCMoon.battleWins).catch(() => {})
  }
  checkAndAnnounceSeasonGoalReached().catch(() => {})
  // Fire-and-forget, same pattern server/api/tko/event.post.js uses right after its own win is
  // persisted — checks every active achievement (e.g. "defeat N cMoon enemies") against this
  // player's now-updated stats and awards any newly met. Never awaited: a slow/failed check must
  // not hold up or fail the battle response the player is waiting on.
  processAchievementsForUser(battle.userId).catch(() => {})

  return { battle: txResult.updated, isFirstWinAgainstThisEnemy }
}

// A successful "Throw Pokeball" (CATCH_ATTEMPT) — see CMoonEnemyBattleOutcome.CAPTURED's own
// schema comment for why this is a full sibling of resolveWin/resolveLoss, not a variant of
// either: NO CMoon.battleWins increment, NO cMoonPointsReward/first-win bonus, NO pity streak
// update, NO "defeat" achievement check. The only side effect is rolling THIS member's own
// CMoonEnemyCaptureReward table (a wholly separate pool from CMoonEnemyReward — see that model's
// own comment) through the exact same rollEnemyRewards/buildGrantableReward/grantRewardInTx
// pipeline resolveWin already uses, tagged 'CMOON_ENEMY_CAPTURE' so a captured-pack grant is
// never mistaken for one earned by defeating the enemy.
async function resolveCapture(battle, roundLog, submittedRound, playerHpRemaining, enemyHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds) {
  const captureRewardRows = await db.cMoonEnemyCaptureReward.findMany({
    where: { enemyMemberId: battle.enemyMemberId },
    include: { ctoon: { select: { quantity: true, name: true } } },
  })
  const hitRewards = rollEnemyRewards(captureRewardRows)
  const grantable = buildGrantableReward(hitRewards)

  const txResult = await db.$transaction(async (tx) => {
    const summary = await grantRewardInTx(tx, battle.userId, grantable, 'CMOON_ENEMY_CAPTURE', 'CMOON_ENEMY_CAPTURE')

    const rewardsGranted = [
      ...(summary.points ? [{ type: 'POINTS', quantity: summary.points }] : []),
      ...(summary.backgrounds ? [{ type: 'BACKGROUND', quantity: summary.backgrounds }] : []),
      ...(summary.avatars ? [{ type: 'AVATAR', quantity: summary.avatars }] : []),
      ...summary.ctoonJobs.map(j => ({ type: 'CTOON', name: j.name, quantity: j.quantity })),
      ...summary.packGrants.map(p => ({ type: 'PACK', name: p.name, quantity: p.quantity })),
    ]

    const updated = await tx.cMoonEnemyBattle.update({
      where: { id: battle.id },
      data: {
        status: 'RESOLVED', outcome: 'CAPTURED', roundNumber: submittedRound + 1,
        playerHpRemaining, enemyHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds,
        roundLog, rewardsGranted, endedAt: new Date(), activeUserId: null,
      },
      include: BATTLE_INCLUDE,
    })

    return { updated, ctoonJobs: summary.ctoonJobs }
  })

  if (txResult.ctoonJobs.length) await enqueueCtoonJobs(battle.userId, txResult.ctoonJobs, 'CMOON_ENEMY_CAPTURE')

  return txResult.updated
}

async function resolveLoss(battle, roundLog, submittedRound, enemyHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds) {
  return db.$transaction(async (tx) => {
    // No cMoon to credit a loss to for a null-cMoonId battle — see resolveWin's pointsAwarded comment.
    if (battle.cMoonId) {
      await tx.cMoon.update({ where: { id: battle.cMoonId }, data: { battleLosses: { increment: 1 } } })
    }
    return tx.cMoonEnemyBattle.update({
      where: { id: battle.id },
      data: {
        status: 'RESOLVED', outcome: 'LOSS', roundNumber: submittedRound + 1,
        playerHpRemaining: 0, enemyHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds,
        roundLog, endedAt: new Date(), activeUserId: null,
      },
      include: BATTLE_INCLUDE,
    })
  })
}

// MAX_ROUNDS_SAFETY was reached with neither side at 0 — ends the battle the same way the idle
// timeout does (ABANDONED: no CMoon.battleLosses increment, no penalty — see that enum value's
// own schema comment), just triggered by round count instead of elapsed time.
async function resolveAbandoned(battle, roundLog, submittedRound, playerHpRemaining, enemyHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds) {
  return db.cMoonEnemyBattle.update({
    where: { id: battle.id },
    data: {
      status: 'RESOLVED', outcome: 'ABANDONED', roundNumber: submittedRound + 1,
      playerHpRemaining, enemyHpRemaining, damageDealt, playerStamina, currentElementId, firedElementShiftIds,
      roundLog, endedAt: new Date(), activeUserId: null,
    },
    include: BATTLE_INCLUDE,
  })
}

// A SHARED_POOL community boss died from some OTHER player's own hits while THIS battle's player
// dealt zero damage of their own (damageDealt === 0 — see that column's own schema comment on
// the exact gap this closes: currentHp is visible before a fight even starts, and re-read fresh
// every round, so merely having an in-progress battle open when someone else lands the kill used
// to be enough for a full, free win). Deliberately its own outcome rather than WIN or ABANDONED:
// - Not WIN: this player didn't earn the kill, so no reward roll, no points, no pity/first-win
//   progress, no CMoon.battleWins increment, no achievement credit — the team already got full
//   credit via whichever OTHER player's own battle actually resolved as the real WIN.
// - Not ABANDONED: that outcome's existing client copy ("the fight timed out") would be a flat
//   lie here — nothing timed out, the enemy is genuinely dead.
// Same "ends clean, no penalty, no further side effects" shape as resolveAbandoned otherwise.
async function resolveUncredited(battle, roundLog, submittedRound, playerHpRemaining, playerStamina, currentElementId, firedElementShiftIds) {
  return db.cMoonEnemyBattle.update({
    where: { id: battle.id },
    data: {
      status: 'RESOLVED', outcome: 'UNCREDITED', roundNumber: submittedRound + 1,
      playerHpRemaining, enemyHpRemaining: 0, damageDealt: 0, playerStamina, currentElementId, firedElementShiftIds,
      roundLog, endedAt: new Date(), activeUserId: null,
    },
    include: BATTLE_INCLUDE,
  })
}
