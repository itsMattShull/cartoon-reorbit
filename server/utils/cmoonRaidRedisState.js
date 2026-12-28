// server/utils/cmoonRaidRedisState.js
//
// Redis-backed crash/restart persistence for in-progress cMoon Enemy Battles raids, kept separate
// from server/utils/redisState.js (Clash/trade-room specific) and
// server/utils/ogGtoonsRedisState.js (that game's own match shape) rather than extended into
// either — mirrors both exactly: setX/delX/scanX for one state kind, keyed under its own prefix,
// so this feature's serialization shape can change without touching either file's key layout.
//
// Every raid is persisted, including FORMING ones — unlike ogGtoons' matchmaking queue/challenges,
// a FORMING raid already has real consequences attached (a Discord announcement went out, players
// got a notification) that a process restart must not silently orphan.
//
// Key prefix: cmoonraid:{raidId}

import { getRedis } from './redis.js'

const RAID_TTL = 3600 // 1 hour — a raid resolves in minutes; this only covers restart survival

// Short-lived in-process cache of the full scan — see scanCMoonRaidsCached().
const RAID_SCAN_TTL_MS = 3000
let raidScan = null
let raidScanAt = 0
let raidScanInflight = null

async function scanKeys(pattern) {
  const redis = getRedis()
  const keys = []
  let cursor = '0'
  do {
    const [next, batch] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100)
    cursor = next
    keys.push(...batch)
  } while (cursor !== '0')
  return keys
}

