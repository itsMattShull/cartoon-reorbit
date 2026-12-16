// server/api/cmoon/battle/start.post.js
// Creates the CMoonEnemyBattle row once a player actually chooses to fight the enemy
// consider.post.js offered them. Body: { enemyMemberId }.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { getGlobalConfig, getPlayerCombatMaxHp } from '@/server/utils/cmoon'
import { ABANDON_AFTER_MINUTES, SPECIAL_ATTACK_SELECT, combinePlayerMaxStamina } from '@/server/utils/cmoonEnemyBattle'
import { serializeBattleForClient } from '@/server/utils/cmoonEnemyBattle'
import { countRecentSoloStarts } from '@/server/utils/cmoonEnemy'
import { markEnemyOfferAccepted } from '@/server/utils/cmoonEnemyAnalytics'

// `user: { chosenSpecialAttack }` — see action.post.js's own BATTLE_INCLUDE comment; the same
// relation is needed everywhere a battle is serialized back to the client.
const BATTLE_INCLUDE = {
  enemyMember: {
    include: {
      faction: { include: { appearEffect: true, specialAttack: true, taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } } } },
      // This member's OWN unique taunts (see CMoonEnemyMemberTaunt) — merged with the faction's
      // shared pool above by mergeTauntPools in cmoonEnemyBattle.js.
      taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
      specialAttacks: { include: { specialAttack: true }, orderBy: { sortOrder: 'asc' } },
      element: { select: { id: true, name: true, color: true } },
    },
  },
  cMoon: { include: { specialAttack: true } },
  user: { select: { chosenSpecialAttack: { select: SPECIAL_ATTACK_SELECT } } },
}

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const body = await readBody(event)
  const enemyMemberId = typeof body?.enemyMemberId === 'string' ? body.enemyMemberId : ''
  if (!enemyMemberId) throw createError({ statusCode: 400, statusMessage: 'Missing enemyMemberId' })

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { cMoonId: true, banned: true, active: true, cMoonStaminaAdjustment: true, lastCMoonBattlePopupAt: true },
  })
  if (!user || user.banned || !user.active) throw createError({ statusCode: 403, statusMessage: 'Not eligible to battle' })
  // No cMoon membership required to fight — a player with no cMoon just can't earn cMoon points
  // (battle.cMoonId stays null; see resolveWin in action.post.js), every other reward and
  // achievement progress still applies normally.

  // Reclaim a genuinely-abandoned battle (popup closed mid-fight, no round submitted in a
  // while) instead of leaving the player permanently soft-locked out of ever fighting again.
  const existing = await db.cMoonEnemyBattle.findFirst({
    where: { userId, status: 'IN_PROGRESS' },
    include: BATTLE_INCLUDE,
  })
  if (existing) {
    const idleMs = Date.now() - existing.lastActionAt.getTime()
    if (idleMs < ABANDON_AFTER_MINUTES * 60 * 1000) {
      // Still fresh — hand back the existing battle rather than erroring, so a duplicate
      // "Fight!" click (or a second tab) just resumes it instead of failing confusingly.
      return { battle: serializeBattleForClient(existing) }
    }
    await db.cMoonEnemyBattle.update({
      where: { id: existing.id },
      data: { status: 'RESOLVED', outcome: 'ABANDONED', endedAt: new Date(), activeUserId: null },
    })
  }

  // Backstop for consider.post.js's own gate: that endpoint never offers a NEW encounter while
  // the feature is off, but this endpoint is reachable directly, so a stale "Fight!" prompt still
  // on screen from before an admin disabled it must not be able to start one. Resuming an
  // already-IN_PROGRESS battle above is unaffected — only starting a fresh one is blocked.
  const config = await getGlobalConfig()
  if (!config?.cMoonEnemyBattlesEnabled) {
    throw createError({ statusCode: 403, statusMessage: 'cMoon Enemy Battles is currently disabled' })
  }

  // Authoritative backstop for consider.post.js's own cooldown gate — that endpoint never stamps
  // lastCMoonBattlePopupAt on a mere offer (declining costs nothing), so a player can hold an
  // offer open in one tab, roll fresh offers in others while the cooldown gate there still reads
  // the OLD stamp, then call this endpoint from each tab in turn. Without re-checking here too,
  // every one of those stale offers would start a battle regardless of how recently the player
  // last actually fought — the exact bypass this closes. Mirrors consider.post.js's own check.
  const cooldownMinutes = config?.cMoonBattlePopupCooldownMinutes ?? 0
  if (cooldownMinutes > 0 && user.lastCMoonBattlePopupAt) {
    const nextAllowed = new Date(user.lastCMoonBattlePopupAt.getTime() + cooldownMinutes * 60 * 1000)
    if (nextAllowed > new Date()) {
      throw createError({ statusCode: 429, statusMessage: "You've just fought — try again in a bit." })
    }
  }

  const enemyMember = await db.cMoonEnemyMember.findUnique({
    where: { id: enemyMemberId },
    include: { faction: { include: { appearEffect: true, specialAttack: true, taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } } } } },
  })
  if (!enemyMember || !enemyMember.active || !enemyMember.faction.active) {
    throw createError({ statusCode: 404, statusMessage: 'That enemy is no longer available' })
  }
  // Raid bosses are only ever fought through the socket-driven co-op flow (see
  // server/utils/cmoonRaidSocket.js) — this solo/stateless endpoint must never create a
  // CMoonEnemyBattle row for one, even if a client fabricates the request directly.
  if (enemyMember.isRaidBoss) {
    throw createError({ statusCode: 409, statusMessage: 'This enemy must be fought as a raid — use the raid button' })
  }
  if (enemyMember.battleMode === 'SHARED_POOL' && (enemyMember.defeatedAt || enemyMember.currentHp <= 0)) {
    throw createError({ statusCode: 409, statusMessage: 'This enemy has already been defeated' })
  }
  // A player mid-raid must resolve it before starting an unrelated solo fight — the raid's own
  // CMoonEnemyRaidParticipant.activeUserId sentinel is the real backstop; this is a friendlier
  // upfront message for the common case.
  const activeRaid = await db.cMoonEnemyRaidParticipant.findFirst({
    where: { userId, activeUserId: userId },
    select: { id: true },
  })
  if (activeRaid) {
    throw createError({ statusCode: 409, statusMessage: 'Finish your current raid before starting a solo battle' })
  }
  // Same cross-exclusivity backstop for cMoon PvP (server/utils/cmoonPvpSocket.js) — a player mid
  // PvP match must finish it before starting an unrelated solo fight too.
  const activePvp = await db.cMoonPvpParticipant.findFirst({
    where: { userId, activeUserId: userId },
    select: { id: true },
  })
  if (activePvp) {
    throw createError({ statusCode: 409, statusMessage: 'Finish your current PvP match before starting a solo battle' })
  }

  // Backstop for consider.post.js's own candidate filter, same reasoning as the feature-toggle
  // check above: this endpoint takes an explicit enemyMemberId and is reachable directly, so a
  // player who never actually saw this enemy offered (or fabricated the id) must still be turned
  // away if they haven't personally cleared the required number of prior wins.
  if (enemyMember.minPriorDefeats > 0) {
    const personalWinCount = await db.cMoonEnemyBattle.count({ where: { userId, outcome: 'WIN' } })
    if (personalWinCount < enemyMember.minPriorDefeats) {
      throw createError({ statusCode: 403, statusMessage: 'You have not defeated enough enemies to face this one yet' })
    }
  }

  // Authoritative spawn-cap check. consider.post.js only applies the cap when it OFFERS an
  // enemy, and this endpoint is reachable directly (or from an offer left on screen in a second
  // tab), so without this a player could start more solo battles than the cap allows. Raid
  // bosses never reach this point (rejected above), matching the cap's raid exemption.
  const spawnCapCount = config?.cMoonEnemySpawnCapCount ?? 0
  if (spawnCapCount > 0) {
    const recent = await countRecentSoloStarts(db, userId, config?.cMoonEnemySpawnCapWindowHours ?? 4)
    if (recent >= spawnCapCount) {
      throw createError({ statusCode: 429, statusMessage: "You've reached the battle limit for now — try again later." })
    }
  }

  const enemyHpRemaining = enemyMember.battleMode === 'SHARED_POOL' ? enemyMember.currentHp : enemyMember.maxHp
  // Snapshotted once at battle-start — see CMoonEnemyBattle.playerMaxHp's own schema comment on
  // why this is never re-read live mid-fight.
  const playerMaxHp = await getPlayerCombatMaxHp(userId, config)
  // Same snapshot-at-start timing as playerMaxHp above — see CMoonEnemyBattle.playerMaxStamina's
  // own schema comment. combinePlayerMaxStamina folds in this player's own permanent
  // cMoonStaminaAdjustment (the "Manage User HP" admin tool's Stamina section) on top of the
  // site-wide starting value, floored at 0 (never negative) — which also naturally disables the
  // mechanic for this battle if the combined result is 0 or less.
  const playerMaxStamina = combinePlayerMaxStamina(config?.cMoonEnemyBattleStartingStamina, user.cMoonStaminaAdjustment)

  let battle
  try {
    battle = await db.cMoonEnemyBattle.create({
      data: {
        userId,
        enemyMemberId: enemyMember.id,
        cMoonId: user.cMoonId,
        playerHpRemaining: playerMaxHp,
        playerMaxHp,
        enemyHpRemaining,
        // See CMoonEnemyBattle.enemyMaxHp's own schema comment -- snapshotted once here, same
        // timing as playerMaxHp above.
        enemyMaxHp: enemyMember.maxHp,
        playerStamina: playerMaxStamina,
        playerMaxStamina,
        activeUserId: userId,
      },
      include: BATTLE_INCLUDE,
    })
    // Engagement signal for the popup cooldown/spawn-cap — see User.lastCMoonBattlePopupAt and
    // CMoonEnemyPopupLog's own schema comments on why this moved here from consider.post.js's own
    // offer-time write: only an actual "Fight!" should cost a cooldown/cap slot, never a merely-
    // offered-then-declined popup. Only reached on the success path above (a genuinely NEW
    // battle), never for a resumed battle (the early-return further up) or the P2002 race-loser
    // branch below, both of which already had their own engagement stamped when THAT battle
    // actually started.
    await Promise.all([
      db.user.update({ where: { id: userId }, data: { lastCMoonBattlePopupAt: new Date() } }),
      db.cMoonEnemyPopupLog.create({ data: { userId } }),
    ])
    // Admin analytics only (offer -> start rate); fire-and-forget, never blocks the fight.
    markEnemyOfferAccepted(db, { userId, enemyMemberId: enemyMember.id })
  } catch (err) {
    // Lost a race against another concurrent /start call for this same user (activeUserId is
    // @unique) — hand back whichever one actually won rather than erroring.
    if (err?.code === 'P2002') {
      const winner = await db.cMoonEnemyBattle.findFirst({
        where: { userId, status: 'IN_PROGRESS' },
        include: BATTLE_INCLUDE,
      })
      if (winner) return { battle: serializeBattleForClient(winner) }
    }
    throw err
  }

  return { battle: serializeBattleForClient(battle) }
})