// Sockets and timer handles cannot be serialized and are always reconstructed on restore (the
// caller re-derives them from roundDeadlineAt/joinDeadlineAt). `participants` is stored as a
// plain array (Map isn't JSON-serializable) — the caller rebuilds the Map keyed by userId. Must
// mirror the FULL runtime raid shape documented at the top of cmoonRaidSocket.js — a field
// missing here (enemyStats in particular, previously stored under the wrong key `enemyMaxHp`,
// which doesn't exist on the raid object at all) silently reconstructs a broken raid that only
// fails once something actually reads it, e.g. resolveRaidRound crashing on
// `enemyMember.critChanceFromPercent` the next time a restored raid's round closes.
function serializeRaid(raid) {
  return {
    id: raid.id,
    enemyMemberId: raid.enemyMemberId,
    cMoonId: raid.cMoonId,
    cMoonName: raid.cMoonName,
    cMoonIsPrestige: raid.cMoonIsPrestige,
    initiatorUsername: raid.initiatorUsername,
    // Was missing before, so a restart dropped the boss's taunt lines for the rest of the raid.
    enemyTaunts: raid.enemyTaunts,
    discordChannelId: raid.discordChannelId,
    discordThreadId: raid.discordThreadId,
    status: raid.status,
    enemyName: raid.enemyName,
    enemyImagePath: raid.enemyImagePath,
    enemySounds: raid.enemySounds,
    battleMusicPath: raid.battleMusicPath,
    enemyStats: raid.enemyStats,
    enemyHpRemaining: raid.enemyHpRemaining,
    roundNumber: raid.roundNumber,
    currentEnemyAction: raid.currentEnemyAction,
    roundDeadlineAt: raid.roundDeadlineAt,
    joinDeadlineAt: raid.joinDeadlineAt,
    participants: Array.from(raid.participants.values()),
    roundLog: raid.roundLog,
    startedAt: raid.startedAt,
    combatStartedAt: raid.combatStartedAt,
    endedAt: raid.endedAt,
    outcome: raid.outcome,
    // Special attacks — see the raid object's own shape comment in cmoonRaidSocket.js. A field
    // missing here silently drops it on restart, same trap that comment already warns about for
    // enemyStats — so these are listed explicitly rather than trusted to a future caller's memory.
    cMoonSpecialAttack: raid.cMoonSpecialAttack,
    enemySpecialAttack: raid.enemySpecialAttack,
    // This boss's OWN member-level special-attack overrides — see pickRaidEnemySpecialAttack's
    // own comment in cmoonRaidSocket.js. Missing here would silently drop every override on
    // restart, falling the boss back to its faction's single shared attack for the rest of the
    // raid — same "a field missing here silently drops it" trap as enemySpecialAttack above.
    enemySpecialAttackCandidates: raid.enemySpecialAttackCandidates,
    enemyHitStreak: raid.enemyHitStreak,
    partyAtkBonus: raid.partyAtkBonus,
    enemyAtkBonus: raid.enemyAtkBonus,
    // The non-stacking, time-limited attack-raise pair (RAISE_ALLY_ATTACK) — see raid's own shape
    // comment in cmoonRaidSocket.js. Same "a field missing here silently drops it on restart" trap
    // as cMoonSpecialAttack/enemySpecialAttack above; these four were missing until caught in
    // adversarial review, which would have reset an active raise buff to inactive (and its own
    // amount to the restoreCMoonRaids fallback of 0) on every server restart.
    partyAtkRaiseAmount: raid.partyAtkRaiseAmount,
    partyAtkRaiseTurnsRemaining: raid.partyAtkRaiseTurnsRemaining,
    enemyAtkRaiseAmount: raid.enemyAtkRaiseAmount,
    enemyAtkRaiseTurnsRemaining: raid.enemyAtkRaiseTurnsRemaining,
    enemyParalyzedTurns: raid.enemyParalyzedTurns,
    partyParalyzedTurns: raid.partyParalyzedTurns,
    // The boss's own shared poison status (POISON_OPPONENT, player-cast) — same missing-field
    // trap as every other raid-level status field above; without these, a restart would silently
    // cure the boss of an active poison mid-raid.
    enemyPoisonAmount: raid.enemyPoisonAmount,
    enemyPoisonTurnsRemaining: raid.enemyPoisonTurnsRemaining,
    // The initiator's pre-raid lastCMoonRaidPopupAt (see cmoonraid:leave's own restore comment
    // in cmoonRaidSocket.js) and whether the one-time "extend lobby" window-reset has already been
    // spent (see cmoonraid:toggleKeepOpen) — both raid-level, both silently reset to their
    // "nothing's happened yet" default on a restart if left out here, same trap as every field
    // above this comment already warns about.
    initiatorPreviousPopupCooldownAt: raid.initiatorPreviousPopupCooldownAt,
    // Who ACTUALLY started this raid — never reassigned on a leadership hand-off, unlike
    // isInitiator (see cmoonRaidSocket.js's own raid-shape comment and cmoonraid:leave's successor
    // promotion). Missing this would silently re-enable the cooldown-restore-corruption bug this
    // field exists to prevent, for any raid that survives a restart.
    originalInitiatorUserId: raid.originalInitiatorUserId,
    keepOpenExtensionUsed: raid.keepOpenExtensionUsed,
    // Lobby controls, up-to-8 parties, private lobbies, wind-up telegraphs — see
    // cmoonRaidSocket.js's own raid-shape comment for what each means. speedVotes is a Set
    // in-memory (JSON can't carry one); stored as a plain array, rebuilt into a Set on restore
    // (see restoreCMoonRaids).
    maxParticipants: raid.maxParticipants,
    // This raid boss's own round-count safety valve (50-500) — same missing-field trap as above;
    // without this, a restart would silently fall back to RAID_MAX_ROUNDS_SAFETY regardless of
    // what the boss was actually configured with.
    roundLimit: raid.roundLimit,
    isPrivate: raid.isPrivate,
    // Snapshotted admin toggle for the captain boost effect (see GlobalGameConfig.
    // cMoonCaptainBoostEnabled) — same missing-field trap as above; without this, a restart would
    // silently turn the effect off for the rest of an in-flight raid that had it on.
    captainBoostEnabled: raid.captainBoostEnabled,
    // Snapshotted admin toggle for solo queueing (see GlobalGameConfig.cMoonRaidSoloQueueEnabled)
    // plus the join-window length it needs to re-arm a fresh countdown with — same missing-field
    // trap as above; without these, a restart would silently re-allow solo-starting a raid whose
    // admin had disabled it, and would have no window length to re-arm with if needed.
    soloQueueEnabled: raid.soloQueueEnabled,
    joinWindowMs: raid.joinWindowMs,
    // GlobalGameConfig.cMoonRaidLastJoinerGraceSeconds, snapshotted, plus the deadline it's
    // currently counting down to (if any) — same missing-field trap as every other snapshot
    // above: losing fullPartyGraceDeadlineAt on restart would either strand a full, FORMING raid
    // in limbo forever (sweep() never finding a deadline to compare against, so the join handler
    // becomes the only thing that can ever call startCombat again) or, worse, silently resume it
    // as effectively "no grace at all" at the next sweep() tick if that branch instead treated a
    // missing deadline as already-expired.
    lastJoinerGraceMs: raid.lastJoinerGraceMs,
    fullPartyGraceDeadlineAt: raid.fullPartyGraceDeadlineAt,
    leaderKeepOpen: raid.leaderKeepOpen,
    speedVotes: Array.from(raid.speedVotes || []),
    windUpMoves: raid.windUpMoves,
    currentWindUp: raid.currentWindUp,
    // The map resolved for this raid at creation (see resolveMapForRaid in
    // server/utils/cmoonEnemyMap.js) — same missing-field trap as every other snapshot above;
    // without these, a restart would silently drop the raid back to no map/no hazard effects
    // mid-fight.
    mapId: raid.mapId,
    mapName: raid.mapName,
    mapIsBaseMap: raid.mapIsBaseMap,
    mapBackgroundAnimation: raid.mapBackgroundAnimation,
    mapBackgroundColor: raid.mapBackgroundColor,
    mapSpecialThresholdReduction: raid.mapSpecialThresholdReduction,
    mapPoisonAmount: raid.mapPoisonAmount,
    mapPoisonIntervalRounds: raid.mapPoisonIntervalRounds,
    mapPoisonAffectsPlayers: raid.mapPoisonAffectsPlayers,
    mapPoisonAffectsEnemies: raid.mapPoisonAffectsEnemies,
    mapHealAmount: raid.mapHealAmount,
    mapHealIntervalRounds: raid.mapHealIntervalRounds,
    mapHealAffectsPlayers: raid.mapHealAffectsPlayers,
    mapHealAffectsEnemies: raid.mapHealAffectsEnemies,
    mapFogOfWarEnabled: raid.mapFogOfWarEnabled,
    // Raid "epic feel" toggles (see cmoonEnemyRaid.js's own header comment on all seven mechanics,
    // and the raid object's own shape comment in cmoonRaidSocket.js) — same missing-field trap as
    // every other snapshot above: an admin-config field left out here silently falls back to off/
    // default on restart (survivable, if annoying), but a RUNTIME counter left out (phasesFired,
    // the momentum/stagger turn counters, enrageTriggered, milestonesFired) would be far worse —
    // it would let a permanent one-time effect like enrage or a phase breakpoint RE-FIRE after a
    // restart, since the raid would forget it had already happened.
    raidPhasesEnabled: raid.raidPhasesEnabled,
    raidPhaseAttackChanceStep: raid.raidPhaseAttackChanceStep,
    raidPhaseBaseDamageStep: raid.raidPhaseBaseDamageStep,
    raidPhaseStaggerRounds: raid.raidPhaseStaggerRounds,
    raidPhaseStaggerDamageBonus: raid.raidPhaseStaggerDamageBonus,
    phasesFired: raid.phasesFired,
    phaseStaggerTurnsRemaining: raid.phaseStaggerTurnsRemaining,
    raidMomentumEnabled: raid.raidMomentumEnabled,
    raidMomentumHitsToCharge: raid.raidMomentumHitsToCharge,
    raidMomentumDamageBonus: raid.raidMomentumDamageBonus,
    raidMomentumDurationRounds: raid.raidMomentumDurationRounds,
    momentumHitsAccumulated: raid.momentumHitsAccumulated,
    momentumTurnsRemaining: raid.momentumTurnsRemaining,
    raidEnrageEnabled: raid.raidEnrageEnabled,
    raidEnrageAfterRounds: raid.raidEnrageAfterRounds,
    raidEnrageAttackChanceStep: raid.raidEnrageAttackChanceStep,
    raidEnrageBaseDamageStep: raid.raidEnrageBaseDamageStep,
    enrageTriggered: raid.enrageTriggered,
    raidUltimateEnabled: raid.raidUltimateEnabled,
    raidUltimateEveryRounds: raid.raidUltimateEveryRounds,
    raidUltimateBaseDamage: raid.raidUltimateBaseDamage,
    raidUltimateTelegraphRounds: raid.raidUltimateTelegraphRounds,
    ultimateTelegraphActive: raid.ultimateTelegraphActive,
    ultimateFiresThisRound: raid.ultimateFiresThisRound,
    raidTeamComboEnabled: raid.raidTeamComboEnabled,
    raidTeamComboMinHitters: raid.raidTeamComboMinHitters,
    raidTeamComboBonusDamage: raid.raidTeamComboBonusDamage,
    raidDamageBonus: raid.raidDamageBonus,
    raidMilestonesEnabled: raid.raidMilestonesEnabled,
    milestonesFired: raid.milestonesFired,
    // Mid-fight element-shift rules + the fire-once backstop (see CMoonEnemyElementShift's own
    // schema comment) — same missing-field trap as every other runtime counter above: left out
    // here, a restart would forget every shift already fired and let one re-fire, same "don't
    // flicker on a later heal-back" bug phasesFired already guards against. The CURRENT element
    // itself needs no separate entry here — it already lives on enemyStats (persisted wholesale
    // above), which closeRound mutates in place when a shift fires.
    elementShifts: raid.elementShifts,
    firedElementShiftIds: raid.firedElementShiftIds,
    // Party-size HP/reward scaling (see CMoonEnemyMember.raidSizeScalingEnabled's own schema
    // comment) — same missing-field trap as every config/runtime field above. The two *Enabled/
    // MinPercent config fields falling back to defaults on restart would be survivable, but
    // sizeScalePercent is the ALREADY-RESOLVED value resolveCMoonRaidOutcome scales
    // cMoonPointsReward/reward rolls by at the end of the fight — losing it would silently revert
    // an in-flight scaled-down raid's eventual payout back to full price after a restart, even
    // though its boss HP (already folded into enemyStats.maxHp/enemyHpRemaining above) stays
    // correctly scaled either way.
    raidSizeScalingEnabled: raid.raidSizeScalingEnabled,
    raidSizeScalingMinPercent: raid.raidSizeScalingMinPercent,
    sizeScalePercent: raid.sizeScalePercent,
    // Easy/Medium/Hard (see CMoonEnemyMember.raidDifficultyTiersEnabled's own schema comment) —
    // same missing-field trap/reasoning as the party-size fields just above: difficultyTier is
    // this specific raid's own choice (never re-derivable after the fact), and
    // combinedScalePercent is the already-resolved payout multiplier resolveCMoonRaidOutcome
    // reads at the end of the fight.
    difficultyTier: raid.difficultyTier,
    difficultyPercent: raid.difficultyPercent,
    combinedScalePercent: raid.combinedScalePercent,
  }
}

export async function setCMoonRaid(raidId, raid) {
  const redis = getRedis()
  await redis.setex(`cmoonraid:${raidId}`, RAID_TTL, JSON.stringify(serializeRaid(raid)))
  raidScan = null // a process that writes raid state reads its own writes
}

export async function delCMoonRaid(raidId) {
  const redis = getRedis()
  await redis.del(`cmoonraid:${raidId}`)
  raidScan = null
}

// For polled read-only callers (the Raid Den spectator endpoint): shares one scan between every
// request in this process for a few seconds. Restore-on-boot must keep using scanCMoonRaids().
export function scanCMoonRaidsCached() {
  if (raidScan && Date.now() - raidScanAt < RAID_SCAN_TTL_MS) return Promise.resolve(raidScan)
  raidScanInflight ??= scanCMoonRaids()
    .then((raids) => { raidScan = raids; raidScanAt = Date.now(); return raids })
    .finally(() => { raidScanInflight = null })
  return raidScanInflight
}

export async function scanCMoonRaids() {
  const redis = getRedis()
  const keys = await scanKeys('cmoonraid:*')
  const results = new Map()
  if (!keys.length) return results
  const values = await redis.mget(...keys)
  for (let i = 0; i < keys.length; i++) {
    if (!values[i]) continue
    try {
      const raidId = keys[i].slice('cmoonraid:'.length)
      results.set(raidId, JSON.parse(values[i]))
    } catch { /* skip corrupt entries */ }
  }
  return results
}
