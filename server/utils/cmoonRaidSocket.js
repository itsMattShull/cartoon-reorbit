// server/utils/cmoonRaidSocket.js
//
// Real-time runtime for cMoon Enemy Battles "raid boss" co-op fights: up to 4 cMoon members —
// from ANY cMoons, not just the initiator's — fighting a single CMoonEnemyMember (isRaidBoss =
// true) together, live, all facing the same rolled enemy action every round. Open raids are
// listed in the Raid Boss Lobby (cmoonraid:lobbySubscribe below; UI in
// components/newsite/CMoonRaidLobbyModal.vue on the cMoons nav page), and every cMoon member is
// notified when one opens. Each participant fights for, and is credited to, their OWN cMoon —
// see "Cross-cMoon raids" in cmoonEnemyRaid.js for the per-participant snapshot this relies on. Registered per-connection from socket-server.js exactly
// like registerOgGtoons/registerPokemonBattle:
//
//   import { registerCMoonRaid, startCMoonRaidSweep, restoreCMoonRaids } from './utils/cmoonRaidSocket.js'
//   ...
//   io.on('connection', socket => {
//     ...
//     registerCMoonRaid(io, socket, resolveSocketUser)
//   })
//   startCMoonRaidSweep(io)
//   restoreCMoonRaids()
//
// ── Why this lives outside the REST cMoon Enemy Battles endpoints ─────────────────────────────
// server/api/cmoon/battle/*.post.js (the solo 1v1 mode) is a stateless request/response cycle —
// each round is one HTTP call because there's no live opponent to coordinate with (see
// CMoonEnemyBattle's own schema comment). A raid has up to 4 real people who all need to see each
// other's moves land in the same instant, which a request/response API cannot do — hence this
// file, following the same Socket.IO pattern the rest of this codebase's other live multiplayer
// features (Clash, original gToons, Pokemon battles) already use. There is deliberately NO REST
// endpoint for starting, joining, or acting in a raid.
//
// ── Round model ("one shared boss move per round") ─────────────────────────────────────────────
// Every round the enemy rolls exactly ONE action (rollEnemyAction) and EVERY alive participant's
// own chosen action is resolved against that same value (resolveRaidRound in cmoonEnemyRaid.js) —
// a deliberate design choice so the party is genuinely facing one fight together, not four
// coincidentally-simultaneous 1v1s that happen to share an HP bar. The enemy's action for the
// round in progress is never sent to a client before the round resolves — same blind-pick
// discipline the solo battle already has ("the enemy's action is always rolled here, never
// revealed before the player's own is locked in").
//
// A round closes the moment every currently-alive participant has submitted an action, OR when
// its deadline passes (see ROUND_TIMEOUT_SECONDS) — whichever comes first. A participant who
// hasn't acted by the deadline is auto-filled with a uniform-random action (rollEnemyAction is
// reused for this — it is already exactly "pick 1 of 4 actions uniformly," it does not matter
// that its name says "enemy") so one AFK party member can never freeze the raid forever. A
// participant whose own HP reaches 0 is knocked out: they stop being asked for actions and no
// longer block a round from closing, but their CMoonEnemyRaidParticipant row is never removed —
// on a party WIN they still receive the shared reward (see resolveCMoonRaidOutcome), since the
// whole point of one shared roll is that nobody who showed up loses out to bad personal luck.
//
// ── Security ────────────────────────────────────────────────────────────────────────────────
// Every handler resolves the acting user via resolveSocketUser(socket) — the same helper every
// other socket feature in this codebase uses — never a client-supplied userId. Eligibility
// (in a cMoon, active, not banned, no other active raid or solo battle, personal win count
// against this member's minPriorDefeats) is re-checked fresh against the database on EVERY
// raid:start/raid:join, never trusted from a stale client-held snapshot. The enemy's own action
// and every OTHER participant's chosen action for the round in progress are never sent to a
// client before that round resolves.
//
// ── Process locality ────────────────────────────────────────────────────────────────────────
// Like ogGtoonsSocket.js, raid state here is in-memory and single-process by design (mirrored to
// Redis for restart survival — see cmoonRaidRedisState.js). Emits use io.local for the same
// reason: nothing here is sharded across processes, so a plain io.to() would round-trip every
// payload through the Redis adapter for nothing.
//
// ── Timers ──────────────────────────────────────────────────────────────────────────────────
// Rather than one setTimeout per raid per phase (join window, then one per round) — which would
// need careful clearTimeout bookkeeping and cannot survive a process restart without being
// reconstructed — a single periodic sweep (see startCMoonRaidSweep, every SWEEP_INTERVAL_MS)
// scans every in-memory raid and closes any join window or round whose deadline has passed. This
// also means a raid restored from Redis after a restart (see restoreCMoonRaids) needs no special
// timer-reconstruction logic at all: it simply gets caught by the next sweep tick once its
// deadline passes. The cost is a few seconds of extra latency on a deadline firing exactly on
// time, which is a fine trade for a mini-game with no competitive-precision requirement.

import { randomUUID } from 'crypto'
import { prisma as db } from '../prisma.js'
import { getGlobalConfig, getPlayerCombatMaxHp, isCMoonCaptain, resolveCaptainDisplayCMoonId, displayRankName, setChosenSpecialAttack } from './cmoon.js'
import { grantRewardInTx, enqueueCtoonJobs, processAchievementsForUser } from './achievements.js'
import { recomputeCMoonPointsForUsers } from '../cron/cmoon-points-aggregate.js'
import { announceCMoonRaidBoss, resolveCMoonRaidDiscordChannelId, sendCMoonTeamUpdate, startThreadFromMessage, notifyRaidStartingByUserIds } from './discord.js'
import { getActiveBossLoreRiddle } from './cmoonRiddle.js'
import { notifyCMoonRaidLobbyOpened, notifyCMoonRaidKickedAfk } from './notifications.js'
import { pushUserNotifications } from './realtimeNotify.js'
import {
  buildGrantableReward, isValidPlayerSubmittedAction, rollEnemyAction, rollEnemyRewards,
  SPECIAL_ACTION, PARALYZED_ACTION, HIT_STREAK_THRESHOLD, mergeTauntPools,
  pickEffectiveSpecialAttack, SPECIAL_ATTACK_SELECT, pickWeightedSpecialAttack,
  pickEffectiveElement, resolveElementalMultiplierPercent, detectElementShiftsCrossed,
} from './cmoonEnemyBattle.js'

// Selected on both the boss's own element (cmoonraid:start) and each participant's own
// chosenElement (loadParticipantProfile) — just otherElementId/kind/value, the only shape
// resolveElementalMultiplierPercent ever reads, same "plain data in, plain data out" stance this
// whole combat-math pipeline already takes.
const ELEMENT_MATCHUPS_SELECT = { select: { otherElementId: true, kind: true, value: true } }
import { resolveMemberSoundPaths, RAID_ROUND_LIMIT_MIN, RAID_ROUND_LIMIT_MAX } from './cmoonEnemy.js'
import { resolveMapForRaid } from './cmoonEnemyMap.js'
import { markEnemyOfferAccepted } from './cmoonEnemyAnalytics.js'
import { announceTeamEnemiesMilestone, checkAndAnnounceSeasonGoalReached } from './cmoonDiscordEvents.js'
import {
  resolveRaidRound, JOIN_WINDOW_SECONDS, ROUND_TIMEOUT_SECONDS, MAX_PARTY_SIZE, RAID_MAX_ROUNDS_SAFETY, LAST_JOINER_GRACE_SECONDS,
  checkRaidBossAvailability, applyRaidSpecialAttack, applyReflectDamage, applySiphonHealth, participantCMoonId, raidCMoonIds, raidPartyLabel,
  splitRaidPoints, rankTierLevel, publicParticipantTeam, buildRaidLobby, rollWindUpMove,
  effectiveHitStreakThreshold,
  detectPhaseBreakpointsCrossed, applyPhaseEscalation, countLandedPartyHits, shouldEnrageTrigger, applyEnrageEscalation,
  isUltimateFireRound, isUltimateTelegraphRound, shouldTeamComboTrigger, detectMilestonesCrossed,
  computeRaidSizeScalePercent, filterAndScaleRaidRewardRows, resolveRaidDifficultyPercent,
} from './cmoonEnemyRaid.js'
import * as raidRedis from './cmoonRaidRedisState.js'
import { buildRaidBattleReport } from './cmoonRaidBattleReport.js'
import { createQuickChatCooldownTracker } from './cmoonQuickChat.js'

const SWEEP_INTERVAL_MS = 2000
// Safety valve for a FORMING raid stuck alone with solo queueing disabled for its cMoon (see
// sweep's own comment on the re-arm branch below) — the IN_PROGRESS equivalent of
// RAID_MAX_ROUNDS_SAFETY/roundLimit. 30 minutes is generous enough that a leader who stepped away
// for a few minutes, or whose connection briefly dropped, is never caught by it.
const SOLO_FORMING_ABANDON_MS = 30 * 60 * 1000
const EV = (name) => `cmoonraid:${name}`
// Shared across every connection this process handles (see createQuickChatCooldownTracker's own
// comment on why an in-memory Map, not Redis, is the right tradeoff here) — one tracker for the
// whole module, not per-raid, since the 2-second cooldown is per PLAYER regardless of which raid
// they're chatting in.
const quickChatCooldown = createQuickChatCooldownTracker()
const raidRoom = (raidId) => `cmoonraid:room:${raidId}`
// Every socket with the Raid Boss Lobby open (see cmoonraid:lobbySubscribe) — gets the full open
// raid list pushed whenever it changes.
const LOBBY_ROOM = 'cmoonraid:lobby'
const REWARD_METHOD = 'CMOON_ENEMY_RAID_WIN'

/* ── In-memory state (single-process — see header) ──────────────────────────────────────────
 * raid: {
 *   id, enemyMemberId, cMoonId, cMoonName, status: 'FORMING'|'IN_PROGRESS'|'RESOLVED',
 *   discordChannelId,                        // resolved once at creation, see resolveCMoonRaidDiscordChannelId
 *                                             // — always the single shared raid-boss channel now, never
 *                                             // a per-cMoon one; see postRaidStartToBossThread below
 *   discordThreadId,                         // this BOSS's own persistent thread (CMoonEnemyMember.
 *                                             // discordThreadId), copied onto the raid once resolved (may
 *                                             // lag the raid's own creation by a round trip the first time
 *                                             // a boss is ever raided) — null until then, and forever if
 *                                             // thread creation failed; see raidDiscordPostTarget below
 *                                             // for the fallback this implies
 *   enemyName, enemyImagePath,               // display snapshot, taken once at creation
 *   enemySounds: { appearSoundPath, damageTakenSoundPath, damageAvoidedSoundPath,
 *                  attackingSoundPath, victorySoundPath, defeatSoundPath },  // ditto
 *   battleMusicPath,                         // ditto — the faction's own looping battle music
 *   enemyStats: { maxHp, critChanceAgainstPercent, critChanceFromPercent, cMoonPointsReward,
 *                 attackAccuracyPercent },
 *   enemyHpRemaining, roundNumber, currentEnemyAction, roundDeadlineAt, joinDeadlineAt,
 *   participants: Map<userId, { userId, username, hpRemaining, maxHp, knockedOutAt, isInitiator,
 *                                pendingAction, joinedAt,
 *                                hitStreak,       // consecutive-landed-hit counter; firing a
 *                                specialCharged,  // charged special BANKS any amount over
 *                                                 // HIT_STREAK_THRESHOLD rather than zeroing it
 *                                                 // (5 hits, fire at 3 -> 2 banked toward the
 *                                                 // next charge) — see closeRound's own comment.
 *                                // per-participant snapshot taken at start/join — see
 *                                // "Cross-cMoon raids" in cmoonEnemyRaid.js:
 *                                cMoonId, cMoonName, cMoonColor, cMoonAvatarPath,
 *                                cMoonIsPrestige, prestigeLevel,  // whether the TEAM they joined
 *                                                 // as is a prestige cMoon, and their own
 *                                                 // prestige level — purely cosmetic (see
 *                                                 // CMoonRaidFighter.vue's holographic shimmer +
 *                                                 // "Prestige N" badge), snapshotted once here
 *                                                 // exactly like every other field in this list.
 *                                rankName, rankTierName, rankTierLevel, rankTierCount,
 *                                specialAttack,
 *                                isCaptain }>,   // whether THEY were a captain of THEIR OWN
 *                                                // cMoon at join time (CMoonCaptain — see
 *                                                // server/utils/cmoon.js's own comment) — purely
 *                                                // cosmetic (CMoonRaidFighter.vue's glow/badge,
 *                                                // the raid page's one-time entrance banner),
 *                                                // never a gameplay effect. A raid can have zero,
 *                                                // one, or several captains at once, from the
 *                                                // same or different cMoons.
 *   roundLog: [], startedAt, combatStartedAt, endedAt, outcome, resolving,
 *
 *   // ── Special attacks (see CMoonSpecialAttack's own schema comment and this file's sibling
 *   // cmoonEnemyRaid.js header comment for the full party-wide-vs-per-participant design) ────
 *   cMoonSpecialAttack,   // the INITIATOR's cMoon special, kept only so a participant restored
 *                         // from a pre-cross-cMoon Redis snapshot (no own `specialAttack` field)
 *                         // can still fire theirs — see restoreCMoonRaids. Live code reads each
 *                         // participant's OWN p.specialAttack instead: in a cross-cMoon party
 *                         // every member fires their own cMoon's special.
 *   enemySpecialAttack,   // same shape, from enemyMember.faction.specialAttack, or null — NEVER
 *                         // sent to a client in advance (see publicRaidView), same "don't spoil
 *                         // the enemy's kit" stance the solo battle already takes.
 *   enemySpecialAttackCandidates, // this boss's OWN member-level overrides (see
 *                         // CMoonEnemyMemberSpecialAttack), pre-flattened to [{ ...attack,
 *                         // usePercent }]. When non-empty, ALWAYS used instead of enemySpecialAttack
 *                         // above (pickRaidEnemySpecialAttack) — a fresh weighted roll each time
 *                         // the boss's streak fires, so a boss with several rows can fire a
 *                         // different one each time rather than always the same.
 *   enemyHitStreak,       // the boss's own SHARED streak — advances the instant its one rolled
 *                         // action lands on at least one alive participant, resets otherwise.
 *   partyAtkBonus,        // PERMANENT net damage modifier EVERY participant's own landed hit gets,
 *   enemyAtkBonus,        // for the rest of the fight — driven ONLY by LOWER_OPPONENT_ATTACK
 *                         // (lowered by the boss's own cast against the party -> partyAtkBonus;
 *                         // lowered by a player's cast against the boss -> enemyAtkBonus), and
 *                         // cumulative/stacking across casts, same as a solo battle. The OTHER
 *                         // contributor to each side's effective attack bonus is the time-limited,
 *                         // non-stacking raise pair just below — resolveRaidRound is always
 *                         // called with the SUM of this permanent value and whichever raise is
 *                         // currently active (see closeRound), never this field alone.
 *   partyAtkRaiseAmount,          // RAISE_ALLY_ATTACK's own non-stacking, time-limited pair — at
 *   partyAtkRaiseTurnsRemaining,  // most ONE attack-raise can be active for the party at once (a
 *   enemyAtkRaiseAmount,          // cast while turnsRemaining > 0 is a no-op, see
 *   enemyAtkRaiseTurnsRemaining,  // applyRaidSpecialAttack), amount/turnsRemaining set together
 *                                 // when one fires (from attack.amount/raiseDurationRounds) and
 *                                 // turnsRemaining decremented by 1 every round it's active — the
 *                                 // instant it hits 0, amount is zeroed too and a fresh raise can
 *                                 // fire again. The enemy pair is its own self-raise (meaningless
 *                                 // unless the faction's special is itself RAISE_ALLY_ATTACK,
 *                                 // since a solo boss has no real "allies" either).
 *   enemyParalyzedTurns,  // rounds left where the boss's one shared action whiffs for everyone —
 *   partyParalyzedTurns,  // set by a PLAYER's PARALYZE_OPPONENT. Rounds left where EVERY alive
 *                         // participant's own action whiffs that round regardless of what they
 *                         // chose/were auto-filled with — set by the boss's own auto-fired
 *                         // PARALYZE_OPPONENT (see this feature's "whole party" boss-target
 *                         // decision). Both decrement by 1 every round they're used, same
 *                         // "elapses the round it's consulted in" semantics as the solo battle —
 *                         // and, like the raise pair above, non-stacking: a cast while already
 *                         // > 0 is a no-op rather than adding to the remaining turns.
 *
 *   // ── Lobby controls / up to 8 players / private lobbies / wind-up telegraphs ──────────────
 *   maxParticipants,      // this party's own cap, 1-8, snapshotted from
 *                         // CMoonEnemyMember.maxParticipants at creation (see cmoonraid:start).
 *   roundLimit,           // this raid's own round-count safety valve, 50-500, snapshotted from
 *                         // CMoonEnemyMember.raidRoundLimit at creation — see closeRound's own
 *                         // ABANDONED branch.
 *   isPrivate,            // never listed in the site-wide lobby / notified / announced when true
 *                         // (see CMoonEnemyRaid.isPrivate) — still joinable by anyone with the URL.
 *                         // Forced false at creation if GlobalGameConfig.
 *                         // cMoonRaidPrivateLobbiesEnabled was off then, regardless of what the
 *                         // client requested.
 *   soloQueueEnabled,     // GlobalGameConfig.cMoonRaidSoloQueueEnabled, snapshotted once at
 *                         // creation. False means this raid may never START (forceStart or
 *                         // sweep()'s auto-start) while fewer than 2 players have joined — see
 *                         // cmoonraid:forceStart and sweep()'s own comments. Never affects an
 *                         // already-IN_PROGRESS raid.
 *   joinWindowMs,         // the exact join-window length (ms) this raid was created with —
 *                         // snapshotted so sweep() (synchronous, can't await a fresh config
 *                         // fetch) can re-arm an identical fresh window when it declines to
 *                         // auto-start a still-solo raid (see soloQueueEnabled above).
 *   captainBoostEnabled,  // GlobalGameConfig.cMoonCaptainBoostEnabled, snapshotted once at
 *                         // creation (an admin flipping it mid-raid never retroactively changes
 *                         // an in-flight raid, same snapshot discipline as maxParticipants/
 *                         // roundLimit above). Whether it's actually IN EFFECT right now also
 *                         // depends on whether a captain is currently in the party — that part is
 *                         // recomputed live every time (see anyCaptainPresent/
 *                         // effectiveHitStreakThreshold), never snapshotted, since a captain can
 *                         // join a still-FORMING raid after someone else started it.
 *   originalInitiatorUserId, // whoever's cmoonraid:start actually created this raid — set once,
 *                         // NEVER reassigned on a leadership hand-off (see cmoonraid:leave's own
 *                         // successor-promotion comment). The CURRENT leader (isInitiator:true on
 *                         // some participant) can change hands; this cannot. Exists specifically
 *                         // so the pre-raid-popup-cooldown restore (initiatorPreviousPopupCooldownAt
 *                         // below) is only ever applied to the ONE user it was actually snapshotted
 *                         // from — a promoted successor's lastCMoonRaidPopupAt was never stamped
 *                         // by this raid at all, so restoring to the original starter's snapshot
 *                         // for THEM would silently corrupt their own, unrelated cooldown.
 *   leaderKeepOpen,       // the initiator has paused sweep()'s join-window auto-start.
 *   speedVotes,           // Set<userId> of current participants who voted to cut the join window
 *                         // down to 5s (see maybeApplySpeedVote) — NOT JSON-serializable, stored
 *                         // as a plain array in Redis and rebuilt into a Set on restore.
 *   windUpMoves,          // this boss's own CMoonEnemyWindUpMove rows, snapshotted at creation —
 *                         // empty unless CMoonEnemyMember.windUpEnabled was true then.
 *   currentWindUp,        // { message, direction, bonusType, bonusAmount } for the round in
 *                         // progress if one of windUpMoves just fired (see openRound), else null —
 *                         // only message/direction are ever sent to a client (see publicRaidView).
 * }
 */
const raids = new Map()       // raidId -> raid
const raidByUser = new Map()  // userId -> raidId

function fireSync(raidId, raid) {
  raidRedis.setCMoonRaid(raidId, raid).catch(e => console.error('[cmoonRaidRedisState] setCMoonRaid:', e))
}
function fireDelete(raidId) {
  raidRedis.delCMoonRaid(raidId).catch(e => console.error('[cmoonRaidRedisState] delCMoonRaid:', e))
}

function destroyRaid(raidId) {
  const raid = raids.get(raidId)
  if (!raid) return
  for (const uid of raid.participants.keys()) {
    if (raidByUser.get(uid) === raidId) raidByUser.delete(uid)
  }
  raids.delete(raidId)
  fireDelete(raidId)
  broadcastLobby()
}

/* ── Raid Boss Lobby ──────────────────────────────────────────────────────────────────────────
 * The `io` the lobby pushes through — set by registerCMoonRaid/startCMoonRaidSweep (both run with
 * the one socket-server io), so lifecycle helpers without an io parameter (destroyRaid) can still
 * refresh the lobby. Coalesced to one push per tick: a burst of joins/leaves/starts in the same
 * tick sends the list once, not once per change.
 */
let lobbyIo = null
let lobbyPushQueued = false
function broadcastLobby() {
  if (!lobbyIo || lobbyPushQueued) return
  lobbyPushQueued = true
  setImmediate(() => {
    lobbyPushQueued = false
    try {
      lobbyIo.local.to(LOBBY_ROOM).emit(EV('lobby'), { raids: buildRaidLobby(raids.values()), serverNow: Date.now() })
    } catch (err) {
      console.error('[cmoonRaidSocket] lobby broadcast failed:', err?.message || err)
    }
  })
}

// Recomputed fresh every time (never snapshotted) — a captain can join a still-FORMING raid after
// someone else started it, so "is anyone a captain right now" can change over a raid's lifetime
// even though raid.captainBoostEnabled itself (the admin toggle) is fixed at creation. Cheap: at
// most 8 participants.
function anyCaptainPresent(raid) {
  return Array.from(raid.participants.values()).some(p => p.isCaptain)
}

/* ── Serialization ────────────────────────────────────────────────────────────────────────── */

// Never includes currentEnemyAction (hidden until the round resolves) or any participant's
// pendingAction VALUE — only whether they've locked one in, so the room can see who's still
// deciding without seeing what anyone chose.
function publicRaidView(raid) {
  // Hoisted once rather than re-scanning participants on every one of this function's several
  // reads below (two top-level, plus once per participant in the map further down) — same
  // "compute once per round, not per read" discipline closeRound's own `captainPresent` local
  // already follows for the identical computation.
  const captainPresent = anyCaptainPresent(raid)
  return {
    id: raid.id,
    enemyMemberId: raid.enemyMemberId,
    cMoonId: raid.cMoonId,
    status: raid.status,
    // When this raid was created (ms epoch) — the client's own Cancel Raid button (FORMING only)
    // reads this to gate when it lights up, see that button's own comment in cmoon-raid/[id].vue.
    startedAt: raid.startedAt,
    enemyName: raid.enemyName,
    enemyImagePath: raid.enemyImagePath,
    // The boss's own cMoon Element badge (see CMoonElement's own schema comment) — name/color
    // only, for the ID-card display; null for a boss with none assigned, same as every other
    // optional cosmetic field here.
    enemyElementName: raid.enemyStats.elementName || null,
    enemyElementColor: raid.enemyStats.elementColor || null,
    // Snapshotted once at creation (see the `raid` object's own shape comment below) — six
    // optional battle sounds (already resolved against the faction's own defaults, see
    // resolveMemberSoundPaths) plus the faction's looping battle music, so the raid page can give
    // this fight the same shake/sound/music "juice" components/CMoonBattlePopupHost.vue already
    // gives a solo battle. Null fields mean silent, not an error — same convention as the solo
    // battle's own enemy serialization.
    enemySounds: raid.enemySounds,
    battleMusicPath: raid.battleMusicPath,
    // Snapshotted once at creation (see raid.countdownStartSoundPath's own comment above) — the
    // client plays this once when fullPartyGraceDeadlineAt below transitions from null to set.
    countdownStartSoundPath: raid.countdownStartSoundPath || null,
    // Snapshotted once at creation, same as enemySounds/battleMusicPath above — the full active
    // taunt pool for each trigger moment (see CMoonEnemyTaunt's own schema comment), sent as a
    // list rather than one pre-picked line so the client does its own random pick at the actual
    // moment (appear once at FORMING, crit on a round where the boss lands one), mirroring the
    // solo popup's own useCMoonBattlePopup.js pickRandomTaunt. null when the faction has none
    // configured for either trigger, never an error.
    enemyTaunts: raid.enemyTaunts || null,
    enemyMaxHp: raid.enemyStats.maxHp,
    enemyHpRemaining: raid.enemyHpRemaining,
    roundNumber: raid.roundNumber,
    joinDeadlineAt: raid.joinDeadlineAt,
    roundDeadlineAt: raid.roundDeadlineAt,
    outcome: raid.outcome || null,
    // No party-wide special here any more: each participant carries their OWN cMoon's special
    // (participants[].specialAttack below), since a cross-cMoon party has one per team. Never
    // enemySpecialAttack: the boss's own kit stays unrevealed until it actually fires (see each
    // round's own `specials`, broadcast via cmoonraid:roundResolved), same as the solo battle.
    // The boss's own charge progress toward auto-firing its special — intentionally shown (unlike
    // its actual identity/effect) so the party gets some "it's about to do something" tension, the
    // same way a lot of boss fights telegraph an incoming attack without naming it outright.
    enemyHitStreak: raid.enemyHitStreak || 0,
    enemyParalyzedTurns: raid.enemyParalyzedTurns || 0,
    partyParalyzedTurns: raid.partyParalyzedTurns || 0,
    // The boss's own shared poison status, inflicted by a player's own POISON_OPPONENT cast —
    // same "status inflicted ON the enemy, safe to reveal" reasoning enemyParalyzedTurns already
    // gets just above (this is not the enemy's own kit, see enemySpecialAttack's own comment).
    enemyPoisonAmount: raid.enemyPoisonTurnsRemaining > 0 ? raid.enemyPoisonAmount : 0,
    enemyPoisonTurnsRemaining: raid.enemyPoisonTurnsRemaining || 0,
    // Whether the party's one-at-a-time attack-raise buff is currently active, and for how many
    // more rounds — surfaced so the client can show why a second RAISE_ALLY_ATTACK cast had no
    // effect (see applyRaidSpecialAttack's own non-stacking comment), same spirit as the paralyze
    // counters just above. The enemy's own mirror is never sent, matching enemySpecialAttack's own
    // "don't reveal the boss's kit in advance" stance.
    partyAtkRaiseTurnsRemaining: raid.partyAtkRaiseTurnsRemaining || 0,
    // Kept ONLY as a reasonable display default for a client moment that hasn't loaded any
    // participant yet (e.g. the lobby screen before any charge meters exist) — real per-player
    // charge-meter math now reads participants[].hitStreakThreshold below instead, since each
    // participant's own special attack can set its own requiredHitStreak (1-10, default 3 — see
    // that column's own schema comment) and this is no longer one shared raid-level number.
    hitStreakThreshold: effectiveHitStreakThreshold(HIT_STREAK_THRESHOLD, !!raid.captainBoostEnabled, captainPresent, raid.mapSpecialThresholdReduction),
    // Explicit boolean the client reads for its "Captain boost" overlay — replaces a client-side
    // heuristic that used to compare hitStreakThreshold against a hardcoded 3, which broke the
    // moment per-attack requiredHitStreak existed (an attack configured with its OWN threshold
    // below 3 would have shown the overlay even with the toggle off/no captain present).
    captainBoostActive: !!raid.captainBoostEnabled && captainPresent,
    // How many players this raid's party can hold — snapshotted from
    // CMoonEnemyMember.maxParticipants at creation (1-8); the client reads this instead of a
    // hardcoded "4" for slot counts/labels.
    maxParticipants: raid.maxParticipants || MAX_PARTY_SIZE,
    // Party-size difficulty/reward scale (see CMoonEnemyMember.raidSizeScalingEnabled's own schema
    // comment) — 100 before combat starts (startCombat is the only place this is ever set for
    // real) and for the remainder of a raid that never had scaling enabled or reached full party
    // size. The client uses this to show a "scaled down for a smaller party" note; enemyMaxHp/
    // enemyHpRemaining above already reflect the scaled value either way, with no separate field
    // needed for THAT part.
    sizeScalePercent: raid.sizeScalePercent ?? 100,
    // Easy/Medium/Hard — null for a boss with tiers disabled, or a raid predating this feature.
    // combinedScalePercent is the TOTAL percent (this tier's own baseline × sizeScalePercent
    // above), same "100 before combat starts" placeholder discipline as sizeScalePercent itself;
    // the client uses difficultyTier for the badge/label and combinedScalePercent for the actual
    // "scaled to N%" note, replacing sizeScalePercent there once a boss has tiers on.
    difficultyTier: raid.difficultyTier ?? null,
    combinedScalePercent: raid.combinedScalePercent ?? 100,
    // Lobby controls (see cmoonraid:toggleKeepOpen/forceStart/voteSpeedUp below) — whether the
    // leader has paused the join-window countdown, and how many current participants have voted
    // to speed the countdown up to 5 seconds.
    leaderKeepOpen: !!raid.leaderKeepOpen,
    speedVoteCount: raid.speedVotes ? raid.speedVotes.size : 0,
    // How many votes are actually needed right now (see requiredSpeedVotes' own comment) — null
    // while voting isn't meaningful yet (fewer than 3 raiders, or the party's already full). The
    // client reads this directly instead of recomputing the 2/3-majority formula itself, so the
    // displayed "(X/Y)" can never drift out of sync with what the server actually requires.
    speedVoteRequired: requiredSpeedVotes(raid),
    // Whether this raid is invite-only (see CMoonEnemyRaid.isPrivate) — display-only; the actual
    // discoverability/eligibility enforcement happens server-side (buildRaidLobby, the join
    // handler's notify/announce gating).
    isPrivate: !!raid.isPrivate,
    // Whether this raid is allowed to start with just the leader in it (see GlobalGameConfig.
    // cMoonRaidSoloQueueEnabled) — display-only, same as isPrivate above; the actual enforcement
    // is cmoonraid:forceStart/sweep() reading raid.soloQueueEnabled directly. Lets the client hide/
    // explain the "Start now" button rather than let a leader click it only to see an error.
    soloQueueEnabled: raid.soloQueueEnabled !== false,
    // Whether the join window is allowed to force-start combat on its own once it expires (see
    // GlobalGameConfig.cMoonRaidJoinWindowAutoStartEnabled) — display-only, same as soloQueueEnabled
    // just above; the actual enforcement is sweep() reading raid.joinWindowAutoStartEnabled
    // directly. Lets the client swap the "closes in Xs" countdown copy for "won't auto-start"
    // messaging instead of implying a fight is about to begin on its own.
    joinWindowAutoStartEnabled: raid.joinWindowAutoStartEnabled !== false,
    // Set once the party's last seat fills (see cmoonraid:join below) and cleared once combat
    // actually starts or the party stops being full again — the client reads this to show a
    // "starting in Xs — pick your special attack now" countdown instead of the normal join-window
    // one, during the one window where cmoonraid:setSpecialAttack can still change what fires in
    // round 1. null the rest of the time (not yet full, or no grace period configured at all).
    fullPartyGraceDeadlineAt: raid.fullPartyGraceDeadlineAt || null,
    // The boss's current wind-up telegraph, if one fired this round — a DELIBERATE, narrow
    // exception to this function's usual "never reveal the enemy's action in advance" rule (see
    // this function's own header comment): a telegraph is SUPPOSED to be visible before it
    // resolves, so players can react. Only the public message/lane are ever exposed here — the
    // configured bonus amount/type stay server-side only (see raid.currentWindUp's own shape,
    // set in openRound) until it actually applies and shows up in a round's own broadcast.
    // Suppressed entirely under the map's own fogOfWarEnabled effect — never "send it and hide
    // it client-side" (see CMoonEnemyMap.fogOfWarEnabled's own schema comment); the telegraph's
    // bonus payoff logic in closeRound is unaffected, only its visibility here.
    currentWindUp: (raid.currentWindUp && !raid.mapFogOfWarEnabled) ? { message: raid.currentWindUp.message, direction: raid.currentWindUp.direction } : null,
    // Raid "epic feel" state (see cmoonEnemyRaid.js's own header comment on all seven mechanics) —
    // only ever sent for the mechanics an admin actually turned on for this boss, same "an
    // inactive toggle costs nothing extra, not even in the payload" spirit windUpMoves takes above.
    // Lets a client that just loaded/reconnected mid-raid render the right meters/banners
    // immediately, rather than waiting for the next round's own broadcast to populate them.
    phases: raid.raidPhasesEnabled ? {
      firedCount: raid.phasesFired.length,
      staggerActive: raid.phaseStaggerTurnsRemaining > 0,
      staggerTurnsRemaining: raid.phaseStaggerTurnsRemaining,
    } : null,
    momentum: raid.raidMomentumEnabled ? {
      hitsAccumulated: raid.momentumHitsAccumulated,
      hitsToCharge: raid.raidMomentumHitsToCharge,
      active: raid.momentumTurnsRemaining > 0,
      turnsRemaining: raid.momentumTurnsRemaining,
    } : null,
    enrageActive: raid.raidEnrageEnabled ? !!raid.enrageTriggered : false,
    // Only the TELEGRAPH is ever surfaced in advance (same "this is SUPPOSED to be visible before
    // it resolves" exception currentWindUp's own comment above already carves out) — whether it
    // fires THIS round shows up for real in that round's own roundResolved broadcast instead, same
    // as every other round-scoped event (teamCombo, momentumCharged, enrageTriggered, etc.).
    ultimateTelegraphActive: raid.raidUltimateEnabled ? !!raid.ultimateTelegraphActive : false,
    // The map resolved for this raid (see resolveMapForRaid in server/utils/cmoonEnemyMap.js),
    // snapshotted once at creation — null only for a raid that predates this feature. The
    // client's own CMoonEnemyMapBackground/CMoonEnemyMapInfoModal read this; fogOfWarEnabled is
    // included so the client knows to show its own "HP hidden" treatment where relevant (raids
    // have no opposing side to hide HP from — that's a PvP-only effect of the same flag).
    map: raid.mapId ? {
      id: raid.mapId, name: raid.mapName, isBaseMap: !!raid.mapIsBaseMap,
      backgroundAnimation: raid.mapBackgroundAnimation, backgroundColor: raid.mapBackgroundColor,
      specialThresholdReduction: raid.mapSpecialThresholdReduction || 0,
      poisonAmount: raid.mapPoisonAmount || 0, poisonIntervalRounds: raid.mapPoisonIntervalRounds || 0,
      poisonAffectsPlayers: !!raid.mapPoisonAffectsPlayers, poisonAffectsEnemies: !!raid.mapPoisonAffectsEnemies,
      healAmount: raid.mapHealAmount || 0, healIntervalRounds: raid.mapHealIntervalRounds || 0,
      healAffectsPlayers: !!raid.mapHealAffectsPlayers, healAffectsEnemies: !!raid.mapHealAffectsEnemies,
      fogOfWarEnabled: !!raid.mapFogOfWarEnabled,
    } : null,
    participants: Array.from(raid.participants.values()).map(p => ({
      userId: p.userId,
      username: p.username,
      // The player's OWN avatar (User.avatar), not their cMoon's crest — shown on the raid
      // screen's fighter card instead of the team avatar per player feedback; the team's color
      // still carries through via publicParticipantTeam's own cMoonColor below (see
      // CMoonRaidFighter.vue's crest/sash split).
      avatar: p.avatar || null,
      hpRemaining: p.hpRemaining,
      // Per-participant, not a single shared value — a party can genuinely have different max
      // HPs if members' cMoon ranks differ (see getPlayerCombatMaxHp() in server/utils/cmoon.js).
      // The client's own PLAYER_MAX_HP constant is gone; this is the only source of truth now.
      maxHp: p.maxHp,
      knockedOut: !!p.knockedOutAt,
      isInitiator: p.isInitiator,
      hasActed: raid.status === 'IN_PROGRESS' && !p.knockedOutAt ? !!p.pendingAction : false,
      // Shown to the WHOLE party, not just this participant themselves — seeing a teammate's
      // meter climb is part of the co-op "epic" feel this feature asked for, and it's no more
      // revealing than their own HP bar already is (unlike the enemy's own kit above, there's no
      // balance-sensitive secret here to protect).
      hitStreak: p.hitStreak || 0,
      specialCharged: !!p.specialCharged,
      // This participant's OWN special-attack charge threshold — their own attack's
      // requiredHitStreak (1-10, default 3), minus 1 under captain boost exactly like
      // closeRound's own per-participant math (see effectiveHitStreakThreshold) — replacing the
      // old single shared raid-level `hitStreakThreshold` field above, since different party
      // members' attacks can now cost different amounts to charge. Falls back to the plain
      // HIT_STREAK_THRESHOLD for a participant with no special attack assigned at all (their own
      // charge meter is moot either way — see cmoonraid:action's own `!p.specialAttack` gate).
      hitStreakThreshold: effectiveHitStreakThreshold(p.specialAttack?.requiredHitStreak, !!raid.captainBoostEnabled, captainPresent, raid.mapSpecialThresholdReduction),
      // This participant's OWN cMoon special (their team's, not the initiator's) — public on
      // purpose: it's that team's kit, shown on their charge meter and their own fire button.
      specialAttack: p.specialAttack || null,
      // Status effects currently afflicting THIS participant (see POISON_OPPONENT's own schema/
      // cmoonEnemyRaid.js comment) — public on purpose, same as their own HP bar: seeing a
      // teammate's poison tick is part of the co-op tension, nothing balance-sensitive to hide.
      // Forced to 0 once knocked out — the per-round tick already skips a KO'd participant
      // (see closeRound's own `if (p.knockedOutAt) continue`) and a party-wide cleanse only ever
      // reaches `alive` participants, so nothing in the engine ever clears this counter for someone
      // who goes down mid-poison; left unguarded here, the client would show a "☠️ N more rounds"
      // badge frozen next to a KO'd name for the rest of the raid even though it can no longer do
      // anything, exactly like `hasActed` just above is forced false once knocked out.
      poisonAmount: !p.knockedOutAt && p.poisonTurnsRemaining > 0 ? p.poisonAmount : 0,
      poisonTurnsRemaining: p.knockedOutAt ? 0 : (p.poisonTurnsRemaining || 0),
      // Team colors + rank to show off on the raid screen — see publicParticipantTeam.
      ...publicParticipantTeam(raid, p),
      // Both null/false until the raid actually resolves (see resolveCMoonRaidOutcome, which
      // mutates these directly onto this same in-memory participant object) — a reward
      // breakdown and first-victory flag for the RESOLVED screen, same shape/intent as the solo
      // battle's own rewardsGranted/isFirstWinAgainstThisEnemy.
      rewardsGranted: p.rewardsGranted || null,
      isFirstWinAgainstThisEnemy: !!p.isFirstWinAgainstThisEnemy,
    })),
    // "Click to view battle report" leaderboard — only buildable (and only meaningful) once the
    // fight is actually over; null the whole rest of the raid so the client never has to guess
    // whether an in-progress fight's partial roundLog would produce a misleading report.
    battleReport: raid.status === 'RESOLVED' ? buildRaidBattleReport({
      roundLog: raid.roundLog,
      participants: Array.from(raid.participants.values()).map(p => ({
        userId: p.userId, username: p.username, hpRemaining: p.hpRemaining, maxHp: p.maxHp,
        knockedOut: !!p.knockedOutAt, isInitiator: p.isInitiator,
      })),
      enemyName: raid.enemyName, enemyMaxHp: raid.enemyStats.maxHp,
      enemyHpRemaining: raid.enemyHpRemaining, outcome: raid.outcome,
    }) : null,
  }
}

function broadcast(io, raid, event, extra) {
  io.local.to(raidRoom(raid.id)).emit(event, { ...publicRaidView(raid), ...extra })
}

/* ── Eligibility (re-checked fresh on every start/join — never trusted from a client) ───────── */

// `reservedForRaidId`: lets a caller that has already reserved this user's slot skip the
// "already in a raid" rejection for that one raid. cmoonraid:join no longer needs it — it now runs
// this BEFORE reserving (see its own comment) and re-checks raidByUser synchronously after.
// "3 more minutes"/"1 more minute" — rounds UP so a cooldown that's about to clear never reads
// as "0 more minutes" (confusing — sounds already-over) and never undercounts how long is left.
function formatCooldownRemaining(nextAllowed) {
  const minutes = Math.max(1, Math.ceil((nextAllowed.getTime() - Date.now()) / 60000))
  return minutes === 1 ? '1 more minute' : `${minutes} more minutes`
}

async function loadEligibility({ userId, enemyMember, reservedForRaidId = null }) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, cMoonId: true, active: true, banned: true, lastCMoonRaidEndedAt: true, lastCMoonRaidAfkKickAt: true },
  })
  if (!user || !user.active || user.banned) return { ok: false, message: 'Not eligible to battle' }
  if (!user.cMoonId) return { ok: false, message: 'You must be in a cMoon to join a raid' }
  // Admin-configurable, off by default (GlobalGameConfig.cMoonRaidRejoinCooldownEnabled/
  // cMoonRaidRejoinCooldownSeconds) — distinct from the popup cooldown above (which only throttles
  // the INITIATOR of a fresh raid): this throttles starting OR joining ANY raid, shared by both
  // cmoonraid:start and cmoonraid:join, to stop a player cycling straight from one raid's end into
  // another and clogging the lobby. See User.lastCMoonRaidEndedAt's own schema comment for exactly
  // when it's stamped — never for a still-FORMING raid merely left or cancelled.
  const raidConfig = await getGlobalConfig()
  const rejoinCooldownSeconds = raidConfig?.cMoonRaidRejoinCooldownSeconds ?? 0
  if (raidConfig?.cMoonRaidRejoinCooldownEnabled && rejoinCooldownSeconds > 0 && user.lastCMoonRaidEndedAt) {
    const nextAllowed = new Date(user.lastCMoonRaidEndedAt.getTime() + rejoinCooldownSeconds * 1000)
    if (nextAllowed > new Date()) {
      return { ok: false, message: `You must wait ${formatCooldownRemaining(nextAllowed)} before joining another raid` }
    }
  }
  // Separate, harsher penalty on top of the general rejoin cooldown above — only ever charged for
  // actually getting AFK-kicked out of a raid (see User.lastCMoonRaidAfkKickAt's own schema
  // comment), never a normal win/loss. Admin-configurable, off by default
  // (GlobalGameConfig.cMoonRaidAfkKickPenaltyEnabled/cMoonRaidAfkKickPenaltySeconds).
  const afkKickPenaltySeconds = raidConfig?.cMoonRaidAfkKickPenaltySeconds ?? 0
  if (raidConfig?.cMoonRaidAfkKickPenaltyEnabled && afkKickPenaltySeconds > 0 && user.lastCMoonRaidAfkKickAt) {
    const nextAllowed = new Date(user.lastCMoonRaidAfkKickAt.getTime() + afkKickPenaltySeconds * 1000)
    if (nextAllowed > new Date()) {
      return { ok: false, message: `You were removed from your last raid for inactivity, which carries an extra wait before you can start or join another: ${formatCooldownRemaining(nextAllowed)}` }
    }
  }
  const activeRaidId = raidByUser.get(userId)
  if (activeRaidId && activeRaidId !== reservedForRaidId) return { ok: false, message: 'You are already in a raid' }
  const activeSolo = await db.cMoonEnemyBattle.findFirst({ where: { userId, status: 'IN_PROGRESS' }, select: { id: true } })
  if (activeSolo) return { ok: false, message: 'Finish your current battle before joining a raid' }
  // cMoon PvP (server/utils/cmoonPvpSocket.js) is a separate live feature with its own "at most
  // one active thing per user" lock — a player can never be in a raid and a PvP match at once.
  const activePvp = await db.cMoonPvpParticipant.findFirst({ where: { userId, activeUserId: userId }, select: { id: true } })
  if (activePvp) return { ok: false, message: 'Finish your current PvP match before joining a raid' }
  if (enemyMember.minPriorDefeats > 0) {
    // SOLO wins only (raidId: null) — a shared raid win, credited to every participant off one
    // kill, must not unlock a harder raid boss faster than someone's own solo record would. Every
    // other minPriorDefeats check on the non-raid side (start.post.js, consider.post.js's
    // non-raid-boss candidates, achievements) deliberately keeps counting raid wins — this is the
    // one gate that's specifically about raid bosses themselves, so it's the one scoped to solo.
    const wins = await db.cMoonEnemyBattle.count({ where: { userId, outcome: 'WIN', raidId: null } })
    if (wins < enemyMember.minPriorDefeats) {
      return { ok: false, message: 'You have not defeated enough enemies to face this one yet' }
    }
  }
  return { ok: true, user }
}

// Small public-shape lookup for other modules that need to know "is this user currently leading
// or in a live raid, and which one" without reaching into this file's private raids/raidByUser
// maps directly — see server/utils/myOrbitSocket.js's "Invite to Raid" handler, the one
// cross-module caller today. Deliberately returns only display-safe fields, never the full raid
// object (participants/rounds/etc. are this module's business alone).
export function getActiveRaidForUser(userId) {
  const raidId = raidByUser.get(userId)
  const raid = raidId ? raids.get(raidId) : null
  if (!raid || raid.status === 'RESOLVED') return null
  return { id: raid.id, status: raid.status, enemyName: raid.enemyName }
}

/* ── Per-participant team/rank/special snapshot ──────────────────────────────────────────────
 * Taken once when a player starts or joins (see "Cross-cMoon raids" in cmoonEnemyRaid.js), never
 * re-read mid-fight: the raid credits and displays the team they joined as, even if they switch
 * cMoons before it resolves. Returns null if the cMoon no longer exists.
 */
let tierCache = { at: 0, tiers: [] }
const TIER_CACHE_MS = 5 * 60 * 1000
async function loadRankTiers() {
  if (Date.now() - tierCache.at < TIER_CACHE_MS) return tierCache.tiers
  const tiers = await db.cMoonRankTier.findMany({ select: { id: true, sortOrder: true } })
  tierCache = { at: Date.now(), tiers }
  return tiers
}

async function loadParticipantProfile(userId, cMoonId) {
  const config = await getGlobalConfig()
  const [cMoon, user, tiers, isCaptain, homeCMoonId] = await Promise.all([
    db.cMoon.findUnique({
      where: { id: cMoonId },
      select: { id: true, name: true, color: true, avatarPath: true, specialAttack: true, isPrestigeCMoon: true },
    }),
    // Also selects chosenSpecialAttack/chosenElement here (merged into the SAME User row lookup
    // rather than separate findUniques) — one query per participant on every raid join/start
    // instead of two or three.
    db.user.findUnique({
      where: { id: userId },
      select: {
        avatar: true,
        currentCMoonRank: { select: { name: true, cMoonId: true, tierId: true, tier: { select: { name: true } } } },
        chosenSpecialAttack: { select: SPECIAL_ATTACK_SELECT },
        prestigeLevel: true,
        // `playerChoice` selected so pickEffectiveElement can re-validate it live below, same
        // stance chosenSpecialAttack's own playerChoice re-check already takes.
        chosenElement: { select: { id: true, playerChoice: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } },
      },
    }),
    loadRankTiers().catch(() => []),
    // Snapshotted once here, same as every other field in this profile — a captain demoted
    // mid-raid keeps the cosmetic treatment for that raid, same "settings persist independent of
    // live changes" stance the rest of this snapshot already takes (team colors, rank, special).
    isCMoonCaptain(cMoonId, userId),
    // GlobalGameConfig.cMoonCaptainDisplayHomeTeamEnabled (default on) — see
    // resolveCaptainDisplayCMoonId's own comment. Non-null only for a captain who's prestiged
    // away from their captained ("home") cMoon; used below to override ONLY the identity shown
    // in this returned profile (team name/color/avatar/isCaptain) — never `cMoon` itself above,
    // so rank-matching and the team's fallback special attack stay correctly tied to this
    // participant's REAL current cMoon regardless of the toggle.
    resolveCaptainDisplayCMoonId(userId, cMoonId, config),
  ])
  if (!cMoon) return null
  // A rank belongs to one cMoon; a leftover rank from a team they've since left isn't shown.
  const rank = user?.currentCMoonRank && user.currentCMoonRank.cMoonId === cMoon.id ? user.currentCMoonRank : null
  // This participant's EFFECTIVE special attack — their own chosen one (see
  // User.chosenSpecialAttackId) if it's still playerChoice-enabled, else their cMoon's own
  // assigned special, exactly like the solo battle now resolves it (see pickEffectiveSpecialAttack
  // in server/utils/cmoonEnemyBattle.js). Snapshotted once here, same as the rest of this profile.
  const specialAttack = pickEffectiveSpecialAttack(user?.chosenSpecialAttack, cMoon.specialAttack)
  const displayCMoon = homeCMoonId
    ? (await db.cMoon.findUnique({
        where: { id: homeCMoonId },
        select: { id: true, name: true, color: true, avatarPath: true, isPrestigeCMoon: true },
      })) || cMoon
    : cMoon
  const effectiveIsCaptain = !!homeCMoonId || isCaptain
  // This participant's own effective cMoon Element — their own chosen one if it's still
  // playerChoice-enabled, else none at all (see pickEffectiveElement's own comment on why there
  // is no cMoon-level fallback the way specialAttack has one). Snapshotted once here, same as
  // the rest of this profile, so a mid-raid change to the player's own choice never retroactively
  // changes an already-joined raid's math.
  const effectiveElement = pickEffectiveElement(user?.chosenElement)
  return {
    // The player's own avatar — see publicRaidView's own comment on why this is shown instead of
    // the cMoon crest. Snapshotted once here, same stance as every other field in this profile.
    avatar: user?.avatar || null,
    cMoonId: displayCMoon.id,
    cMoonName: displayCMoon.name,
    cMoonColor: displayCMoon.color || null,
    cMoonAvatarPath: displayCMoon.avatarPath || null,
    // Whether the TEAM they joined as is itself a prestige cMoon, plus their own prestige level —
    // both purely cosmetic (CMoonRaidFighter.vue's holographic shimmer + "Prestige N" badge), same
    // snapshot-once-never-re-read stance as every other field here.
    cMoonIsPrestige: !!displayCMoon.isPrestigeCMoon,
    prestigeLevel: user?.prestigeLevel || 0,
    isCaptain: effectiveIsCaptain,
    // Overrides the DISPLAYED rank name only, same "Captain" label swap every other surface
    // (cZone, standings, leaderboard) already applies — see displayRankName's own comment.
    // rankTierLevel/rankTierCount below are untouched, so the chevron insignia still reflects
    // their real earned tier underneath the label.
    rankName: displayRankName(rank?.name || null, effectiveIsCaptain),
    rankTierName: rank?.tier?.name || null,
    rankTierLevel: rank ? rankTierLevel(tiers, rank.tierId) : 0,
    rankTierCount: tiers.length,
    specialAttack: specialAttack || null,
    elementId: effectiveElement?.id || null,
    elementMatchups: effectiveElement?.matchupsFrom || [],
  }
}

/* ── Calling every cMoon to the Raid Boss Lobby at raid:start ─────────────────────────────────
 * Raids are cross-cMoon, so every eligible cMoon member hears about it, not just the
 * initiator's team: in a cMoon, active, not banned, not opted out of cMoon enemy popups (a player
 * who turned those off doesn't want raid interruptions either), and with enough personal wins for
 * this boss's minPriorDefeats. One batched write (notifyCMoonRaidLobbyOpened), collapsed into a
 * single unread "×N" alert per player. Fire-and-forget: a failed notification must never fail
 * or roll back the raid, same stance server/utils/discord.js's announce* functions take.
 */
async function notifyRaidLobbyOpened(io, { initiatorUserId, initiatorUsername, enemyMember, cMoonName }) {
  try {
    const candidates = await db.user.findMany({
      where: {
        cMoonId: { not: null }, id: { not: initiatorUserId },
        active: true, banned: false, allowCMoonEnemyPopups: true,
      },
      select: { id: true },
    })
    if (!candidates.length) return
    let eligibleIds = candidates.map(c => c.id)
    if (enemyMember.minPriorDefeats > 0) {
      // Solo wins only, matching loadEligibility's own gate for actually joining this raid boss —
      // otherwise a player could be notified about a raid their real win count doesn't clear yet.
      const winCounts = await db.cMoonEnemyBattle.groupBy({
        by: ['userId'], where: { userId: { in: eligibleIds }, outcome: 'WIN', raidId: null }, _count: { _all: true },
      })
      const winsById = new Map(winCounts.map(w => [w.userId, w._count._all]))
      eligibleIds = eligibleIds.filter(id => (winsById.get(id) || 0) >= enemyMember.minPriorDefeats)
    }
    const written = await notifyCMoonRaidLobbyOpened(db, {
      userIds: eligibleIds, enemyName: enemyMember.name, initiatorUsername, cMoonName,
    })
    // Live "go refetch" ping for whoever has a tab open; everyone else gets it on their next poll.
    pushUserNotifications(io, written)
  } catch (err) {
    console.error('[cmoonRaidSocket] notifyRaidLobbyOpened failed:', err?.message || err)
  }
}

/* ── Lifecycle ────────────────────────────────────────────────────────────────────────────── */

function addParticipant(raid, { userId, username, isInitiator, maxHp, profile = null, pendingJoin = false }) {
  raid.participants.set(userId, {
    userId, username, hpRemaining: maxHp, maxHp, knockedOutAt: null,
    // True only between cmoonraid:join's synchronous slot reservation and its DB confirmation —
    // no team snapshot yet, so publicParticipantTeam shows no team rather than guessing one.
    pendingJoin: !!pendingJoin,
    isInitiator: !!isInitiator, pendingAction: null, joinedAt: Date.now(),
    // Consecutive ROUNDS (not actions) this participant has been auto-filled rather than
    // submitting their own action — see closeRound's own AFK-tracking comment. Reset to 0 the
    // instant they act for real; 4 in a row triggers applyAfkKicks.
    consecutiveAfkRounds: 0,
    hitStreak: 0, specialCharged: false,
    poisonAmount: 0, poisonTurnsRemaining: 0,
    avatar: null,
    cMoonId: null, cMoonName: null, cMoonColor: null, cMoonAvatarPath: null, isCaptain: false,
    cMoonIsPrestige: false, prestigeLevel: 0,
    rankName: null, rankTierName: null, rankTierLevel: 0, rankTierCount: 0,
    specialAttack: null,
    // This participant's own effective cMoon Element (see loadParticipantProfile's own comment) —
    // null/[] here is the correct default for a profile that somehow carries neither (never
    // expected once this feature ships, same defensive-default stance every other field above
    // already takes).
    elementId: null, elementMatchups: [],
    ...(profile || {}),
  })
  raidByUser.set(userId, raid.id)
}

// Undo a join reservation for THIS raid only. Never clears raidByUser if it points at a
// different raid — that's the player's real raid, and erasing it would switch off the
// "already in a raid" guard for them.
function releaseReservation(raid, userId) {
  if (raid.participants.get(userId)?.pendingJoin) raid.participants.delete(userId)
  if (raidByUser.get(userId) === raid.id) raidByUser.delete(userId)
  broadcastLobby()
}

function startCombat(io, raid) {
  raid.status = 'IN_PROGRESS'
  raid.combatStartedAt = Date.now()
  raid.fullPartyGraceDeadlineAt = null
  // Party-size HP/reward scaling — the ONE moment the final party size is actually known (joiners
  // can still arrive/leave all through FORMING; see this file's own "never retroactive" discipline
  // for every other admin-config snapshot). raid.sizeScalePercent, once set here, is read again at
  // resolution (resolveCMoonRaidOutcome) to scale cMoonPointsReward/reward rolls by the exact same
  // percent — see CMoonEnemyMember.raidSizeScalingEnabled's own schema comment for why HP and
  // rewards share one curve. Scaling BOTH enemyStats.maxHp and enemyHpRemaining together (rather
  // than just starting enemyHpRemaining partway down) means every percent-based mechanic
  // downstream — phases/milestones/enrage's own HP breakpoints, map heals capped at maxHp, the
  // client's own HP bar — keeps reading 100% as "this fight's own full health," not as a boss that
  // mysteriously starts pre-damaged.
  raid.sizeScalePercent = raid.raidSizeScalingEnabled
    ? computeRaidSizeScalePercent(raid.participants.size, raid.maxParticipants, raid.raidSizeScalingMinPercent)
    : 100
  // Difficulty tier (raid.difficultyPercent, resolved at cmoonraid:start — see this file's own
  // comment there) STACKS with the party-size percent just above, multiplicatively: a tier's own
  // percent is the ceiling, party-size further discounts it for an under-full party within that
  // tier — see CMoonEnemyMember.raidDifficultyTiersEnabled's own schema comment. 100 for every
  // raid whose boss has tiers disabled (the only state any pre-existing raid can be in), making
  // this identical to sizeScalePercent alone and leaving every raid boss without this feature
  // completely unaffected.
  raid.combinedScalePercent = Math.round(raid.sizeScalePercent * raid.difficultyPercent / 100)
  if (raid.combinedScalePercent < 100) {
    const scaledMaxHp = Math.max(1, Math.round(raid.enemyStats.maxHp * raid.combinedScalePercent / 100))
    raid.enemyStats = { ...raid.enemyStats, maxHp: scaledMaxHp }
    raid.enemyHpRemaining = scaledMaxHp
  }
  openRound(io, raid)
  broadcastLobby() // no longer joinable — the lobby moves it to "battle underway"
  // Discord ping for every participant still here — combat (and its round timer / AFK-kick
  // tracking) just started, and someone who joined a slow-filling lobby a while ago may have
  // wandered off by now. Fire-and-forget, same stance every other notify* call in this file takes.
  notifyRaidStartingByUserIds(db, {
    raidId: raid.id, enemyName: raid.enemyName, userIds: [...raid.participants.keys()],
  }).catch(err => console.error('[cmoonRaidSocket] notifyRaidStartingByUserIds failed:', err?.message || err))
}

// ── Wind-up/telegraph moves (see CMoonEnemyWindUpMove's own schema comment) ───────────────────
// When a raid boss has any configured, each round independently rolls whether one fires INSTEAD
// of an ordinary rolled action (rollWindUpMove in cmoonEnemyRaid.js) — if one does, this round's
// enemy action is FORCED to the telegraphed lane (not rolled) so the party can see it coming and
// react, and raid.currentWindUp carries the full move (message/direction/bonus) for closeRound to
// check and apply once the round resolves. Cleared every round regardless, so a round that didn't
// roll one never carries a stale telegraph into the next.
function openRound(io, raid) {
  // Never roll a wind-up while the boss is paralyzed (raid.enemyParalyzedTurns > 0, see
  // closeRound's effectiveEnemyAction override) — a paralyzed boss deals no damage THIS round
  // regardless of what the party does, so a telegraphed lane would be both misleading (warning of
  // an attack that was never coming) and free (the party could "perfectly block" it with zero
  // actual risk, earning the configured bonus for nothing).
  const windUp = raid.enemyParalyzedTurns > 0 ? null : rollWindUpMove(raid.windUpMoves)
  if (windUp) {
    raid.currentEnemyAction = windUp.direction === 'HIGH' ? 'ATTACK_HIGH' : 'ATTACK_LOW'
    raid.currentWindUp = {
      message: windUp.telegraphMessage, direction: windUp.direction,
      bonusType: windUp.bonusType, bonusAmount: windUp.bonusAmount,
    }
  } else {
    raid.currentEnemyAction = rollEnemyAction(raid.enemyStats.attackChancePercent)
    raid.currentWindUp = null
  }
  // Ultimate telegraph/fire (see cmoonEnemyRaid.js's own header comment on mechanic #4) —
  // evaluated against the round that's ABOUT TO OPEN, not the one that just closed, so the
  // warning banner is visible to the party while they're still choosing actions for it, and the
  // AoE itself (applied in closeRound) lands on the exact round this flagged as the fire round.
  raid.ultimateTelegraphActive = !!raid.raidUltimateEnabled && isUltimateTelegraphRound(raid.roundNumber, raid.raidUltimateEveryRounds, raid.raidUltimateTelegraphRounds)
  raid.ultimateFiresThisRound = !!raid.raidUltimateEnabled && isUltimateFireRound(raid.roundNumber, raid.raidUltimateEveryRounds)
  raid.roundDeadlineAt = Date.now() + (raid.roundTimeoutMs ?? ROUND_TIMEOUT_SECONDS * 1000)
  for (const p of raid.participants.values()) {
    if (!p.knockedOutAt) p.pendingAction = null
  }
  fireSync(raid.id, raid)
  broadcast(io, raid, EV('roundOpened'))
}

// ── Lobby controls (see cmoonraid:toggleKeepOpen/forceStart/voteSpeedUp below) ─────────────────
// Minimum votes needed to speed-start a FORMING raid's join window down to 5 seconds — a 2/3
// majority of non-leader participants, but ONLY once at least 3 total raiders (the leader plus 2
// or more others) are present. Below that, returns null (voting is not meaningful yet): without
// this floor, a single joiner's own vote would immediately satisfy "2/3 of 1 voter" and let them
// speed-run a 2-person lobby to combat the instant they arrive, with no other real participant
// ever getting a say — exactly the "one player joins and immediately votes to start" case this
// threshold exists to prevent. Also null once the party is already full (it starts on its own via
// the join handler then, with nothing left to "speed up").
//
// The leader is deliberately EXCLUDED from both the numerator and the denominator — they already
// have strictly more direct control (cmoonraid:forceStart starts instantly, no 5s wait), and the
// client never shows them a vote button at all (see pages/cmoon-raid/[id].vue's own
// `v-if="!isInitiator && ..."` on that button).
function requiredSpeedVotes(raid) {
  const size = raid.participants.size
  const maxParticipants = raid.maxParticipants || MAX_PARTY_SIZE
  if (size < 3 || size >= maxParticipants) return null
  const voterCount = size - 1 // every participant except the one-and-only leader
  return Math.ceil(voterCount * 2 / 3)
}

// Re-evaluated after every vote AND after every join/leave (requiredSpeedVotes' own denominator —
// current participant count — changes then too).
function maybeApplySpeedVote(raid) {
  if (raid.status !== 'FORMING') return
  const required = requiredSpeedVotes(raid)
  if (required === null || raid.speedVotes.size < required) return
  raid.joinDeadlineAt = Math.min(raid.joinDeadlineAt, Date.now() + 5000)
  raid.leaderKeepOpen = false
}

function aliveParticipants(raid) {
  return Array.from(raid.participants.values()).filter(p => !p.knockedOutAt)
}

function allActed(raid) {
  const alive = aliveParticipants(raid)
  return alive.length > 0 && alive.every(p => p.pendingAction)
}

// Raid-side mirrors of pickEnemySpecialAttack/enemySpecialAttackRequiredHitStreak in
// cmoonEnemyBattle.js — same "member-level overrides always win, fresh weighted roll per fire"
// design, just reading from the in-memory raid object's own snapshot (raid.enemySpecialAttack /
// raid.enemySpecialAttackCandidates, both set once at cmoonraid:start from the boss's faction and
// CMoonEnemyMemberSpecialAttack rows respectively) rather than a live Prisma relation — a raid
// already snapshots everything else about its boss onto the in-memory object instead of
// re-querying mid-fight, and this follows the same shape for consistency with cmoonEnemyBattle.js's
// own pair rather than duplicating their logic inline here.
function raidEnemySpecialAttackThreshold(raid) {
  const base = raid.enemySpecialAttackCandidates?.length
    ? Math.min(...raid.enemySpecialAttackCandidates.map(c => Number(c.requiredHitStreak) || HIT_STREAK_THRESHOLD))
    : raid.enemySpecialAttack?.requiredHitStreak ?? HIT_STREAK_THRESHOLD
  // The map's own specialThresholdReduction applies symmetrically to the boss too (see this
  // file's own comment on effectiveHitStreakThreshold) — captain boost never does (false, false
  // here), since that's a party-only perk, but the environment making specials easier affects
  // everyone fighting in it, boss included.
  return effectiveHitStreakThreshold(base, false, false, raid.mapSpecialThresholdReduction)
}
function pickRaidEnemySpecialAttack(raid) {
  if (raid.enemySpecialAttackCandidates?.length) return pickWeightedSpecialAttack(raid.enemySpecialAttackCandidates)
  return raid.enemySpecialAttack || null
}

// How many consecutive ROUNDS of being auto-filled (see closeRound's own afkThisRound tracking)
// gets a participant kicked outright — never SPECIAL_ACTION, never a choice they made, just the
// deadline straggler fallback, round after round after round.
const AFK_KICK_ROUNDS = 4

// Removes anyone who's been AFK for AFK_KICK_ROUNDS straight rounds — no rewards (they're deleted
// from raid.participants before resolveCMoonRaidOutcome ever reads participantIds), a targeted
// notice to the kicked player, and a room-wide notice for whoever's left. Mirrors
// cmoonraid:leave's own initiator-handoff logic (promote the earliest remaining joiner) for the
// case where the kicked player was the current leader — but unlike a voluntary leave, this can
// fire mid-IN_PROGRESS-combat, which cmoonraid:leave itself is never allowed to touch.
async function applyAfkKicks(io, raid) {
  const kicked = aliveParticipants(raid).filter(p => (p.consecutiveAfkRounds || 0) >= (raid.afkKickRounds ?? AFK_KICK_ROUNDS))
  if (!kicked.length) return

  for (const p of kicked) {
    raid.participants.delete(p.userId)
    if (raidByUser.get(p.userId) === raid.id) raidByUser.delete(p.userId)

    if (p.isInitiator && raid.participants.size) {
      const successor = Array.from(raid.participants.values()).sort((a, b) => a.joinedAt - b.joinedAt)[0]
      successor.isInitiator = true
      raid.initiatorUsername = successor.username
    }
  }

  // An AFK-kicked participant is excluded from raid.participants from this point on, so
  // resolveCMoonRaidOutcome's own activeUserId: null cleanup — which only ever iterates
  // participantIds built AFTER this function returns — never reaches them. Every OTHER way a
  // participant leaves (a voluntary cmoonraid:leave, cmoonraid:cancelRaid, or a normal
  // win/loss/abandon resolution) clears this DB sentinel ("at most one active raid per user" —
  // see the column's own schema comment); this was the one path that didn't, leaving a kicked
  // player's row permanently holding it. The P2002 their next join/start attempt then hits is
  // the exact "You are already in a raid" report this was fixed for — it has nothing to do with
  // raidByUser (already cleared above, correctly) and nothing a server restart or waiting it out
  // could ever fix on its own.
  const kickedIds = kicked.map(p => p.userId)
  try {
    await db.cMoonEnemyRaidParticipant.updateMany({
      where: { raidId: raid.id, userId: { in: kickedIds } }, data: { activeUserId: null },
    })
  } catch (err) {
    console.error('[cmoonRaidSocket] applyAfkKicks activeUserId release failed:', err)
  }
  // Separate try/catch from the activeUserId release above — a failure here is a DIFFERENT problem
  // (the new raid-rejoin cooldown silently not applying to a kicked player) and must not be logged
  // as, or mask, an activeUserId release failure. Same raid-rejoin cooldown stamp
  // resolveCMoonRaidOutcome gives every participant on a normal resolution (see
  // User.lastCMoonRaidEndedAt's own schema comment) — this fires mid-IN_PROGRESS combat (see this
  // function's own header comment), always genuine participation, never a still-FORMING lobby
  // someone merely sat idle in.
  try {
    // Both stamped from the SAME `new Date()` so the two cooldowns (general rejoin vs. the
    // AFK-specific penalty below) always measure from the identical instant — see
    // GlobalGameConfig.cMoonRaidAfkKickPenaltyEnabled/Seconds' own schema comment for why this is
    // a separate column rather than just reading lastCMoonRaidEndedAt again.
    const afkKickedAt = new Date()
    await db.user.updateMany({ where: { id: { in: kickedIds } }, data: { lastCMoonRaidEndedAt: afkKickedAt, lastCMoonRaidAfkKickAt: afkKickedAt } })
  } catch (err) {
    console.error('[cmoonRaidSocket] applyAfkKicks raid-rejoin cooldown stamp failed:', err)
  }

  const kickedPayload = kicked.map(p => ({ userId: p.userId, username: p.username }))
  // Targeted: reaches every open tab the kicked player has (see realtimeNotify.js's own `user:
  // {id}` room convention) with enough to show "you were kicked" and send them off this page —
  // same shape cmoonraid:leftRaid already uses for a voluntary leave, just fired from here instead
  // of from their own socket handler.
  for (const p of kicked) {
    io.local.to(`user:${p.userId}`).emit(EV('kicked'), { raidId: raid.id, reason: 'AFK' })
    // There's no "their" socket to call .leave() on directly from inside closeRound (unlike
    // cmoonraid:leave, this doesn't run inside that player's own socket handler) — but
    // socketsLeave reaches it anyway via the `user:{id}` room every one of their tabs already
    // joined on connect. Without this, their socket stays in the raid room and keeps receiving
    // every broadcast below (participantKicked, then every future roundResolved) for a raid their
    // own client just told them they left, silently flipping the "you were kicked" screen back to
    // showing the raid continuing the instant the next one arrives.
    io.in(`user:${p.userId}`).socketsLeave(raidRoom(raid.id))
  }
  // Room-wide: refreshes the roster for whoever's left AND carries `kicked` for the client to show
  // an overlay naming who just got removed — same broadcast() shape every other raid event uses.
  // The kicked player's own socket already left the room above, so (like cmoonraid:leave) they
  // never receive this one.
  broadcast(io, raid, EV('participantKicked'), { kicked: kickedPayload })

  // Named here so the kicked player can actually connect "I got kicked" to "my rejoin timer
  // jumped" instead of just seeing the longer wait with no explanation (see
  // GlobalGameConfig.cMoonRaidAfkKickPenaltyEnabled/Seconds' own schema comment for the penalty
  // itself) — a fresh config read rather than threading raidConfig through from loadEligibility,
  // since this runs on an entirely separate call path (closeRound's sweep, not a join/start
  // request) with no config already in scope.
  const afkPenaltyConfig = await getGlobalConfig().catch(() => null)
  const afkPenaltySeconds = afkPenaltyConfig?.cMoonRaidAfkKickPenaltySeconds ?? 0
  const afkPenaltyText = (afkPenaltyConfig?.cMoonRaidAfkKickPenaltyEnabled && afkPenaltySeconds > 0)
    ? formatCooldownRemaining(new Date(Date.now() + afkPenaltySeconds * 1000))
    : null
  for (const p of kicked) {
    notifyCMoonRaidKickedAfk(db, { userId: p.userId, enemyName: raid.enemyName, penaltyText: afkPenaltyText }).catch(() => {})
  }
  pushUserNotifications(io, kicked.map(p => p.userId))

  fireSync(raid.id, raid)
}

// The call-to-arms thread (once created) is where every later raid post goes — keeps the
// per-round feed and recap out of the team's main channel. Falls back to the plain channel if
// the thread was never created (announcement failed, or the thread POST itself failed).
function raidDiscordPostTarget(raid) {
  return raid.discordThreadId || raid.discordChannelId
}

// Every raid against the SAME boss shares one persistent Discord thread (CMoonEnemyMember.
// discordThreadId) instead of each raid opening its own — that one-thread-per-raid-instance
// design was exactly what was flooding cMoon team channels with a fresh thread every time
// anyone raided a popular boss. The first-ever raid against a given boss still posts the usual
// call-to-arms message (so there's something to anchor a new thread to) and persists the
// resulting thread id onto the boss itself; every later raid against that same boss just posts a
// fresh "a new raid is starting" line straight into the existing thread — Discord auto-unarchives
// a thread on a new message, so it doesn't matter how long it's been since the last one. If that
// post FAILS (sendCMoonTeamUpdate returns falsy — most likely someone deleted the thread on
// Discord's own side), falls through to minting this boss a brand new thread exactly like it
// never had one, rather than leaving it permanently silent forever after. Returns the thread id
// to snapshot onto the raid (or null if nothing could be posted/created).
async function postRaidStartToBossThread(enemyMember, channelId, { cMoonName }) {
  const hadExistingThread = !!enemyMember.discordThreadId
  if (hadExistingThread) {
    const posted = await sendCMoonTeamUpdate(enemyMember.discordThreadId, `🚨 ${cMoonName} is starting a new raid against **${enemyMember.name}**!`)
    if (posted) return enemyMember.discordThreadId
  }
  const messageId = await announceCMoonRaidBoss(channelId, {
    cMoonName, enemyName: enemyMember.name, announcementTemplate: enemyMember.raidAnnouncementText,
  })
  if (!messageId) return null
  const threadId = await startThreadFromMessage(channelId, messageId, `⚔️ ${enemyMember.name} raid`)
  if (threadId) {
    await db.cMoonEnemyMember.updateMany({
      // A first-ever thread is conditioned on still being null: if two players raided this same,
      // previously-never-raided boss at almost the same moment, both branches above race to
      // create a thread — this makes sure only the FIRST one to finish becomes the boss's
      // permanent thread, rather than every later raid flip-flopping onto whichever write happened
      // to land last. The loser's own thread still works fine for its own raid; it just won't be
      // reused afterward. A RECOVERY from a dead thread (hadExistingThread) is unconditional
      // instead — there's an old, known-dead id to replace, not a null to race against.
      where: hadExistingThread ? { id: enemyMember.id } : { id: enemyMember.id, discordThreadId: null },
      data: { discordThreadId: threadId },
    }).catch(() => {})
  }
  return threadId
}

// `enemyHit`/`playerHit` here are named from resolveBattleRound's perspective (see that
// function's own comment): enemyHit = this participant's attack landed ON the enemy,
// playerHit = the enemy's attack landed ON this participant. Checked in priority order so a
// knockout always wins the headline even if it also carries a hit/crit flag.
function describeRaidParticipantResult(raid, result) {
  const name = raid.participants.get(result.userId)?.username || 'A player'
  if (result.knockedOut) return `💥 ${name} was knocked out!`
  if (result.enemyHit) return `⚔️ ${name} landed a hit${result.enemyCrit ? ' (CRIT!)' : ''}`
  if (result.enemyBlocked) return `🚫 ${name}'s attack was blocked`
  if (result.playerHit) return `🩸 ${name} got hit${result.playerCrit ? ' (CRIT!)' : ''}`
  if (result.playerBlocked) return `🛡️ ${name} blocked and healed`
  return `${name} held steady`
}

// A special firing, player-cast or the boss's own auto-fire — see this file's own `specialEvents`
// (built in closeRound) for the shape. Named generically ("unleashed", not "attacked/healed/...")
// since one line has to read naturally for all five original effect types. REFLECT_DAMAGE/
// SIPHON_HEALTH alone can legitimately do nothing (the opponent's action that round was a block —
// see applyReflectDamage/applySiphonHealth's own comments) and get `s.fizzled` set by those
// functions; without this branch that was indistinguishable from a normal successful cast.
function describeRaidSpecialEvent(raid, s) {
  const who = s.side === 'PLAYER' ? (raid.participants.get(s.userId)?.username || 'A player') : raid.enemyName
  // Accuracy miss (see CMoonSpecialAttack.accuracyPercent) — checked first since a missed cast
  // never reaches the fizzle checks below at all (applyRaidSpecialAttack returns before any of
  // them run).
  if (s.missed) return `💨 ${who} tried to unleash **${s.name}**, but it missed!`
  if (s.fizzled) return `✨ ${who} tried to unleash **${s.name}**, but it was blocked and had no effect!`
  return `✨ ${who} unleashed **${s.name}**!`
}

// One short Discord message per round for team spectators — see this session's "separate
// message per round" decision (no message-editing support exists to update one in place).
function formatRaidRoundMessage(raid, { enemyDamageDealt, perParticipant, specialEvents }) {
  const header = `⚔️ **Round ${raid.roundNumber}** — ${raidPartyLabel(raid)} vs ${raid.enemyName}`
  const hpLine = `${raid.enemyName} HP: ${raid.enemyHpRemaining}/${raid.enemyStats.maxHp} (-${enemyDamageDealt})`
  const specialLines = (specialEvents || []).map(s => describeRaidSpecialEvent(raid, s))
  const lines = perParticipant.map(r => describeRaidParticipantResult(raid, r))
  return [header, hpLine, ...specialLines, ...lines].join('\n')
}

const RAID_RECAP_HEADLINES = {
  WIN: raid => `🏆 **Victory!** ${raidPartyLabel(raid)} defeated ${raid.enemyName} in ${raid.roundNumber} round${raid.roundNumber === 1 ? '' : 's'}!`,
  LOSS: raid => `💀 **Defeat.** ${raid.enemyName} was too much for ${raidPartyLabel(raid)} (${raid.enemyHpRemaining}/${raid.enemyStats.maxHp} HP left).`,
  ABANDONED: raid => `⌛ The raid against ${raid.enemyName} ran out of rounds and was abandoned.`,
}

// Posted once, right as the raid resolves — the "post-raid recap card" from the brainstorm,
// kept as plain text rather than an embed since every other Discord post in this feature is too.
function formatRaidRecapMessage(raid, { pointsAwarded }) {
  const headline = (RAID_RECAP_HEADLINES[raid.outcome] || (r => `The raid against ${r.enemyName} has ended.`))(raid)
  const lines = [headline]
  if (pointsAwarded > 0) {
    lines.push(raidCMoonIds(raid).length > 1
      ? `+${pointsAwarded} cMoon points earned, shared across every team`
      : `+${pointsAwarded} cMoon points earned`)
  }
  // Each fighter's team tag only when teams are mixed — a one-cMoon raid reads exactly as before.
  const mixed = raidCMoonIds(raid).length > 1
  lines.push(Array.from(raid.participants.values())
    .map(p => `${p.username}${mixed && p.cMoonName ? ` [${p.cMoonName}]` : ''}: ${p.knockedOutAt ? 'knocked out' : `survived (${p.hpRemaining}/${p.maxHp} HP)`}`)
    .join(' • '))
  return lines.join('\n')
}

// applyRaidSpecialAttack now lives in cmoonEnemyRaid.js (pure, unit-tested) — see its comment
// there for the cross-cMoon targeting rules.

async function closeRound(io, raid) {
  if (raid.status !== 'IN_PROGRESS' || raid.resolving) return
  raid.resolving = true
  try {
    // Snapshot BEFORE anything this round touches raid.enemyHpRemaining — phase breakpoints (#1)
    // and milestones (#7) are evaluated against the boss's TOTAL drop across the whole round
    // (specials, lane exchange, map ticks, the ultimate's own hit if any), not any one mechanism
    // in isolation, so this is read once here and compared against the final value at step 4.6.
    const enemyHpBeforeRound = raid.enemyHpRemaining
    const alive = aliveParticipants(raid)
    // A straggler who never acted before the deadline is auto-filled with a uniform-random
    // action (see this file's own header comment) so they can never freeze the round forever.
    // Never SPECIAL_ACTION — only an explicit cmoonraid:action submission can choose that.
    // Tracked here (afkThisRound) rather than inferred later — p.pendingAction is overwritten
    // with the real action immediately below, and cleared to null further down in this same
    // function, so "were they auto-filled THIS round" has no other record once that happens.
    const afkThisRound = new Set()
    for (const p of alive) {
      if (!p.pendingAction) {
        p.pendingAction = rollEnemyAction()
        afkThisRound.add(p.userId)
      }
    }
    // Consecutive-round AFK streak (see applyAfkKicks below) — bumped for whoever was just
    // auto-filled above, reset for everyone else alive this round. A participant who submits a
    // real action every round never accumulates one; a knocked-out participant stops being
    // tracked at all (they're excluded from `alive`), same as the solo battle never penalizing a
    // player for not acting once they're already out.
    for (const p of alive) {
      p.consecutiveAfkRounds = afkThisRound.has(p.userId) ? (p.consecutiveAfkRounds || 0) + 1 : 0
    }

    const specialEvents = []
    // REFLECT_DAMAGE/SIPHON_HEALTH bookkeeping for THIS round only — a player cast of either
    // always queues here in step 1 (neither can resolve until the lane exchange below produces
    // this round's real outcome), and `reflectUsed`/`siphonUsed` keep a second same-round caster
    // on the player side from stacking the effect (see cmoonEnemyRaid.js's header comment). Never
    // stored on `raid`/serialized to Redis — these are instant, one-shot effects with nothing to
    // persist past the single closeRound call that creates and consumes this object.
    const roundGuards = { reflectUsed: false, siphonUsed: false, pendingReflect: null, pendingSiphon: null }

    // ── 1. Any PLAYER specials chosen this round fire FIRST, in participant join order — same
    // ordering the solo battle uses (apply the special, THEN resolve the round's lane exchange),
    // so e.g. a freshly-cast PARALYZE_OPPONENT also stops the boss's action THIS round, not just
    // future ones. Each caster fires THEIR OWN cMoon's special (p.specialAttack) — in a
    // cross-cMoon party, teammates from different cMoons bring different kits. Re-checks
    // specialCharged/specialAttack defensively (already validated at submission time in the
    // cmoonraid:action handler below). A special that knocks the boss out early doesn't stop
    // later casters' specials or the lane exchange this round — same as before cross-cMoon. ────
    // Tracked here, applied in step 2 below — the streak itself isn't touched in this loop
    // (see that step's own comment for why: it's the one place that owns hitStreak/specialCharged
    // for the round, and it needs to know who fired to bank correctly rather than just zeroing).
    const firedSpecialUserIds = new Set()
    for (const p of alive) {
      if (p.pendingAction !== SPECIAL_ACTION) continue
      if (!p.specialCharged || !p.specialAttack) continue
      firedSpecialUserIds.add(p.userId)
      applyRaidSpecialAttack(raid, alive, p.specialAttack, { side: 'PLAYER', userId: p.userId }, specialEvents, { roundGuards })
    }
    // Whether SHIELD_PARTY is active THIS round — read back out of the events step 1 just pushed
    // rather than a persisted raid field (see SHIELD_PARTY's own comment in cmoonEnemyRaid.js):
    // there's no restart-survival concern since nothing awaits between here and the end of this
    // same closeRound call, so a plain local is enough. Excludes a cast that missed its own
    // accuracy roll (event.missed) — a shield that failed to go off protects nobody.
    const partyShielded = specialEvents.some(s => s.effectType === 'SHIELD_PARTY' && s.side === 'PLAYER' && !s.missed)
    // Same "read back out of this round's own specialEvents" mechanism as partyShielded just
    // above, and the same non-stacking "first processed wins" rule REFLECT_DAMAGE/SIPHON_HEALTH
    // already follow (see TAUNT's own schema comment) — `.find` naturally honors that since
    // specialEvents is pushed in step 1's own participant join-order loop. A cast that missed its
    // own accuracy roll protects nobody, same exclusion partyShielded's own filter uses.
    const tauntedUserId = specialEvents.find(s => s.effectType === 'TAUNT' && s.side === 'PLAYER' && !s.missed)?.userId || null

    // ── 2. This round's lane exchange — every alive participant's OWN action (SPECIAL_ACTION
    // counts as neither attacking nor blocking, same as solo — see isAttack/isBlock in
    // cmoonEnemyBattle.js) against the ONE shared boss action, both substituted with
    // PARALYZED_ACTION if whichever side is currently stunned (set just above, or carried over
    // from an earlier round) — mirrors the solo battle's own paralysis override exactly, just
    // applied to "the boss" and "the whole party" instead of two individual sides. ─────────────
    const bossParalyzedThisRound = raid.enemyParalyzedTurns > 0
    const partyParalyzedThisRound = raid.partyParalyzedTurns > 0
    const effectiveEnemyAction = bossParalyzedThisRound ? PARALYZED_ACTION : raid.currentEnemyAction

    const { enemyAction, perParticipant, enemyDamageDealt } = resolveRaidRound({
      enemyAction: effectiveEnemyAction,
      enemyMember: raid.enemyStats,
      // playerToEnemyElementalPercent/enemyToPlayerElementalPercent (see resolveRaidRound's own
      // comment) are resolved HERE, per participant, rather than once for the whole round — the
      // boss has exactly one element (raid.enemyStats), but different party members can have
      // chosen entirely different ones, so the same boss attack can land harder on one
      // participant than another in the very same round.
      participants: alive.map(p => ({
        userId: p.userId,
        action: partyParalyzedThisRound ? PARALYZED_ACTION : p.pendingAction,
        hpRemaining: p.hpRemaining, maxHp: p.maxHp,
        playerToEnemyElementalPercent: resolveElementalMultiplierPercent({
          attackerElementId: p.elementId, attackerMatchups: p.elementMatchups,
          defenderElementId: raid.enemyStats.elementId, defenderMatchups: raid.enemyStats.elementMatchups,
        }),
        enemyToPlayerElementalPercent: resolveElementalMultiplierPercent({
          attackerElementId: raid.enemyStats.elementId, attackerMatchups: raid.enemyStats.elementMatchups,
          defenderElementId: p.elementId, defenderMatchups: p.elementMatchups,
        }),
      })),
      // Effective bonus = the permanent component (LOWER_OPPONENT_ATTACK only, stacking) plus
      // whichever attack-raise buff is currently active (RAISE_ALLY_ATTACK, non-stacking, cleared
      // once its own turns-remaining counter below hits 0) — see raid.partyAtkRaiseAmount's own
      // shape comment for why these are tracked separately rather than folded into
      // partyAtkBonus/enemyAtkBonus directly.
      // Three more additive-only contributions layer on here, same "named from each side's own
      // perspective" convention as the two above — never conflated with partyAtkRaiseAmount's own
      // non-stacking pair, since all three of these have entirely independent lifecycles:
      // raidDamageBonus (#6) is a flat admin-set constant for the whole fight; the stagger bonus
      // (#1) and momentum bonus (#2) are each gated on their own turns-remaining counter, set by
      // this same function in a PRIOR round (see step 4.6 below) and decremented just below.
      partyAtkBonus: raid.partyAtkBonus + (raid.partyAtkRaiseTurnsRemaining > 0 ? raid.partyAtkRaiseAmount : 0)
        + (raid.raidDamageBonus || 0)
        + (raid.phaseStaggerTurnsRemaining > 0 ? raid.raidPhaseStaggerDamageBonus : 0)
        + (raid.momentumTurnsRemaining > 0 ? raid.raidMomentumDamageBonus : 0),
      enemyAtkBonus: raid.enemyAtkBonus + (raid.enemyAtkRaiseTurnsRemaining > 0 ? raid.enemyAtkRaiseAmount : 0),
      partyShielded,
      tauntedUserId,
    })

    const roundInfo = { enemyAction, perParticipant, enemyDamageDealt }

    // The captain-boost presence check is the same for every participant this round (recomputed
    // live, see anyCaptainPresent's own comment) — the per-attack BASE threshold passed into
    // effectiveHitStreakThreshold below is what now varies per participant (each one's own
    // p.specialAttack.requiredHitStreak, 1-10, default 3 — see that column's own schema comment),
    // replacing the old single shared `const` this used to be. A participant with no special
    // attack assigned at all gets the plain HIT_STREAK_THRESHOLD fallback — harmless, since they
    // can never charge/fire one anyway (see this loop's own `firedSpecialUserIds` gate and the
    // cmoonraid:action handler's own `!p.specialAttack` rejection).
    const captainPresent = anyCaptainPresent(raid)
    for (const result of perParticipant) {
      const p = raid.participants.get(result.userId)
      // Embedded directly on the round row itself, read from the authoritative raid.participants
      // Map at this exact instant — the client used to re-derive this by looking `result.userId`
      // back up against its OWN separately-updating participants list (raid.value.participants on
      // the raid page), which could show "Someone" for a real, correctly-tracked participant if
      // that lookup ever ran against a stale/out-of-sync copy (e.g. around a reconnect or a rapid
      // round-to-round transition). Sending the name in the same payload as everything else about
      // this round removes that whole class of client-side cross-reference race.
      result.username = p.username
      p.hpRemaining = result.hpRemaining
      p.pendingAction = null
      if (result.knockedOut && !p.knockedOutAt) p.knockedOutAt = Date.now()
      const hitStreakThreshold = effectiveHitStreakThreshold(p.specialAttack?.requiredHitStreak, !!raid.captainBoostEnabled, captainPresent, raid.mapSpecialThresholdReduction)
      // This participant's OWN streak — see CMoonEnemyRaidParticipant's in-memory shape comment
      // above for why this stays per-player even though every other new field here is shared.
      if (firedSpecialUserIds.has(result.userId)) {
        // Banks whatever they stacked past the threshold needed instead of discarding it — a
        // player who deliberately holds off firing while still landing hits (e.g. reaching 5/3
        // before using it) keeps the leftover 2 toward their NEXT charge, rather than starting
        // back at 0. The accumulate branch below caps hitStreak at (2 * hitStreakThreshold - 1),
        // so the leftover here is NEVER itself >= hitStreakThreshold — this fire always ends with
        // specialCharged false, requiring a fresh hitStreakThreshold more landed hits before the
        // next one. Without that cap, an unbroken hit streak (nothing stops hitStreak from
        // climbing indefinitely while a player simply never fires) could bank arbitrarily many
        // charges and then fire every single round with no further hits needed until they ran
        // out — a real bug reported as "infinite special attacks", not the intended "don't lose
        // your streak by firing a little early" convenience.
        p.hitStreak = Math.max(0, p.hitStreak - hitStreakThreshold)
        p.specialCharged = p.hitStreak >= hitStreakThreshold
      } else {
        // Capped at one hit short of a second full threshold — see the fired-branch comment above
        // for why: this is what guarantees firing once can bank at most a partial head start
        // toward the NEXT charge, never a second charge outright.
        const maxBankedStreak = hitStreakThreshold * 2 - 1
        p.hitStreak = result.enemyHit ? Math.min(p.hitStreak + 1, maxBankedStreak) : 0
        if (p.hitStreak >= hitStreakThreshold) p.specialCharged = true
      }
    }
    // Poison ticks (see POISON_OPPONENT's own schema/cmoonEnemyRaid.js comment) — once per round,
    // at this exact point: AFTER the per-participant HP overwrite loop above (so a tick's damage
    // is never silently clobbered by `p.hpRemaining = result.hpRemaining` the way an earlier
    // placement would) and alongside the paralyze/raise counters just below, so a poison applied
    // in step 1 (a player's own cast against the boss) ticks THIS round too — immediately,
    // mirroring PARALYZE_OPPONENT's own "stops the boss THIS round, not just future ones"
    // precedent — while one applied in step 3 (the boss's own auto-fire) only starts ticking NEXT
    // round, since this block runs BEFORE step 3 every time. `partyShielded` blocks ONLY this
    // round's own tick damage to the party (turnsRemaining still elapses on schedule — Shield
    // isn't a free extra round of immunity, just one skipped hit) — the boss's own shared poison
    // is never affected by the PARTY's shield.
    for (const p of alive) {
      // `alive` is a snapshot from the TOP of this round — re-checks knockedOutAt here (the same
      // object reference the overwrite loop above may have just set it on) so a participant this
      // round's own lane exchange just downed doesn't also get ticked for poison on the way out.
      if (p.knockedOutAt) continue
      if (p.poisonTurnsRemaining > 0) {
        if (!partyShielded) {
          p.hpRemaining = Math.max(0, p.hpRemaining - p.poisonAmount)
          if (p.hpRemaining <= 0) p.knockedOutAt = Date.now()
        }
        p.poisonTurnsRemaining -= 1
        if (p.poisonTurnsRemaining <= 0) p.poisonAmount = 0
      }
    }
    if (raid.enemyPoisonTurnsRemaining > 0) {
      raid.enemyHpRemaining = Math.max(0, raid.enemyHpRemaining - raid.enemyPoisonAmount)
      raid.enemyPoisonTurnsRemaining -= 1
      if (raid.enemyPoisonTurnsRemaining <= 0) raid.enemyPoisonAmount = 0
    }
    raid.enemyHpRemaining = Math.max(0, raid.enemyHpRemaining - enemyDamageDealt)
    // 5. Team-combo burst — evaluated off the SAME perParticipant rows the lane exchange just
    // produced, so "landed a hit" means exactly what it means for momentum's own tally below:
    // this round's resolveRaidRound result, nothing from an earlier round. Paid out directly here
    // (added to the shared pool alongside enemyDamageDealt) rather than folded into partyAtkBonus
    // — unlike the stagger/momentum bonuses, this is a one-shot burst for a round that already
    // happened, not a buff that needs to carry into future rounds.
    let teamComboTriggered = false
    if (raid.raidTeamComboEnabled && shouldTeamComboTrigger(perParticipant, raid.raidTeamComboMinHitters)) {
      raid.enemyHpRemaining = Math.max(0, raid.enemyHpRemaining - raid.raidTeamComboBonusDamage)
      teamComboTriggered = true
    }
    // 2. Momentum/overdrive meter — accumulates every round regardless of whether it's currently
    // active (a charge banked while already charged simply refreshes the window below, it's never
    // wasted), using the same "landed a hit on the boss" tally team combo just used.
    let momentumCharged = false
    if (raid.raidMomentumEnabled) {
      raid.momentumHitsAccumulated += countLandedPartyHits(perParticipant)
      if (raid.momentumHitsAccumulated >= raid.raidMomentumHitsToCharge) {
        raid.momentumHitsAccumulated = 0
        raid.momentumTurnsRemaining = raid.raidMomentumDurationRounds
        momentumCharged = true
      }
    }
    if (raid.enemyParalyzedTurns > 0) raid.enemyParalyzedTurns -= 1
    if (raid.partyParalyzedTurns > 0) raid.partyParalyzedTurns -= 1
    // Same "decrements the round it was just consulted in" semantics as the paralyze counters
    // just above — clearing the amount alongside turnsRemaining hitting 0 is cosmetic (every read
    // site already gates on turnsRemaining > 0 first) but keeps a stale nonzero amount from
    // lingering in Redis snapshots/debugging.
    if (raid.partyAtkRaiseTurnsRemaining > 0) {
      raid.partyAtkRaiseTurnsRemaining -= 1
      if (raid.partyAtkRaiseTurnsRemaining <= 0) raid.partyAtkRaiseAmount = 0
    }
    if (raid.enemyAtkRaiseTurnsRemaining > 0) {
      raid.enemyAtkRaiseTurnsRemaining -= 1
      if (raid.enemyAtkRaiseTurnsRemaining <= 0) raid.enemyAtkRaiseAmount = 0
    }
    // Same "decrements the round it was just consulted in" semantics as the two counters above —
    // both were already read (if >0) into THIS round's partyAtkBonus back at step 2, so decrementing
    // here, same as them, never shortchanges the round that just used the bonus.
    if (raid.phaseStaggerTurnsRemaining > 0) raid.phaseStaggerTurnsRemaining -= 1
    if (raid.momentumTurnsRemaining > 0 && !momentumCharged) raid.momentumTurnsRemaining -= 1

    // ── 2.5. Resolve any player-cast Reflect Damage / Siphon Health queued in step 1 — now that
    // this round's real outcome (`roundInfo`, built above right after step 2) is known. Must run
    // AFTER the per-participant overwrite loop just above: that loop unconditionally sets
    // `p.hpRemaining = result.hpRemaining` from resolveRaidRound's PRE-heal snapshot, so applying
    // a siphon's heal before that loop runs would get silently wiped out the instant it does.
    // Calls applyReflectDamage/applySiphonHealth DIRECTLY, never applyRaidSpecialAttack again —
    // the specialEvents entry for this cast was already pushed back in step 1, the instant it was
    // cast; re-entering that function here would announce the same cast twice. ─────────────────
    if (roundGuards.pendingReflect) {
      const { attack, caster, event } = roundGuards.pendingReflect
      applyReflectDamage(raid, alive, attack, caster, roundInfo, event)
    }
    if (roundGuards.pendingSiphon) {
      const { attack, caster, event } = roundGuards.pendingSiphon
      applySiphonHealth(raid, alive, attack, caster, roundInfo, event)
    }

    // ── 3. The boss's own SHARED streak — advances the instant its one rolled action lands on at
    // least one alive participant this round (see this file's own header comment on why this is
    // one counter, not per-participant) — and its faction's special, if any, auto-fires the
    // moment that streak caps out, same "no choice to make, it just fires" shape the solo battle
    // already uses for the enemy side. ─────────────────────────────────────────────────────────
    const bossLandedAHit = perParticipant.some(r => r.playerHit)
    raid.enemyHitStreak = bossLandedAHit ? raid.enemyHitStreak + 1 : 0
    const enemyRequiredHitStreak = raidEnemySpecialAttackThreshold(raid)
    const hasAnyEnemySpecial = !!(raid.enemySpecialAttack || raid.enemySpecialAttackCandidates?.length)
    if (raid.enemyHitStreak >= enemyRequiredHitStreak && hasAnyEnemySpecial) {
      raid.enemyHitStreak = 0
      // A fresh weighted pick among the boss's own member-level overrides when it has any (see
      // pickRaidEnemySpecialAttack above), falling back to its faction's single shared attack
      // otherwise — can fire a DIFFERENT attack than last time even within the same raid.
      const effectiveEnemySpecialAttack = pickRaidEnemySpecialAttack(raid)
      // Re-reads `alive` from the Map rather than the stale array captured above — a participant
      // this round's own DAMAGE_OPPONENT/lane exchange just knocked out must not also be hit by
      // the boss's bonus effect this same round (they're already down).
      applyRaidSpecialAttack(raid, aliveParticipants(raid), effectiveEnemySpecialAttack, { side: 'ENEMY' }, specialEvents, { roundInfo, partyShielded })
    }

    // ── 4. Wind-up telegraph payoff — if this round telegraphed a lane (see openRound), check
    // whether EVERY participant who was alive when it opened blocked exactly that lane. `action`
    // on each perParticipant row is already whatever they actually resolved with this round
    // (PARALYZED_ACTION if the party was stunned, so a paralyzed party can never accidentally
    // "earn" this), so no separate re-check against pendingAction is needed. Cleared either way —
    // a telegraph only ever pays off for the one round it was shown on. ───────────────────────
    let windUpBonus = null
    if (raid.currentWindUp) {
      const requiredBlock = raid.currentWindUp.direction === 'HIGH' ? 'BLOCK_HIGH' : 'BLOCK_LOW'
      const everyoneBlocked = perParticipant.length > 0 && perParticipant.every(r => r.action === requiredBlock)
      if (everyoneBlocked) {
        const { bonusType, bonusAmount } = raid.currentWindUp
        if (bonusType === 'HEAL_PARTY') {
          for (const p of aliveParticipants(raid)) p.hpRemaining = Math.min(p.maxHp, p.hpRemaining + bonusAmount)
        } else if (bonusType === 'DAMAGE_ENEMY') {
          raid.enemyHpRemaining = Math.max(0, raid.enemyHpRemaining - bonusAmount)
        }
        windUpBonus = { bonusType, bonusAmount }
      }
      raid.currentWindUp = null
    }

    // ── 4.5. Map environmental hazard/heal tick (see CMoonEnemyMap's own schema comment) — a
    // periodic, admin-configured hit independent of any cast POISON_OPPONENT/HEAL_SELF status,
    // checked against THIS round's own number so an interval of e.g. 3 fires on rounds 3, 6, 9...
    // regardless of the raid's special-attack/wind-up state. Runs after every other HP mutation
    // this round so it's never silently clobbered by an earlier overwrite, same ordering
    // discipline the wind-up payoff just above already follows. ─────────────────────────────────
    const mapTicks = []
    if (raid.mapPoisonIntervalRounds > 0 && raid.mapPoisonAmount > 0 && raid.roundNumber % raid.mapPoisonIntervalRounds === 0) {
      if (raid.mapPoisonAffectsPlayers) {
        for (const p of aliveParticipants(raid)) {
          p.hpRemaining = Math.max(0, p.hpRemaining - raid.mapPoisonAmount)
          if (p.hpRemaining <= 0) p.knockedOutAt = Date.now()
        }
      }
      if (raid.mapPoisonAffectsEnemies) raid.enemyHpRemaining = Math.max(0, raid.enemyHpRemaining - raid.mapPoisonAmount)
      // Only announce a tick that actually did something — an admin can leave both affects
      // toggles off (e.g. while staging a map), and this must never report a phantom "POISON"
      // event into the round log/broadcast when no HP anywhere actually changed.
      if (raid.mapPoisonAffectsPlayers || raid.mapPoisonAffectsEnemies) mapTicks.push({ type: 'POISON', amount: raid.mapPoisonAmount })
    }
    if (raid.mapHealIntervalRounds > 0 && raid.mapHealAmount > 0 && raid.roundNumber % raid.mapHealIntervalRounds === 0) {
      if (raid.mapHealAffectsPlayers) {
        for (const p of aliveParticipants(raid)) p.hpRemaining = Math.min(p.maxHp, p.hpRemaining + raid.mapHealAmount)
      }
      if (raid.mapHealAffectsEnemies) raid.enemyHpRemaining = Math.min(raid.enemyStats.maxHp, raid.enemyHpRemaining + raid.mapHealAmount)
      if (raid.mapHealAffectsPlayers || raid.mapHealAffectsEnemies) mapTicks.push({ type: 'HEAL', amount: raid.mapHealAmount })
    }

    // ── 4.6. Raid "epic feel" mechanics (see cmoonEnemyRaid.js's own header comment on all seven)
    // — deliberately the LAST HP-mutating step this round, same ordering discipline as the map
    // tick just above: the ultimate's own hit (#4) must land before phase (#1) and milestone (#7)
    // detection reads the round's FINAL HP, and enrage (#3) is independent of HP entirely so its
    // own position here is only "after everything else is settled, before the log is built." ───
    let ultimateFired = null
    if (raid.ultimateFiresThisRound) {
      for (const p of aliveParticipants(raid)) {
        p.hpRemaining = Math.max(0, p.hpRemaining - raid.raidUltimateBaseDamage)
        if (p.hpRemaining <= 0) p.knockedOutAt = Date.now()
      }
      ultimateFired = { amount: raid.raidUltimateBaseDamage }
    }
    raid.ultimateTelegraphActive = false
    raid.ultimateFiresThisRound = false

    let enrageTriggeredNow = false
    if (raid.raidEnrageEnabled && shouldEnrageTrigger(raid.roundNumber, raid.raidEnrageAfterRounds, raid.enrageTriggered)) {
      applyEnrageEscalation(raid)
      raid.enrageTriggered = true
      enrageTriggeredNow = true
    }

    let phasesCrossedNow = []
    if (raid.raidPhasesEnabled) {
      phasesCrossedNow = detectPhaseBreakpointsCrossed(enemyHpBeforeRound, raid.enemyHpRemaining, raid.enemyStats.maxHp, raid.phasesFired)
      for (const bp of phasesCrossedNow) {
        raid.phasesFired.push(bp)
        applyPhaseEscalation(raid)
      }
      // Set ONCE even if this round crossed more than one breakpoint — the stagger window isn't
      // additive per breakpoint, it's simply "active for raidPhaseStaggerRounds starting now."
      if (phasesCrossedNow.length) raid.phaseStaggerTurnsRemaining = raid.raidPhaseStaggerRounds
    }

    let milestonesCrossedNow = []
    if (raid.raidMilestonesEnabled) {
      milestonesCrossedNow = detectMilestonesCrossed(enemyHpBeforeRound, raid.enemyHpRemaining, raid.enemyStats.maxHp, raid.milestonesFired)
      for (const bp of milestonesCrossedNow) raid.milestonesFired.push(bp)
    }

    // Mid-fight element shift (CMoonEnemyElementShift) — see detectElementShiftsCrossed's own
    // comment. Unlike the 7 toggleable mechanics above, there's no separate enable flag: an empty
    // raid.elementShifts list (no rows configured) is itself the off state, same as every other
    // admin-authored row list (special attacks, wind-up moves). Mutates raid.enemyStats IN PLACE
    // — same convention applyPhaseEscalation already uses — so every other place this raid's own
    // elemental math/display reads raid.enemyStats.elementId/elementName/elementColor/
    // elementMatchups (the participants map above, publicRaidView) picks up the change for free,
    // starting NEXT round (this round's own damage already used whatever the element was before).
    let elementShiftedNow = null
    if (raid.elementShifts?.length) {
      const { firedIds, shift } = detectElementShiftsCrossed(
        raid.elementShifts,
        { roundNumber: raid.roundNumber, hpBefore: enemyHpBeforeRound, hpAfter: raid.enemyHpRemaining, maxHp: raid.enemyStats.maxHp },
        raid.firedElementShiftIds,
      )
      if (firedIds.length) raid.firedElementShiftIds.push(...firedIds)
      if (shift) {
        raid.enemyStats.elementId = shift.toElement.id
        raid.enemyStats.elementName = shift.toElement.name
        raid.enemyStats.elementColor = shift.toElement.color
        raid.enemyStats.elementMatchups = shift.toElement.matchupsFrom || []
        elementShiftedNow = { toElementName: shift.toElement.name, toElementColor: shift.toElement.color }
      }
    }

    raid.roundLog.push({
      round: raid.roundNumber, enemyAction, enemyDamageDealt,
      enemyHpRemaining: raid.enemyHpRemaining,
      participants: perParticipant.map(({ userId, action, playerHit, enemyHit, playerBlocked, enemyBlocked, playerCrit, enemyCrit, enemyMissed, playerDamage, enemyDamage }) =>
        ({ userId, action, playerHit, enemyHit, playerBlocked, enemyBlocked, playerCrit, enemyCrit, enemyMissed, playerDamage, enemyDamage })),
      ...(specialEvents.length ? { specials: specialEvents } : {}),
      ...(windUpBonus ? { windUpBonus } : {}),
      ...(mapTicks.length ? { mapTicks } : {}),
      ...(teamComboTriggered ? { teamCombo: { bonusDamage: raid.raidTeamComboBonusDamage } } : {}),
      ...(momentumCharged ? { momentumCharged: true } : {}),
      ...(ultimateFired ? { ultimateFired } : {}),
      ...(enrageTriggeredNow ? { enrageTriggered: true } : {}),
      ...(phasesCrossedNow.length ? { phasesCrossed: phasesCrossedNow } : {}),
      ...(milestonesCrossedNow.length ? { milestonesCrossed: milestonesCrossedNow } : {}),
      ...(elementShiftedNow ? { elementShifted: elementShiftedNow } : {}),
    })

    // AFK kicks happen AFTER this round's own log/broadcast data is built (above) but BEFORE the
    // everyoneDown/outcome checks below — a kicked participant's last auto-moved action still
    // shows up in THIS round's reveal (they did act, just not by choice), but they're gone from
    // raid.participants by the time win/loss/abandon is decided, so they're excluded from
    // `participantIds` in resolveCMoonRaidOutcome and never get rewards for this win.
    await applyAfkKicks(io, raid)

    const everyoneDown = raid.participants.size > 0 && Array.from(raid.participants.values()).every(p => !!p.knockedOutAt)
    const nextRoundNumber = raid.roundNumber + 1

    broadcast(io, raid, EV('roundResolved'), {
      round: {
        roundNumber: raid.roundNumber, enemyAction, enemyDamageDealt, participants: perParticipant, specials: specialEvents, windUpBonus, mapTicks,
        teamCombo: teamComboTriggered ? { bonusDamage: raid.raidTeamComboBonusDamage } : null,
        momentumCharged, ultimateFired, enrageTriggered: enrageTriggeredNow,
        phasesCrossed: phasesCrossedNow, milestonesCrossed: milestonesCrossedNow,
        elementShifted: elementShiftedNow,
      },
    })
    // Skipped for a PRIVATE raid — see postRaidRecap's own comment; a live round-by-round feed to
    // the cMoon's public Discord channel would defeat "never announced anywhere but its own URL"
    // just as badly as the recap would.
    if (!raid.isPrivate) {
      sendCMoonTeamUpdate(raidDiscordPostTarget(raid), formatRaidRoundMessage(raid, { enemyDamageDealt, perParticipant, specialEvents }))
    }

    // AFK kicks can empty the party outright (every remaining alive participant kicked the same
    // round — including the solo-AFK case of a single participant). `everyoneDown` is already
    // false here (participants.size === 0 short-circuits it above), so without this check an
    // empty party would otherwise fall through to openRound and keep "fighting" with nobody left.
    if (raid.participants.size === 0) {
      await resolveCMoonRaidOutcome(io, raid, raid.enemyHpRemaining <= 0 ? 'WIN' : 'ABANDONED')
    } else if (raid.enemyHpRemaining <= 0) {
      await resolveCMoonRaidOutcome(io, raid, 'WIN')
    } else if (everyoneDown) {
      await resolveCMoonRaidOutcome(io, raid, 'LOSS')
    } else if (nextRoundNumber >= (raid.roundLimit || RAID_MAX_ROUNDS_SAFETY)) {
      await resolveCMoonRaidOutcome(io, raid, 'ABANDONED')
    } else {
      raid.roundNumber = nextRoundNumber
      openRound(io, raid)
    }
  } finally {
    raid.resolving = false
  }
}

// Every raid against this same boss already shares one persistent thread (see
// postRaidStartToBossThread) — every cMoon that fought in a cross-cMoon raid already sees the
// same recap there, so there's no more need to also fan it out to each participating team's own
// channel the way this used to (back when each team had its own raid channel/thread).
async function postRaidRecap(raid, { pointsAwarded }) {
  // A PRIVATE raid's start announcement is already skipped (see cmoonraid:start's own isPrivate
  // gate) — its recap must be too, or the "never announced anywhere but its own URL" guarantee is
  // broken at the finish line: the outcome, every participant's username, and their final HP would
  // still reach the cMoon's public Discord channel even though nobody was ever told the raid began.
  if (raid.isPrivate) return
  const message = formatRaidRecapMessage(raid, { pointsAwarded })
  const target = raidDiscordPostTarget(raid)
  if (target) sendCMoonTeamUpdate(target, message)
}

/* ── Resolution: the one place a raid touches Postgres beyond its own create/resolve rows ───── */

async function resolveCMoonRaidOutcome(io, raid, outcome) {
  raid.status = 'RESOLVED'
  raid.outcome = outcome
  raid.endedAt = Date.now()

  // A joiner whose participant row is still being written (pendingJoin) has nothing to update yet;
  // including them would fail the transaction and roll back EVERY participant's rewards. Their own
  // join handler sees the raid is gone and releases the lock it just wrote.
  for (const [uid, p] of raid.participants) if (p.pendingJoin) raid.participants.delete(uid)
  const participantIds = Array.from(raid.participants.keys())
  // Whether this party actually reached its boss's full configured cap — the one gate
  // CMoonEnemyReward.requiresFullParty rows check (see that column's own schema comment). Not
  // simply "was sizeScalePercent 100", so a boss with size scaling turned OFF entirely still
  // correctly treats any party at/above its own maxParticipants as full.
  const reachedFullParty = participantIds.length >= raid.maxParticipants
  let grantable = null
  if (outcome === 'WIN') {
    const rewardRows = await db.cMoonEnemyReward.findMany({
      where: { enemyMemberId: raid.enemyMemberId },
      include: { ctoon: { select: { quantity: true, name: true } } },
    })
    // Party-size AND difficulty-tier reward scaling/gating — see filterAndScaleRaidRewardRows's
    // own comment. Scales by the SAME combined percent raid.enemyStats.maxHp was scaled by at
    // combat start (raid.combinedScalePercent, 100 when both scalings are off/at max — a no-op
    // either way), and gates requiresMinDifficulty rows against this raid's own difficultyTier.
    const eligibleRows = filterAndScaleRaidRewardRows(rewardRows, {
      reachedFullParty, sizeScalePercent: raid.combinedScalePercent, difficultyTier: raid.difficultyTier,
    })
    const hitRewards = rollEnemyRewards(eligibleRows)
    grantable = buildGrantableReward(hitRewards)
  }
  let pointsAwarded = outcome === 'WIN' ? Math.max(0, Number(raid.enemyStats.cMoonPointsReward) || 0) : 0
  // Same combined party-size/difficulty scaling as the reward rolls above, applied BEFORE the
  // solo-bonus multiplier below so the two compose rather than collide: this reflects "a smaller
  // or easier-tier party faced an easier fight, so it's worth less," while the solo bonus (if
  // any) is a separate, pre-existing, admin-controlled incentive for soloing layered
  // multiplicatively on top of that.
  if (pointsAwarded > 0 && raid.combinedScalePercent < 100) {
    pointsAwarded = Math.round(pointsAwarded * raid.combinedScalePercent / 100)
  }
  // A raid that resolved with exactly ONE participant (started solo and nobody joined in time, or
  // the leader force-started alone — see cmoonraid:forceStart) earns the admin-configured solo
  // bonus — see GlobalGameConfig.cMoonRaidSoloRewardMultiplierPercent's own schema comment. Points
  // only, computed here at resolution so it applies identically regardless of HOW the raid ended
  // up solo; item/cToon drop chances (rollEnemyRewards above) are untouched.
  if (pointsAwarded > 0 && participantIds.length === 1) {
    const config = await getGlobalConfig().catch(() => null)
    const multiplierPercent = Number.isInteger(config?.cMoonRaidSoloRewardMultiplierPercent) && config.cMoonRaidSoloRewardMultiplierPercent > 0
      ? config.cMoonRaidSoloRewardMultiplierPercent
      : 100
    pointsAwarded = Math.round(pointsAwarded * multiplierPercent / 100)
  }
  // Split evenly across the party (splitRaidPoints), each share credited to that participant's
  // OWN cMoon — so in a cross-cMoon raid every team earns its members' shares and the total
  // across all teams is still one win's worth. Rather than crediting each participant the full
  // amount — every
  // OTHER CMoonScoreLog writer in this codebase (solo battles, HIGH_SCORE, DAILY_TASK, TOP10)
  // attributes to one real user, and CMoon.teamScore is simply the SUM of every row for that
  // cMoon (see recomputeCMoonTeamScores) with no per-user dedup — crediting each participant the
  // full reward would silently multiply the team's total by party size for a single boss kill.
  // A null-userId row would dodge that multiplication but breaks something else: personal
  // cMoonPoints (recomputeCMoonPointsForUsers) and the per-user TOP10 leaderboard both join
  // CMoonScoreLog ON userId, so a null-userId row is invisible to a participant's own progress.
  // Splitting keeps the team total equal to one normal win's worth AND correctly credits each
  // participant's own rank/leaderboard/achievement progress. The remainder (if it doesn't divide
  // evenly) goes to the first few participants in join order so the split always sums back to
  // exactly pointsAwarded.
  const pointsShareByUser = splitRaidPoints(participantIds, pointsAwarded)

  // Every team in the party (initiator's first). Only cMoons that still exist get credited: a
  // cMoon an admin deleted mid-raid would otherwise fail its CMoonScoreLog/cMoon.update FK and
  // roll back the WHOLE transaction — every other participant's rewards with it. A participant
  // whose team is gone still gets their prizes and battle record (cMoonId null), just no team
  // credit. One query also gives the pre-increment battleWins for each team's milestone diff.
  const teamIds = raidCMoonIds(raid)
  const existingTeams = await db.cMoon.findMany({ where: { id: { in: teamIds } }, select: { id: true, battleWins: true } })
  const winsBeforeByTeam = new Map(existingTeams.map(c => [c.id, c.battleWins]))
  const creditedTeamIds = teamIds.filter(id => winsBeforeByTeam.has(id))
  const winsAfterByTeam = new Map()

  const ctoonJobsByUser = new Map()
  try {
    await db.$transaction(async tx => {
      const raidRow = await tx.cMoonEnemyRaid.update({
        where: { id: raid.id },
        data: {
          status: 'RESOLVED', outcome, enemyHpRemaining: raid.enemyHpRemaining,
          roundNumber: raid.roundNumber, roundLog: raid.roundLog, endedAt: new Date(raid.endedAt),
          combatStartedAt: raid.combatStartedAt ? new Date(raid.combatStartedAt) : null,
        },
      })

      // One shared roll granted to EVERY participant, knocked-out or not (see this file's own
      // header comment on why) — never re-rolled per player, matching "one shared party roll."
      for (const userId of participantIds) {
        let granted = null
        if (outcome === 'WIN' && grantable) {
          const summary = await grantRewardInTx(tx, userId, grantable, REWARD_METHOD)
          granted = [
            ...(summary.points ? [{ type: 'POINTS', quantity: summary.points }] : []),
            ...(summary.backgrounds ? [{ type: 'BACKGROUND', quantity: summary.backgrounds }] : []),
            ...(summary.avatars ? [{ type: 'AVATAR', quantity: summary.avatars }] : []),
            ...summary.ctoonJobs.map(j => ({ type: 'CTOON', name: j.name, quantity: j.quantity })),
            ...summary.packGrants.map(p => ({ type: 'PACK', name: p.name, quantity: p.quantity })),
          ]
          if (summary.ctoonJobs.length) ctoonJobsByUser.set(userId, summary.ctoonJobs)
        }
        const p = raid.participants.get(userId)
        await tx.cMoonEnemyRaidParticipant.update({
          where: { raidId_userId: { raidId: raid.id, userId } },
          data: {
            hpRemaining: p.hpRemaining,
            knockedOutAt: p.knockedOutAt ? new Date(p.knockedOutAt) : null,
            rewardsGranted: granted,
            activeUserId: null,
          },
        })

        // Whether THIS participant has ever beaten THIS SPECIFIC enemy member before — same
        // "read before this win's own synthetic row exists" off-by-one-free timing as the solo
        // battle's own isFirstWinAgainstThisEnemy (see action.post.js's resolveWin). Mutated
        // directly onto the live in-memory participant object (not a local-only variable) so
        // the next publicRaidView broadcast — the RESOLVED one the client actually reads — can
        // surface both this flag and the reward breakdown just granted above.
        p.rewardsGranted = granted
        p.isFirstWinAgainstThisEnemy = outcome === 'WIN'
          ? (await tx.cMoonEnemyBattle.count({ where: { userId, enemyMemberId: raid.enemyMemberId, outcome: 'WIN' } })) === 0
          : false

        // Synthetic per-participant CMoonEnemyBattle row — see CMoonEnemyBattle.raidId's own
        // schema comment for why: this is what makes minPriorDefeats and the rank-scoped
        // achievement criteria count a raid win/loss with zero changes to either system.
        // pointsAwarded is 0 here too — this row's own points are logged via CMoonScoreLog below,
        // same as every other CMoonEnemyBattle-adjacent write in this file.
        const teamId = participantCMoonId(raid, p)
        const teamExists = winsBeforeByTeam.has(teamId)
        await tx.cMoonEnemyBattle.create({
          data: {
            userId, enemyMemberId: raid.enemyMemberId, cMoonId: teamExists ? teamId : null,
            status: 'RESOLVED', outcome, roundNumber: raid.roundNumber,
            playerHpRemaining: p.hpRemaining, enemyHpRemaining: raid.enemyHpRemaining,
            enemyMaxHp: raid.enemyStats.maxHp,
            roundLog: [], pointsAwarded: 0, rewardsGranted: granted,
            startedAt: new Date(raid.startedAt), endedAt: new Date(raid.endedAt), raidId: raid.id,
          },
        })

        const share = pointsShareByUser.get(userId) || 0
        if (share > 0 && teamExists) {
          await tx.cMoonScoreLog.create({
            data: {
              cMoonId: teamId, userId, category: 'ENEMY_RAID_WIN',
              detail: raid.id, points: share, weekStart: new Date(),
            },
          })
        }
      }

      // Every team that fought gets the win/loss — once per cMoon, never once per participant,
      // so a 3-member team in one raid still counts one victory.
      if (outcome === 'WIN') {
        for (const teamId of creditedTeamIds) {
          const after = await tx.cMoon.update({ where: { id: teamId }, data: { battleWins: { increment: 1 } } })
          winsAfterByTeam.set(teamId, after.battleWins)
        }
        // Drives checkRaidBossAvailability's raidOneTime/raidCooldownMinutes gate for the NEXT
        // encounter — never set on a LOSS/ABANDONED, since the boss wasn't actually defeated.
        await tx.cMoonEnemyMember.update({ where: { id: raid.enemyMemberId }, data: { raidDefeatedAt: new Date() } })
      } else if (outcome === 'LOSS') {
        for (const teamId of creditedTeamIds) {
          await tx.cMoon.update({ where: { id: teamId }, data: { battleLosses: { increment: 1 } } })
        }
      }

      // Stamps the NEW raid-rejoin cooldown (see User.lastCMoonRaidEndedAt's own schema comment)
      // for every participant at once, WIN/LOSS/ABANDONED alike — this is "a raid they actually
      // fought in just concluded," regardless of how it ended. Inside the transaction so a rolled-
      // back resolution never stamps a cooldown for a raid that didn't actually resolve.
      await tx.user.updateMany({ where: { id: { in: participantIds } }, data: { lastCMoonRaidEndedAt: new Date() } })

      return raidRow
    })
  } catch (err) {
    console.error('[cmoonRaidSocket] resolveCMoonRaidOutcome transaction failed:', err?.message || err)
  }

  for (const [userId, jobs] of ctoonJobsByUser.entries()) {
    enqueueCtoonJobs(userId, jobs, REWARD_METHOD).catch(() => {})
  }
  if (pointsAwarded > 0) recomputeCMoonPointsForUsers(participantIds).catch(() => {})
  for (const userId of participantIds) processAchievementsForUser(userId).catch(() => {})
  postRaidRecap(raid, { pointsAwarded }).catch(() => {})
  for (const [teamId, after] of winsAfterByTeam.entries()) {
    announceTeamEnemiesMilestone(teamId, winsBeforeByTeam.get(teamId), after).catch(() => {})
  }
  if (winsAfterByTeam.size) checkAndAnnounceSeasonGoalReached().catch(() => {})

  broadcast(io, raid, EV('ended'))
  destroyRaid(raid.id)
}

// A FORMING raid abandoned alone past SOLO_FORMING_ABANDON_MS (see sweep's own comment on the
// branch that calls this) — same DB-side release cmoonraid:cancelRaid does before its own
// destroyRaid call, AWAITED first so activeUserId is actually cleared before destroyRaid clears
// raidByUser, rather than racing a fire-and-forget write against a same-tick rejoin attempt.
async function destroySoloAbandonedRaid(io, raid) {
  const participantIds = Array.from(raid.participants.keys())
  broadcast(io, raid, EV('cancelled'), { message: 'This raid was cancelled — no one joined in time.' })
  try {
    await db.cMoonEnemyRaidParticipant.updateMany({
      where: { raidId: raid.id, userId: { in: participantIds } }, data: { activeUserId: null },
    })
  } catch (err) {
    console.error('[cmoonRaidSocket] solo-abandon activeUserId release failed:', err)
  }
  destroyRaid(raid.id)
}

/* ── Sweep: the join-window and round-timeout clock (see header comment) ────────────────────── */

function sweep(io) {
  const now = Date.now()
  for (const raid of Array.from(raids.values())) {
    // The party's last seat filled and the grace period (see raid.fullPartyGraceDeadlineAt's own
    // comment at creation) has elapsed — start combat now, UNLESS someone left during the grace
    // window and the party is no longer full, in which case this was never really an auto-start
    // condition to begin with: just clear it and fall through to the raid's normal join window
    // below (leaderKeepOpen included — a full-party grace period isn't gated on that toggle, but
    // once the party drops back under capacity this raid is exactly like any other FORMING one).
    if (raid.status === 'FORMING' && raid.fullPartyGraceDeadlineAt && now >= raid.fullPartyGraceDeadlineAt) {
      raid.fullPartyGraceDeadlineAt = null
      if (raid.participants.size >= (raid.maxParticipants || MAX_PARTY_SIZE)) {
        startCombat(io, raid)
        continue
      }
      fireSync(raid.id, raid)
      broadcast(io, raid, EV('state'))
      broadcastLobby()
    }
    // A leader keeping the lobby open (see cmoonraid:toggleKeepOpen) pauses this clock entirely —
    // the raid only starts via an explicit cmoonraid:forceStart, filling the party, or the leader
    // turning keepOpen back off (which re-arms a fresh full window rather than expiring instantly).
    // Also skipped while a full-party grace period is still pending (raid.fullPartyGraceDeadlineAt
    // truthy — the branch above only clears it once it elapses or the party's no longer full):
    // without this guard, a party that fills just before joinDeadlineAt with a grace period LONGER
    // than the time remaining on the join window would hit this branch first on an earlier tick
    // (joinDeadlineAt already past, fullPartyGraceDeadlineAt not yet) and call startCombat here
    // immediately — bypassing the still-pending grace period this whole feature exists to honor.
    if (raid.status === 'FORMING' && !raid.leaderKeepOpen && !raid.fullPartyGraceDeadlineAt && now >= raid.joinDeadlineAt) {
      // sweep() is synchronous and can't await a fresh GlobalGameConfig fetch per tick, so every
      // re-arm below uses raid.joinWindowMs (snapshotted at creation) rather than re-resolving
      // config — mirrors cmoonraid:toggleKeepOpen's own "re-arm a fresh full window" behavior,
      // just automatic instead of leader-triggered.
      // A passed speed vote (see maybeApplySpeedVote, which only ever shortens joinDeadlineAt —
      // the actual start still has to come from here) is the party's own explicit decision to
      // begin now; it must still fire even when the timer-driven auto-start below is admin-
      // disabled, since both the schema comment and the admin UI copy promise the vote keeps
      // working. requiredSpeedVotes returns null once the party is full, but a full party never
      // reaches this branch in the first place (the join handler instant-starts it), so this is
      // just "has a vote actually passed" for every FORMING raid that gets here.
      const speedVotePassed = requiredSpeedVotes(raid) !== null && raid.speedVotes.size >= requiredSpeedVotes(raid)
      // Two independent reasons this tick must NOT auto-start combat: solo queueing is off and
      // it's still just the lone leader, or the admin-wide join-window auto-start toggle
      // (GlobalGameConfig.cMoonRaidJoinWindowAutoStartEnabled — see raid.joinWindowAutoStartEnabled's
      // own comment at creation) is off and nobody's voted to start early. Either way the lobby
      // just re-arms and keeps waiting — but a raid that's STILL just the lone leader needs the
      // same abandonment backstop regardless of which of the two reasons is blocking it: a leader
      // whose tab closes without ever clicking Leave/Cancel (there is no socket 'disconnect'
      // handler in this module) would otherwise re-arm forever, permanently pinning their userId
      // in raidByUser so every future join/start attempt of theirs fails with "You are already in
      // a raid", surviving even a server restart since fireSync keeps refreshing the Redis TTL.
      const lonelyLeaderOnly = raid.participants.size < 2
      const blockedBySoloDisabled = !raid.soloQueueEnabled && lonelyLeaderOnly
      const blockedByAutoStartDisabled = !raid.joinWindowAutoStartEnabled && !speedVotePassed
      if (blockedBySoloDisabled || blockedByAutoStartDisabled) {
        if (lonelyLeaderOnly && now - raid.startedAt >= SOLO_FORMING_ABANDON_MS) {
          // Fire-and-forget at the sweep level (same as closeRound below), but AWAITS the DB
          // release internally before calling destroyRaid — unlike a bare fire-and-forget write,
          // this guarantees activeUserId is actually cleared before raidByUser is (destroyRaid
          // runs synchronously and would otherwise let a same-tick rejoin attempt race the still-
          // in-flight DB write), and logs instead of silently swallowing a failure, since there is
          // no retry and no raid left afterward to ever clear this lock on.
          destroySoloAbandonedRaid(io, raid)
            .catch(err => console.error('[cmoonRaidSocket] sweep solo-abandon failed:', err))
          continue
        }
        raid.joinDeadlineAt = now + (raid.joinWindowMs || JOIN_WINDOW_SECONDS * 1000)
        fireSync(raid.id, raid)
        broadcast(io, raid, EV('state'))
        broadcastLobby() // the public lobby list's own countdown reads joinDeadlineAt too
        continue
      }
      startCombat(io, raid)
    } else if (raid.status === 'IN_PROGRESS' && now >= raid.roundDeadlineAt) {
      closeRound(io, raid).catch(err => console.error('[cmoonRaidSocket] sweep closeRound failed:', err))
    }
  }
}

let sweepTimer = null
export function startCMoonRaidSweep(io) {
  lobbyIo = io
  if (sweepTimer) return
  sweepTimer = setInterval(() => {
    try { sweep(io) } catch (err) { console.error('[cmoonRaidSocket] sweep failed:', err) }
  }, SWEEP_INTERVAL_MS)
  sweepTimer.unref?.()
}

/** Restores in-memory raid state from Redis on boot — mirrors restoreOgGtoonsMatches exactly. */
export async function restoreCMoonRaids() {
  const restored = await raidRedis.scanCMoonRaids()
  for (const [raidId, raid] of restored.entries()) {
    raid.participants = new Map(raid.participants.map(p => ([
      p.userId, {
        hitStreak: 0, specialCharged: false, isCaptain: false, poisonAmount: 0, poisonTurnsRemaining: 0,
        consecutiveAfkRounds: 0,
        // Predates the Element feature -> null/[] is the correct backfill (an old snapshot's
        // participant never had a chosen element in the first place) — same defensive-default
        // reasoning every other field in this object already follows.
        elementId: null, elementMatchups: [],
        ...p,
        // A snapshot from before cross-cMoon raids has no per-participant special; every member
        // was then on the initiator's cMoon, so theirs IS raid.cMoonSpecialAttack.
        specialAttack: 'specialAttack' in p ? p.specialAttack : (raid.cMoonSpecialAttack ?? null),
        // A snapshot from before the prestige feature has neither of these per-participant
        // fields at all — same missing-field trap as specialAttack above. Falls back to the
        // raid's own cMoon flag (already backfilled below), matching publicParticipantTeam's own
        // legacy fallback for a participant with no snapshot of their own.
        cMoonIsPrestige: 'cMoonIsPrestige' in p ? p.cMoonIsPrestige : (raid.cMoonIsPrestige ?? false),
        prestigeLevel: 'prestigeLevel' in p ? p.prestigeLevel : 0,
      },
    ])))
    raid.resolving = false
    // A join that was mid-write when the process went down: its row may or may not exist, and
    // nobody is waiting on it any more. Drop it, and release any lock row it managed to write.
    for (const [uid, p] of raid.participants) {
      if (!p.pendingJoin) continue
      raid.participants.delete(uid)
      // Deleted outright, not just activeUserId-cleared: this row never represented a real,
      // finished join (the raid never left FORMING), and @@unique([raidId, userId]) means
      // leaving it behind would permanently block this exact user from ever rejoining THIS raid
      // again — the same bug class cmoonraid:leave's own delete below exists to avoid.
      db.cMoonEnemyRaidParticipant.deleteMany({ where: { raidId, userId: uid } }).catch(() => {})
    }
    // Backfills a raid whose Redis snapshot predates special attacks (created on an older deploy,
    // restored after a restart mid-fight — a narrow window, but a missing numeric field here would
    // otherwise feed NaN straight into resolveRaidRound's arithmetic, silently corrupting combat
    // for the rest of the raid rather than just... not having specials).
    raid.cMoonSpecialAttack ??= null
    raid.enemySpecialAttack ??= null
    // Predates per-member special-attack overrides -> [] is the correct backfill (an old
    // snapshot's boss never had any CMoonEnemyMemberSpecialAttack rows in the first place, so it
    // keeps falling back to raid.enemySpecialAttack exactly as it did before this feature existed).
    raid.enemySpecialAttackCandidates ??= []
    raid.enemyHitStreak ??= 0
    raid.partyAtkBonus ??= 0
    raid.enemyAtkBonus ??= 0
    raid.partyAtkRaiseAmount ??= 0
    raid.partyAtkRaiseTurnsRemaining ??= 0
    raid.enemyAtkRaiseAmount ??= 0
    raid.enemyAtkRaiseTurnsRemaining ??= 0
    raid.enemyParalyzedTurns ??= 0
    raid.partyParalyzedTurns ??= 0
    raid.enemyPoisonAmount ??= 0
    raid.enemyPoisonTurnsRemaining ??= 0
    // Predates the prestige feature -> false is the correct backfill (an old snapshot's cMoon was
    // never flagged isPrestigeCMoon in the first place).
    raid.cMoonIsPrestige ??= false
    // Predates the leave-cooldown-restore feature -> null is the correct backfill (nothing to
    // restore to; the initiator leaving a raid restored from one of these old snapshots simply
    // keeps whatever lastCMoonRaidPopupAt they already have, same as if this feature never
    // shipped).
    raid.initiatorPreviousPopupCooldownAt ??= null
    // Predates the per-successor-leader-promotion fix -> fall back to whoever currently holds
    // isInitiator (the only identity this raid's restore logic could distinguish before that fix
    // existed), preserving this ONE in-flight raid's exact pre-fix behavior for the remainder of
    // its own lifetime rather than silently disabling the restore it already had. A brand new raid
    // always gets this stamped for real at creation (see cmoonraid:start).
    raid.originalInitiatorUserId ??= Array.from(raid.participants.values()).find(p => p.isInitiator)?.userId ?? null
    raid.keepOpenExtensionUsed ??= false
    // Lobby controls / up-to-8 / wind-up / private — all added after this feature shipped, so a
    // snapshot from before any of them existed needs every one backfilled, same reasoning as the
    // special-attack fields above (a missing numeric/Set field here would otherwise feed
    // undefined straight into this round's own arithmetic/comparisons).
    raid.maxParticipants ??= MAX_PARTY_SIZE
    raid.roundLimit ??= RAID_MAX_ROUNDS_SAFETY
    raid.isPrivate ??= false
    raid.leaderKeepOpen ??= false
    raid.speedVotes = new Set(Array.isArray(raid.speedVotes) ? raid.speedVotes : [])
    raid.windUpMoves ??= []
    raid.currentWindUp ??= null
    raid.captainBoostEnabled ??= false
    // Predates this feature entirely for a raid snapshotted before it shipped — 0 is the correct
    // backfill for lastJoinerGraceMs (old instant-start behavior), and a still-FORMING restored
    // raid's own join handler/sweep() re-derive fullPartyGraceDeadlineAt correctly from there (a
    // full party just resumes instant-starting, same as it always did before this feature
    // existed) rather than ever being left as a truthy leftover from before a restart.
    raid.lastJoinerGraceMs ??= 0
    raid.fullPartyGraceDeadlineAt ??= null
    // Predates these two admin-editable settings for a raid snapshotted before they shipped — the
    // hardcoded constants are the correct backfill (that's exactly what this raid was already
    // running on, since there was no other source for either value yet).
    raid.roundTimeoutMs ??= ROUND_TIMEOUT_SECONDS * 1000
    raid.afkKickRounds ??= AFK_KICK_ROUNDS
    // Map fields — predates this feature entirely for a raid snapshotted before it shipped, so
    // every effect backfills to its off/zero default (no map resolved, no hazard/boost applied).
    raid.mapId ??= null
    raid.mapName ??= null
    raid.mapIsBaseMap ??= false
    raid.mapBackgroundAnimation ??= 'STATIC_COLOR'
    raid.mapBackgroundColor ??= '#000000'
    raid.mapSpecialThresholdReduction ??= 0
    raid.mapPoisonAmount ??= 0
    raid.mapPoisonIntervalRounds ??= 0
    raid.mapPoisonAffectsPlayers ??= true
    raid.mapPoisonAffectsEnemies ??= true
    raid.mapHealAmount ??= 0
    raid.mapHealIntervalRounds ??= 0
    raid.mapHealAffectsPlayers ??= true
    raid.mapHealAffectsEnemies ??= true
    raid.mapFogOfWarEnabled ??= false
    // Raid "epic feel" toggle fields — predates this feature entirely for a raid snapshotted
    // before it shipped, so every config defaults to off/zero (no escalation, no bonus, nothing
    // fires) and every runtime counter starts exactly where a freshly-created raid's own would.
    raid.raidPhasesEnabled ??= false
    raid.raidPhaseAttackChanceStep ??= 10
    raid.raidPhaseBaseDamageStep ??= 1
    raid.raidPhaseStaggerRounds ??= 2
    raid.raidPhaseStaggerDamageBonus ??= 1
    raid.phasesFired ??= []
    raid.phaseStaggerTurnsRemaining ??= 0
    raid.raidMomentumEnabled ??= false
    raid.raidMomentumHitsToCharge ??= 15
    raid.raidMomentumDamageBonus ??= 1
    raid.raidMomentumDurationRounds ??= 5
    raid.momentumHitsAccumulated ??= 0
    raid.momentumTurnsRemaining ??= 0
    raid.raidEnrageEnabled ??= false
    raid.raidEnrageAfterRounds ??= 25
    raid.raidEnrageAttackChanceStep ??= 15
    raid.raidEnrageBaseDamageStep ??= 1
    raid.enrageTriggered ??= false
    raid.raidUltimateEnabled ??= false
    raid.raidUltimateEveryRounds ??= 12
    raid.raidUltimateBaseDamage ??= 2
    raid.raidUltimateTelegraphRounds ??= 1
    raid.ultimateTelegraphActive ??= false
    raid.ultimateFiresThisRound ??= false
    raid.raidTeamComboEnabled ??= false
    raid.raidTeamComboMinHitters ??= 3
    raid.raidTeamComboBonusDamage ??= 2
    raid.raidDamageBonus ??= 0
    raid.raidMilestonesEnabled ??= false
    raid.milestonesFired ??= []
    // A raid predating this feature (or a restored snapshot taken before an admin added any rows)
    // simply has nothing configured — same "empty list is the off state" stance as windUpMoves.
    raid.elementShifts ??= []
    raid.firedElementShiftIds ??= []
    // Predates this toggle -> solo queueing was unconditionally allowed back then, so true (not
    // false) is the correct backfill, same "preserve old behavior" reasoning as isPrivate ??= false
    // above preserving "never private" for an old snapshot.
    raid.soloQueueEnabled ??= true
    raid.joinWindowMs ??= JOIN_WINDOW_SECONDS * 1000
    // Same backfill stance as soloQueueEnabled just above — a raid predating this toggle always
    // allowed the join window to auto-start combat on expiry, so true is the correct restore.
    raid.joinWindowAutoStartEnabled ??= true
    // Predates this feature -> false/100 (no scaling, same as every raid before this shipped),
    // never the schema's own `true`/50 defaults for a brand-new member — this restores an
    // IN-MEMORY snapshot exactly as it behaved before this feature existed, not as a fresh raid
    // would be configured today. Only matters for a still-FORMING restored raid (one already
    // IN_PROGRESS already passed startCombat with its old, unscaled enemyStats/enemyHpRemaining
    // baked in, so this flag is moot for it either way).
    raid.raidSizeScalingEnabled ??= false
    raid.raidSizeScalingMinPercent ??= 100
    raid.sizeScalePercent ??= 100
    // Same "predates this feature -> null/100, never a fresh default" reasoning as the
    // size-scaling backfill just above.
    raid.difficultyTier ??= null
    raid.difficultyPercent ??= 100
    raid.combinedScalePercent ??= 100
    raids.set(raidId, raid)
    for (const uid of raid.participants.keys()) raidByUser.set(uid, raidId)
  }
  return restored.size
}

/* ── Registration ─────────────────────────────────────────────────────────────────────────── */

export function registerCMoonRaid(io, socket, resolveSocketUser) {
  lobbyIo = io

  // ── Raid Boss Lobby: live list of open raids, any cMoon (see buildRaidLobby) ──
  socket.on(EV('lobbySubscribe'), async () => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    socket.join(LOBBY_ROOM)
    // serverNow lets the client count down joinDeadlineAt against the server's clock, not its own.
    socket.emit(EV('lobby'), { raids: buildRaidLobby(raids.values()), serverNow: Date.now() })
    // Per-viewer context the shared list can't carry: whether they can join at all (raids need
    // a cMoon to credit) and which raid, if any, they're already in. Display-only — join re-checks
    // everything against the database.
    try {
      const u = await db.user.findUnique({ where: { id: me.id }, select: { cMoonId: true } })
      socket.emit(EV('lobbyViewer'), { inCMoon: !!u?.cMoonId, currentRaidId: raidByUser.get(me.id) || null })
    } catch {
      socket.emit(EV('lobbyViewer'), { inCMoon: true, currentRaidId: raidByUser.get(me.id) || null })
    }
  })
  socket.on(EV('lobbyUnsubscribe'), () => { socket.leave(LOBBY_ROOM) })

  socket.on(EV('start'), async ({ enemyMemberId, isPrivate, difficultyTier } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    try {
      const config = await getGlobalConfig()
      if (!config?.cMoonEnemyBattlesEnabled) {
        return socket.emit(EV('error'), { message: 'cMoon Enemy Battles is currently disabled' })
      }

      // Authoritative backstop for consider.post.js's own RAID popup cooldown gate — same bypass
      // this closes in server/api/cmoon/battle/start.post.js for the SOLO cooldown (see its own
      // comment): a player can hold an offer open in one tab, roll fresh offers in others while
      // the cooldown check there still reads the OLD stamp, then start each one in turn. Scoped
      // to lastCMoonRaidPopupAt/cMoonRaidBattlePopupCooldownMinutes specifically — a separate
      // field/setting from the solo cooldown (see that field's own schema comment for why: a
      // shared cooldown meant fighting solo and starting a raid throttled each other, which
      // players reported as being "locked out" of one by playing the other). Only the raid
      // INITIATOR stamps this (cmoonraid:join never touches it) — joining someone else's
      // already-FORMING raid was never "engaging an offer" in the first place.
      const { lastCMoonRaidPopupAt } = await db.user.findUnique({ where: { id: me.id }, select: { lastCMoonRaidPopupAt: true } })
      const raidPopupCooldownMinutes = config?.cMoonRaidBattlePopupCooldownMinutes ?? 0
      if (raidPopupCooldownMinutes > 0 && lastCMoonRaidPopupAt) {
        const nextAllowed = new Date(lastCMoonRaidPopupAt.getTime() + raidPopupCooldownMinutes * 60 * 1000)
        if (nextAllowed > new Date()) {
          return socket.emit(EV('error'), { message: "You've just started a raid — try again in a bit." })
        }
      }

      const enemyMember = await db.cMoonEnemyMember.findUnique({
        where: { id: enemyMemberId },
        include: {
          faction: {
            include: {
              specialAttack: true,
              taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
              defaultMap: true,
            },
          },
          overrideMap: true,
          windUpMoves: true,
          // This member's OWN unique taunts (see CMoonEnemyMemberTaunt) — merged with the
          // faction's shared pool above by mergeTauntPools.
          taunts: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
          // This member's OWN special-attack overrides — when any exist, they ALWAYS win over the
          // faction's shared specialAttack above (see pickRaidEnemySpecialAttack).
          specialAttacks: { include: { specialAttack: true }, orderBy: { sortOrder: 'asc' } },
          // This boss's own cMoon Element (see CMoonEnemyMember.elementId's own schema comment) —
          // null unless an admin assigned one.
          element: { select: { id: true, name: true, color: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } },
          // This boss's own mid-fight element-shift rules (see CMoonEnemyElementShift's own schema
          // comment) — snapshotted onto raid.elementShifts below, which closeRound's own
          // detectElementShiftsCrossed call walks every round to see if raid.enemyStats.elementId
          // should move. Ordered so that function's own "last crossed row wins ties" rule is
          // admin-controlled via sortOrder.
          elementShifts: {
            orderBy: { sortOrder: 'asc' },
            include: { toElement: { select: { id: true, name: true, color: true, matchupsFrom: ELEMENT_MATCHUPS_SELECT } } },
          },
        },
      })
      if (!enemyMember || !enemyMember.active || !enemyMember.faction.active) {
        return socket.emit(EV('error'), { message: 'That enemy is no longer available' })
      }
      if (!enemyMember.isRaidBoss) {
        return socket.emit(EV('error'), { message: 'This enemy is not a raid boss' })
      }
      // Easy/Medium/Hard — the whole-lobby choice the INITIATOR makes right here, once, for
      // everyone who later joins (see CMoonEnemyMember.raidDifficultyTiersEnabled's own schema
      // comment). A boss with tiers off ignores whatever the client sent — never errors on it,
      // since a stale client that still shows a picker for a boss an admin just turned tiers off
      // for should still be able to start a (now single-difficulty) raid. A boss WITH tiers on
      // defaults a missing/invalid pick to HARD (today's only difficulty) rather than rejecting
      // the request outright — the same "a stale client is still a safe fallback" reasoning
      // isPrivate's own resolution just above already uses.
      const VALID_DIFFICULTY_TIERS = ['EASY', 'MEDIUM', 'HARD']
      const resolvedDifficultyTier = enemyMember.raidDifficultyTiersEnabled
        ? (VALID_DIFFICULTY_TIERS.includes(difficultyTier) ? difficultyTier : 'HARD')
        : null
      const bossLoreRiddle = await getActiveBossLoreRiddle(db, enemyMember.id)
      const availability = checkRaidBossAvailability({ ...enemyMember, riddleGateSolved: !bossLoreRiddle || !!bossLoreRiddle.solvedAt })
      if (!availability.available) return socket.emit(EV('error'), { message: availability.message })
      const elig = await loadEligibility({ userId: me.id, enemyMember })
      if (!elig.ok) return socket.emit(EV('error'), { message: elig.message })

      // Map resolution (see server/utils/cmoonEnemyMap.js) — boss override > faction default >
      // weighted random pool among every currently-active map. Only the random-pool branch
      // actually needs this query; cheap enough (a handful of rows, at most once per raid
      // creation) to just always fetch it rather than special-casing the override/default path.
      const activeMaps = await db.cMoonEnemyMap.findMany({ where: { active: true } })
      const resolvedMap = resolveMapForRaid(enemyMember, enemyMember.faction, activeMaps)

      // raid.cMoonId is the INITIATOR's cMoon. Joiners from other cMoons bring their own
      // team/special snapshot (loadParticipantProfile) — Discord-wise there's nothing per-cMoon
      // left to resolve any more, see discordChannelId below.
      const cMoon = await db.cMoon.findUnique({
        where: { id: elig.user.cMoonId },
        select: { id: true, name: true, specialAttack: true, isPrestigeCMoon: true },
      })
      if (!cMoon) return socket.emit(EV('error'), { message: 'Your cMoon could not be found' })
      const initiatorProfile = await loadParticipantProfile(me.id, cMoon.id)
      if (!initiatorProfile) return socket.emit(EV('error'), { message: 'Your cMoon could not be found' })

      const initiatorMaxHp = await getPlayerCombatMaxHp(me.id, config)
      // Snapshotted BEFORE the transaction below stamps a fresh lastCMoonRaidPopupAt — see
      // cmoonraid:leave's own comment on why the initiator leaving their OWN still-FORMING raid
      // restores this instead of leaving them newly cooled-down for a raid that never happened.
      // Reuses the value the cooldown backstop above already read rather than querying it twice —
      // nothing between that read and here writes this field for this same user.
      const initiatorPreviousPopupCooldownAt = lastCMoonRaidPopupAt || null
      // Always the single shared raid-boss channel (GlobalGameConfig.cMoonRaidBossDiscordChannelId,
      // env fallback) — passing null rather than a cMoon's own discordChannelId is what keeps every
      // raid's announcement/round-feed/recap out of individual cMoon team channels, see this
      // member's own discordThreadId comment in schema.prisma for the thread half of that.
      const discordChannelId = await resolveCMoonRaidDiscordChannelId(db, null)
      const raidId = randomUUID()
      const raidJoinWindowMs = (
        Number.isInteger(config?.cMoonRaidJoinWindowSeconds) && config.cMoonRaidJoinWindowSeconds > 0
          ? config.cMoonRaidJoinWindowSeconds
          : JOIN_WINDOW_SECONDS
      ) * 1000
      const raid = {
        id: raidId, enemyMemberId, cMoonId: cMoon.id, cMoonName: cMoon.name,
        // The raid's OWN cMoon's prestige flag — needed as publicParticipantTeam's legacy-
        // participant fallback (a pre-cross-raid-refactor snapshot with no cMoonIsPrestige of its
        // own), same "legacy falls back to the raid's own cMoon fields" shape cMoonName already has.
        cMoonIsPrestige: !!cMoon.isPrestigeCMoon,
        discordChannelId, discordThreadId: null,
        // The lobby names a raid after whoever started it — kept on the raid itself so the name
        // doesn't change if they leave during FORMING (see buildRaidLobbyEntry).
        initiatorUsername: elig.user.username,
        enemyName: enemyMember.name, enemyImagePath: enemyMember.imagePath || null,
        enemySounds: resolveMemberSoundPaths(enemyMember, enemyMember.faction),
        battleMusicPath: enemyMember.faction?.battleMusicPath || null,
        // GlobalGameConfig.cMoonRaidCountdownStartSoundPath — ONE site-wide sound (not per-boss,
        // unlike enemySounds/battleMusicPath above), snapshotted here same "never retroactive
        // mid-raid" discipline as every other admin-configured raid value. The client plays this
        // once when fullPartyGraceDeadlineAt (below) transitions from null to set.
        countdownStartSoundPath: config?.cMoonRaidCountdownStartSoundPath || null,
        // Same shape useCMoonBattlePopup.js's solo flow already sends the client — see
        // publicRaidView's own comment on why this is a pool, not one pre-picked line. Merges
        // this member's own unique taunts with its faction's shared pool (see mergeTauntPools).
        enemyTaunts: mergeTauntPools(enemyMember.taunts, enemyMember.faction?.taunts),
        enemyStats: {
          maxHp: enemyMember.maxHp,
          critChanceAgainstPercent: enemyMember.critChanceAgainstPercent,
          critChanceFromPercent: enemyMember.critChanceFromPercent,
          cMoonPointsReward: enemyMember.cMoonPointsReward,
          attackChancePercent: enemyMember.attackChancePercent,
          // See that column's own schema comment — resolveRaidRound's own per-participant miss
          // roll reads this off raid.enemyStats, same snapshot-at-creation discipline every other
          // field here already follows.
          attackAccuracyPercent: enemyMember.attackAccuracyPercent,
          // See CMoonEnemyMember.baseDamage's own schema comment — resolveRaidRound's own
          // rollHitDamage call reads this off raid.enemyStats, same snapshot-at-creation
          // discipline every other field here already follows.
          baseDamage: enemyMember.baseDamage,
          // Display-only for the lobby ("requires N prior wins"); the real gate is re-checked
          // against the database in loadEligibility on every join.
          minPriorDefeats: enemyMember.minPriorDefeats || 0,
          // This boss's own cMoon Element — name/color are display-only (the ID card badge,
          // see publicRaidView), elementId/elementMatchups feed closeRound's own
          // resolveElementalMultiplierPercent call every round. null/[] (an undefined elementId
          // behaves identically — resolveElementalMultiplierPercent treats either as "no
          // element") for a boss with none assigned, same as before this feature existed.
          elementId: enemyMember.element?.id || null,
          elementName: enemyMember.element?.name || null,
          elementColor: enemyMember.element?.color || null,
          elementMatchups: enemyMember.element?.matchupsFrom || [],
        },
        // This boss's own mid-fight element-shift rules, snapshotted at creation (see
        // CMoonEnemyElementShift's own schema comment) — closeRound's own detectElementShiftsCrossed
        // call walks these every round; firedElementShiftIds is the fire-once backstop, same
        // "don't flicker on a later heal-back" reasoning phasesFired already relies on below.
        elementShifts: enemyMember.elementShifts || [],
        firedElementShiftIds: [],
        status: 'FORMING', enemyHpRemaining: enemyMember.maxHp, roundNumber: 1,
        currentEnemyAction: null, roundDeadlineAt: null,
        joinDeadlineAt: Date.now() + raidJoinWindowMs,
        // The exact window length just used above, kept around so sweep() — which runs
        // synchronously on a timer and can't await a fresh config fetch per tick — can re-arm an
        // identical fresh window later (see its own comment on why it sometimes needs to, once
        // solo queueing is disabled) without needing to re-resolve GlobalGameConfig.
        joinWindowMs: raidJoinWindowMs,
        participants: new Map(), roundLog: [],
        startedAt: Date.now(), combatStartedAt: null, endedAt: null, outcome: null, resolving: false,
        // Special attacks — see the raid object's own shape comment up top for what each field
        // means and cmoonEnemyRaid.js's header comment for why every effect here is party-wide.
        cMoonSpecialAttack: cMoon.specialAttack || null,
        enemySpecialAttack: enemyMember.faction?.specialAttack || null,
        // This boss's OWN configured overrides, pre-flattened to the { ...attack, usePercent }
        // shape pickWeightedSpecialAttack expects — [] for every boss with none configured (every
        // one that existed before this feature shipped), which keeps falling back to
        // enemySpecialAttack above exactly as before. See pickRaidEnemySpecialAttack's own comment.
        enemySpecialAttackCandidates: (enemyMember.specialAttacks || [])
          .filter(r => r.specialAttack)
          .map(r => ({ ...r.specialAttack, usePercent: r.usePercent })),
        enemyHitStreak: 0, partyAtkBonus: 0, enemyAtkBonus: 0,
        partyAtkRaiseAmount: 0, partyAtkRaiseTurnsRemaining: 0,
        enemyAtkRaiseAmount: 0, enemyAtkRaiseTurnsRemaining: 0,
        enemyParalyzedTurns: 0, partyParalyzedTurns: 0,
        // The boss's own shared poison status (see POISON_OPPONENT's own schema comment),
        // inflicted by a player's own cast — nobody's poisoned at creation.
        enemyPoisonAmount: 0, enemyPoisonTurnsRemaining: 0,
        // The initiator's OWN lastCMoonRaidPopupAt immediately before this raid stamped a fresh
        // one (see the read just above) — restored verbatim if THEY leave their own still-FORMING
        // raid (see cmoonraid:leave), so abandoning a lobby that never even started combat doesn't
        // cost them their next popup's worth of cooldown. Never touched again once combat starts:
        // from that point on, the stamp reflects a raid that genuinely happened.
        initiatorPreviousPopupCooldownAt,
        // See this raid's own shape comment above — never reassigned on a leadership hand-off.
        originalInitiatorUserId: me.id,
        // Whether the leader has already used their ONE allowed "turn keepOpen back off" window
        // reset (see cmoonraid:toggleKeepOpen's own comment) — toggling it on/off was previously
        // uncapped, letting a lobby's join window be refreshed to a brand new full window forever.
        keepOpenExtensionUsed: false,
        // How many players this party can hold — snapshotted now (1-8) so an admin edit mid-raid
        // never affects one already FORMING/IN_PROGRESS. See CMoonEnemyMember.maxParticipants.
        maxParticipants: Number.isInteger(enemyMember.maxParticipants) && enemyMember.maxParticipants >= 1 && enemyMember.maxParticipants <= 8
          ? enemyMember.maxParticipants
          : MAX_PARTY_SIZE,
        // Round-count safety valve, same "validate then snapshot, else fall back" shape as
        // maxParticipants just above — see CMoonEnemyMember.raidRoundLimit's own schema comment.
        roundLimit: Number.isInteger(enemyMember.raidRoundLimit) && enemyMember.raidRoundLimit >= RAID_ROUND_LIMIT_MIN && enemyMember.raidRoundLimit <= RAID_ROUND_LIMIT_MAX
          ? enemyMember.raidRoundLimit
          : RAID_MAX_ROUNDS_SAFETY,
        // Party-size HP/reward scaling (see CMoonEnemyMember.raidSizeScalingEnabled's own schema
        // comment) — snapshotted now, same "validate then snapshot, else fall back" discipline as
        // maxParticipants/roundLimit just above. Applied once the final party size is known, in
        // startCombat (never here — FORMING can still gain/lose joiners after creation).
        raidSizeScalingEnabled: enemyMember.raidSizeScalingEnabled !== false,
        raidSizeScalingMinPercent: Number.isInteger(enemyMember.raidSizeScalingMinPercent) && enemyMember.raidSizeScalingMinPercent >= 1 && enemyMember.raidSizeScalingMinPercent <= 100
          ? enemyMember.raidSizeScalingMinPercent
          : 50,
        // Set for real in startCombat — 100 (no scaling) here is just the pre-combat placeholder,
        // never read by anything before then.
        sizeScalePercent: 100,
        // Easy/Medium/Hard — resolved just above (null for a boss with tiers disabled). Unlike
        // sizeScalePercent, this doesn't need the final party size to know its own percent, so
        // it's computed for real right here rather than left as a placeholder for startCombat —
        // only the COMBINED percent (this tier's baseline × the eventual party-size percent,
        // see startCombat below) waits for combat to actually begin.
        difficultyTier: resolvedDifficultyTier,
        difficultyPercent: resolveRaidDifficultyPercent(resolvedDifficultyTier, enemyMember),
        // Set for real in startCombat (difficultyPercent × the eventual sizeScalePercent) — 100
        // here is just the pre-combat placeholder, same as sizeScalePercent's own just above.
        combinedScalePercent: 100,
        // Invite-only: never listed in the site-wide lobby, never notified/announced — see
        // CMoonEnemyRaid.isPrivate's own schema comment. Still joinable, cross-cMoon, by anyone
        // with the raid's own URL. Forced false regardless of what the client requested when an
        // admin has turned private lobbies off (GlobalGameConfig.cMoonRaidPrivateLobbiesEnabled) —
        // a stale client that still shows the checkbox simply has its request silently overridden
        // rather than rejected outright, since a public raid is always a safe fallback.
        isPrivate: config?.cMoonRaidPrivateLobbiesEnabled !== false ? !!isPrivate : false,
        // GlobalGameConfig.cMoonRaidSoloQueueEnabled, snapshotted now (same "validate then
        // snapshot" discipline as maxParticipants/roundLimit above) — read by cmoonraid:forceStart
        // (rejects starting alone while false) and sweep() (re-arms a fresh window instead of
        // auto-starting alone while false, using joinWindowMs below rather than re-resolving
        // config synchronously).
        soloQueueEnabled: config?.cMoonRaidSoloQueueEnabled !== false,
        // GlobalGameConfig.cMoonRaidJoinWindowAutoStartEnabled, snapshotted now — read by sweep()
        // to decide whether the join window expiring is allowed to force-start combat at all (see
        // that toggle's own schema comment). Independent of soloQueueEnabled above: that one only
        // ever gates a SOLO auto-start; this one gates timer-driven auto-start outright, at any
        // party size below the full-party instant-start the join handler already does on its own.
        joinWindowAutoStartEnabled: config?.cMoonRaidJoinWindowAutoStartEnabled !== false,
        // GlobalGameConfig.cMoonRaidLastJoinerGraceSeconds, snapshotted now (same discipline as
        // joinWindowMs above) — read by the join handler, which no longer calls startCombat the
        // instant the last seat fills, and by sweep(), which actually starts combat once this
        // many ms have passed (see fullPartyGraceDeadlineAt just below). 0 preserves the old
        // instant-start-on-full-party behavior for an admin who turns this off.
        lastJoinerGraceMs: (
          Number.isInteger(config?.cMoonRaidLastJoinerGraceSeconds) && config.cMoonRaidLastJoinerGraceSeconds >= 0
            ? config.cMoonRaidLastJoinerGraceSeconds
            : LAST_JOINER_GRACE_SECONDS
        ) * 1000,
        // GlobalGameConfig.cMoonRaidRoundTimeoutSeconds, snapshotted now (same "validate then
        // snapshot, else fall back to the constant" discipline as every other raid-wide setting
        // above) — read wherever a fresh round's roundDeadlineAt is set, instead of the bare
        // ROUND_TIMEOUT_SECONDS constant (now only the hardcoded fallback).
        roundTimeoutMs: (
          Number.isInteger(config?.cMoonRaidRoundTimeoutSeconds) && config.cMoonRaidRoundTimeoutSeconds > 0
            ? config.cMoonRaidRoundTimeoutSeconds
            : ROUND_TIMEOUT_SECONDS
        ) * 1000,
        // GlobalGameConfig.cMoonRaidAfkKickRounds, snapshotted now (same discipline as above) —
        // read by sweep()'s AFK-kick check instead of the bare AFK_KICK_ROUNDS constant (now only
        // the hardcoded fallback).
        afkKickRounds: Number.isInteger(config?.cMoonRaidAfkKickRounds) && config.cMoonRaidAfkKickRounds >= 1
          ? config.cMoonRaidAfkKickRounds
          : AFK_KICK_ROUNDS,
        // Set by the join handler once raid.participants.size first reaches maxParticipants —
        // sweep() starts combat once Date.now() passes this, same polling-clock shape
        // joinDeadlineAt/roundDeadlineAt already use rather than a raw setTimeout, so it survives
        // a server restart via the normal Redis raid-state restore instead of silently vanishing.
        // null whenever no grace period is currently pending (the common case: not yet full, or
        // already started).
        fullPartyGraceDeadlineAt: null,
        // GlobalGameConfig.cMoonCaptainBoostEnabled, snapshotted now so an admin flipping it
        // mid-raid never retroactively changes an in-flight raid — same "validate then snapshot"
        // discipline as maxParticipants/roundLimit above. Whether it's actually in effect right
        // now additionally depends on whether a captain is currently in the party, which is
        // recomputed live every time instead (see anyCaptainPresent/effectiveHitStreakThreshold).
        captainBoostEnabled: !!config?.cMoonCaptainBoostEnabled,
        // Lobby controls (see cmoonraid:toggleKeepOpen/forceStart/voteSpeedUp below) — nobody has
        // paused or voted yet on a freshly-created raid.
        leaderKeepOpen: false,
        speedVotes: new Set(),
        // Wind-up/telegraph moves — only snapshotted when the boss has them actually enabled, so
        // an inactive toggle costs nothing extra at runtime (openRound's roll is a no-op on an
        // empty list either way, but this also keeps the Redis snapshot smaller for every other
        // raid boss that doesn't use this mechanic).
        windUpMoves: enemyMember.windUpEnabled ? (enemyMember.windUpMoves || []) : [],
        currentWindUp: null,
        // The map resolved just above — snapshotted field-by-field (flat, matching every other
        // admin-configured value's own snapshot style here) rather than nested, so
        // cmoonRaidRedisState.js's serializeRaid can't miss one the way a nested object might
        // silently drop a key on a shallow spread. Null/off-default fields on a raid with no
        // resolved map at all (shouldn't happen once the "No Effect" base map ships, but a
        // defensive fallback costs nothing).
        mapId: resolvedMap?.id || null,
        mapName: resolvedMap?.name || null,
        mapIsBaseMap: !!resolvedMap?.isBaseMap,
        mapBackgroundAnimation: resolvedMap?.backgroundAnimation || 'STATIC_COLOR',
        mapBackgroundColor: resolvedMap?.backgroundColor || '#000000',
        mapSpecialThresholdReduction: resolvedMap?.specialThresholdReduction || 0,
        mapPoisonAmount: resolvedMap?.poisonAmount || 0,
        mapPoisonIntervalRounds: resolvedMap?.poisonIntervalRounds || 0,
        mapPoisonAffectsPlayers: resolvedMap ? !!resolvedMap.poisonAffectsPlayers : true,
        mapPoisonAffectsEnemies: resolvedMap ? !!resolvedMap.poisonAffectsEnemies : true,
        mapHealAmount: resolvedMap?.healAmount || 0,
        mapHealIntervalRounds: resolvedMap?.healIntervalRounds || 0,
        mapHealAffectsPlayers: resolvedMap ? !!resolvedMap.healAffectsPlayers : true,
        mapHealAffectsEnemies: resolvedMap ? !!resolvedMap.healAffectsEnemies : true,
        mapFogOfWarEnabled: !!resolvedMap?.fogOfWarEnabled,
        // ── Raid "epic feel" toggles (see cmoonEnemyRaid.js's own header comment on all seven
        // mechanics, and CMoonEnemyMember's own raid* columns for each config's schema comment) —
        // every admin-tunable knob is snapshotted here, once, same "an admin edit mid-raid never
        // retroactively changes a raid already FORMING/IN_PROGRESS" discipline as every other
        // config value above. Runtime state (phasesFired, momentum/stagger counters, etc.) starts
        // fresh for every new raid — never carried over from a previous fight against this boss.
        raidPhasesEnabled: !!enemyMember.raidPhasesEnabled,
        raidPhaseAttackChanceStep: enemyMember.raidPhaseAttackChanceStep,
        raidPhaseBaseDamageStep: enemyMember.raidPhaseBaseDamageStep,
        raidPhaseStaggerRounds: enemyMember.raidPhaseStaggerRounds,
        raidPhaseStaggerDamageBonus: enemyMember.raidPhaseStaggerDamageBonus,
        phasesFired: [],
        phaseStaggerTurnsRemaining: 0,
        raidMomentumEnabled: !!enemyMember.raidMomentumEnabled,
        raidMomentumHitsToCharge: enemyMember.raidMomentumHitsToCharge,
        raidMomentumDamageBonus: enemyMember.raidMomentumDamageBonus,
        raidMomentumDurationRounds: enemyMember.raidMomentumDurationRounds,
        momentumHitsAccumulated: 0,
        momentumTurnsRemaining: 0,
        raidEnrageEnabled: !!enemyMember.raidEnrageEnabled,
        raidEnrageAfterRounds: enemyMember.raidEnrageAfterRounds,
        raidEnrageAttackChanceStep: enemyMember.raidEnrageAttackChanceStep,
        raidEnrageBaseDamageStep: enemyMember.raidEnrageBaseDamageStep,
        enrageTriggered: false,
        raidUltimateEnabled: !!enemyMember.raidUltimateEnabled,
        raidUltimateEveryRounds: enemyMember.raidUltimateEveryRounds,
        raidUltimateBaseDamage: enemyMember.raidUltimateBaseDamage,
        raidUltimateTelegraphRounds: enemyMember.raidUltimateTelegraphRounds,
        ultimateTelegraphActive: false,
        ultimateFiresThisRound: false,
        raidTeamComboEnabled: !!enemyMember.raidTeamComboEnabled,
        raidTeamComboMinHitters: enemyMember.raidTeamComboMinHitters,
        raidTeamComboBonusDamage: enemyMember.raidTeamComboBonusDamage,
        raidDamageBonus: enemyMember.raidDamageBonus || 0,
        raidMilestonesEnabled: !!enemyMember.raidMilestonesEnabled,
        milestonesFired: [],
      }
      addParticipant(raid, { userId: me.id, username: elig.user.username, isInitiator: true, maxHp: initiatorMaxHp, profile: initiatorProfile })
      raids.set(raidId, raid)

      try {
        // One transaction, not two independent creates: if the participant row failed after the
        // raid row alone succeeded, the raid would persist in Postgres as a permanent zero-
        // participant FORMING row with no way to ever resolve it.
        await db.$transaction([
          db.cMoonEnemyRaid.create({
            data: {
              id: raidId, enemyMemberId, cMoonId: cMoon.id, status: 'FORMING',
              enemyHpRemaining: enemyMember.maxHp, joinDeadlineAt: new Date(raid.joinDeadlineAt),
              isPrivate: raid.isPrivate, mapId: raid.mapId, difficultyTier: raid.difficultyTier,
            },
          }),
          db.cMoonEnemyRaidParticipant.create({
            data: { raidId, userId: me.id, hpRemaining: initiatorMaxHp, isInitiator: true, activeUserId: me.id },
          }),
          // Engagement signal for the INITIATOR's own RAID popup cooldown — see
          // User.lastCMoonRaidPopupAt's own schema comment on why this only stamps on an actual
          // "Start Raid!", never on a merely-offered-then-declined popup, and why it's a separate
          // field/cooldown from the solo one. Never written to CMoonEnemyPopupLog (the spawn-CAP
          // counter): raid bosses have always been exempt from that cap, only solo offers count
          // against it — this is the cooldown timestamp alone. A later JOINER's own cooldown is
          // untouched here — they never saw this particular offer; only the player who actually
          // rolled and acted on it gets stamped.
          db.user.update({ where: { id: me.id }, data: { lastCMoonRaidPopupAt: new Date() } }),
        ])
      } catch (err) {
        // Roll back the in-memory registration too — otherwise this raid lives on with no
        // matching database rows, gets swept into combat once joinDeadlineAt passes, and can
        // never resolve cleanly (resolveCMoonRaidOutcome's own participant update would fail).
        destroyRaid(raidId)
        throw err
      }

      socket.join(raidRoom(raidId))
      fireSync(raidId, raid)
      socket.emit(EV('created'), publicRaidView(raid))
      broadcastLobby()
      // Admin analytics only (offer -> start rate); fire-and-forget, never blocks the raid.
      markEnemyOfferAccepted(db, { userId: me.id, enemyMemberId })

      // Both the Discord call-to-arms and the site-wide in-app notification are skipped for a
      // PRIVATE raid (see CMoonEnemyRaid.isPrivate's own schema comment) — it only reaches other
      // players via its own URL, shared by whoever started it. Everything else (join, cross-cMoon
      // eligibility, rewards) is unchanged either way.
      if (!raid.isPrivate) {
        postRaidStartToBossThread(enemyMember, discordChannelId, { cMoonName: cMoon.name }).then(threadId => {
          // The raid may have already resolved and been destroyed by the time this round trip
          // finishes (one or two round-trip Discord calls, vs. a raid that can close in ~20s) —
          // only mutate/persist it if it's still the live instance for this id, never a stale one.
          if (threadId && raids.get(raidId) === raid) {
            raid.discordThreadId = threadId
            fireSync(raidId, raid)
          }
        }).catch(() => {})
        notifyRaidLobbyOpened(io, {
          initiatorUserId: me.id, initiatorUsername: elig.user.username, enemyMember, cMoonName: cMoon.name,
        }).catch(() => {})
      }
    } catch (err) {
      console.error('[cmoonraid:start] failed:', err)
      socket.emit(EV('error'), { message: 'Could not start a raid right now' })
    }
  })

  socket.on(EV('join'), async ({ raidId } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'FORMING') return socket.emit(EV('error'), { message: 'This raid is no longer accepting joins' })
    if (raid.participants.has(me.id)) {
      socket.join(raidRoom(raidId))
      return socket.emit(EV('created'), publicRaidView(raid))
    }
    if (raid.participants.size >= (raid.maxParticipants || MAX_PARTY_SIZE)) return socket.emit(EV('error'), { message: 'This raid is full' })

    // ── 1. Every eligibility check and lookup BEFORE taking a slot. Raids are listed site-wide in
    // the lobby now, so anyone can try any raid: an ineligible player (no cMoon, too few wins,
    // already fighting elsewhere) must never hold a slot, even briefly — a held slot turns real
    // players away as "full", or counts toward maxParticipants and starts combat early. ─────────
    let elig, profile, joinerMaxHp
    try {
      const enemyMember = await db.cMoonEnemyMember.findUnique({
        where: { id: raid.enemyMemberId }, include: { faction: true },
      })
      if (!enemyMember || !enemyMember.active || !enemyMember.faction.active) {
        return socket.emit(EV('error'), { message: 'That enemy is no longer available' })
      }
      elig = await loadEligibility({ userId: me.id, enemyMember })
      if (!elig.ok) return socket.emit(EV('error'), { message: elig.message })
      // No same-cMoon check: raids are cross-cMoon. The joiner fights for (and is credited to)
      // their OWN cMoon, snapshotted here.
      profile = await loadParticipantProfile(me.id, elig.user.cMoonId)
      if (!profile) return socket.emit(EV('error'), { message: 'Your cMoon could not be found' })
      joinerMaxHp = await getPlayerCombatMaxHp(me.id)
    } catch (err) {
      console.error('[cmoonraid:join] eligibility failed:', err)
      return socket.emit(EV('error'), { message: 'Could not join this raid' })
    }

    // ── 2. Re-check and reserve SYNCHRONOUSLY — the awaits above may have let the window close,
    // the party fill, the raid end, or this same player get into another raid (a double click,
    // a second tab). Everything from here to addParticipant runs in one uninterrupted tick, so
    // two concurrent joins for the last slot can't both pass. ─────────────────────────────────
    if (raids.get(raidId) !== raid || raid.status !== 'FORMING') {
      return socket.emit(EV('error'), { message: 'This raid is no longer accepting joins' })
    }
    if (raid.participants.has(me.id)) {
      socket.join(raidRoom(raidId))
      return socket.emit(EV('created'), publicRaidView(raid))
    }
    const otherRaidId = raidByUser.get(me.id)
    if (otherRaidId && otherRaidId !== raidId) return socket.emit(EV('error'), { message: 'You are already in a raid' })
    if (raid.participants.size >= (raid.maxParticipants || MAX_PARTY_SIZE)) return socket.emit(EV('error'), { message: 'This raid is full' })
    addParticipant(raid, { userId: me.id, username: elig.user.username, isInitiator: false, maxHp: joinerMaxHp, profile, pendingJoin: true })

    // ── 3. The one write. An upsert, not a plain create: a same-raid rejoin race (cmoonraid:leave
    // and this handler aren't mutually exclusive — Socket.IO dispatches each event's listener as
    // its own async task, so a leave followed immediately by a join for the SAME raid can still
    // have this run before that handler's own deleteMany has committed) would otherwise hit the
    // stale (raidId, userId) row and 409 as "already in a raid" even though the player just left.
    // The update branch only ever fires for that exact race (a genuine still-active OTHER raid
    // collides on activeUserId's own unique constraint instead, which still correctly P2002s
    // below). Only a DB failure (e.g. that activeUserId collision, or an active solo row the
    // in-memory maps didn't know about) can still turn this away, and the reservation is rolled
    // back then.
    try {
      await db.cMoonEnemyRaidParticipant.upsert({
        where: { raidId_userId: { raidId, userId: me.id } },
        create: { raidId, userId: me.id, hpRemaining: joinerMaxHp, isInitiator: false, activeUserId: me.id },
        update: { hpRemaining: joinerMaxHp, isInitiator: false, activeUserId: me.id, knockedOutAt: null, rewardsGranted: null, joinedAt: new Date() },
      })
    } catch (err) {
      releaseReservation(raid, me.id)
      if (err?.code === 'P2002') return socket.emit(EV('error'), { message: 'You are already in a raid' })
      console.error('[cmoonraid:join] failed:', err)
      return socket.emit(EV('error'), { message: 'Could not join this raid' })
    }

    // The raid can't resolve while still FORMING, but it can be torn down (every other member
    // left) during that write. Then the row just written would hold this player's active-raid
    // lock with nothing left to ever release it — release it now.
    if (raids.get(raidId) !== raid || raid.status === 'RESOLVED' || !raid.participants.has(me.id)) {
      releaseReservation(raid, me.id)
      await db.cMoonEnemyRaidParticipant.updateMany({ where: { raidId, userId: me.id }, data: { activeUserId: null } }).catch(() => {})
      return socket.emit(EV('error'), { message: 'This raid is no longer accepting joins' })
    }
    // (If the join window closed during the write, the reserved player is already in round 1 —
    // same as before cross-cMoon — and finishing the join is right.)
    raid.participants.get(me.id).pendingJoin = false
    socket.join(raidRoom(raidId))
    // A join changes the speed-vote denominator (one more current participant) — re-check in case
    // this join itself completes a unanimous vote.
    maybeApplySpeedVote(raid)
    // The party's last seat just filled — don't call startCombat synchronously here any more (see
    // raid.fullPartyGraceDeadlineAt's own comment at creation): snapshot the deadline instead and
    // let sweep() actually start the fight once it elapses, same polling-clock shape as every
    // other raid timer. raid.lastJoinerGraceMs of 0 (an admin turned the grace period off) starts
    // combat immediately, exactly as before this feature existed.
    const reachedFullParty = raid.participants.size >= (raid.maxParticipants || MAX_PARTY_SIZE) && raid.status === 'FORMING'
    if (reachedFullParty && raid.lastJoinerGraceMs > 0) {
      raid.fullPartyGraceDeadlineAt = Date.now() + raid.lastJoinerGraceMs
    }
    fireSync(raidId, raid)
    broadcast(io, raid, EV('participantJoined'))
    broadcastLobby()
    if (reachedFullParty && !(raid.lastJoinerGraceMs > 0)) startCombat(io, raid)
  })

  socket.on(EV('leave'), async ({ raidId }) => {
    const me = await resolveSocketUser(socket)
    if (!me) return
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'FORMING' || !raid.participants.has(me.id)) return
    const leavingParticipant = raid.participants.get(me.id)
    raid.participants.delete(me.id)
    raid.speedVotes.delete(me.id)
    raidByUser.delete(me.id)
    socket.leave(raidRoom(raidId))
    // Direct to the leaving socket only — it already left the room above, so the room-wide
    // participantLeft broadcast further down (for everyone ELSE still in the raid) would never
    // reach it anyway. Without this, the leaver's own client had nothing telling it to stop
    // showing a raid it just asked to leave (a pre-existing gap in this handler — it simply had
    // no UI entry point to leave from until this feature added one).
    socket.emit(EV('leftRaid'), { raidId })
    // Deleted outright, not just activeUserId-cleared: this raid is still FORMING (the guard
    // above guarantees combat never started for this participant), so there's no round history
    // or reward record on this row worth keeping. Leaving it behind — even with activeUserId
    // nulled — would still permanently violate @@unique([raidId, userId]) on any future rejoin
    // attempt for THIS exact raid. cmoonraid:join's own upsert (see its own comment) tolerates a
    // stale row surviving this delete for a moment on a tight leave-then-rejoin race, but this
    // delete is still the normal path — without it, every ordinary leave would permanently litter
    // this raid's own id with a dead row for no reason.
    await db.cMoonEnemyRaidParticipant.deleteMany({ where: { raidId, userId: me.id } }).catch(() => {})
    // The ORIGINAL raid starter leaving their OWN still-FORMING raid (the status check above
    // already guarantees combat never started) gets their pre-raid lastCMoonRaidPopupAt
    // restored — see raid.initiatorPreviousPopupCooldownAt's own comment at creation. A lobby
    // that took too long and never started shouldn't cost them their next popup's worth of
    // cooldown just for bailing out. Gated on originalInitiatorUserId, NOT leavingParticipant's
    // current isInitiator flag: a successor promoted below by an earlier leave never had their
    // own lastCMoonRaidPopupAt touched by this raid at all (only cmoonraid:start stamps it), so
    // restoring them to the ORIGINAL starter's unrelated snapshot would corrupt their own cooldown
    // instead of leaving it alone. Fire-and-forget, same stance every other non-critical write in
    // this handler takes — worst case the restore is lost on a crash, never the leave itself. A
    // later JOINER leaving has no such restore either way: this is specifically "undo MY OWN stamp
    // from starting this", not something every participant's leave triggers.
    if (me.id === raid.originalInitiatorUserId) {
      db.user.update({ where: { id: me.id }, data: { lastCMoonRaidPopupAt: raid.initiatorPreviousPopupCooldownAt } }).catch(() => {})
    }
    if (!raid.participants.size) { destroyRaid(raidId); return }
    // The CURRENT leader leaving (now possible via the UI, not just by never having started one)
    // must hand off leadership — otherwise no remaining participant has isInitiator:true and the
    // whole party silently loses Force start/Cancel raid/Keep lobby open for the rest of the join
    // window. Earliest joiner among those still here, same "who's been here longest" tiebreak a
    // fresh raid's own initiator naturally has.
    if (leavingParticipant?.isInitiator) {
      const successor = Array.from(raid.participants.values()).sort((a, b) => a.joinedAt - b.joinedAt)[0]
      successor.isInitiator = true
      // Both stale otherwise: the lobby list would keep naming the ORIGINAL leader long after
      // they've left (see buildRaidLobbyEntry's own raid.initiatorUsername read), and a vote the
      // successor cast back when they were a plain participant would still count toward
      // requiredSpeedVotes' 2/3-of-non-leaders threshold even though they're now exempt from
      // voting at all (they can just force-start).
      raid.initiatorUsername = successor.username
      raid.speedVotes.delete(successor.userId)
    }
    // A leave shrinks the speed-vote denominator too — re-check for the same reason as a join.
    maybeApplySpeedVote(raid)
    // A pending full-party grace countdown (see raid.fullPartyGraceDeadlineAt's own comment at
    // creation) no longer applies once the party isn't full any more — clear it right away rather
    // than waiting for sweep()'s own next tick to notice, so the client's "starting in Xs" UI
    // drops immediately instead of lagging up to SWEEP_INTERVAL_MS behind this leave.
    if (raid.fullPartyGraceDeadlineAt && raid.participants.size < (raid.maxParticipants || MAX_PARTY_SIZE)) {
      raid.fullPartyGraceDeadlineAt = null
    }
    fireSync(raidId, raid)
    broadcast(io, raid, EV('participantLeft'))
    broadcastLobby()
  })

  // ── Lobby controls (see maybeApplySpeedVote above and sweep's own leaderKeepOpen check) ──────
  // Initiator-only: pause/resume the join-window countdown. Turning it back OFF re-arms a FRESH
  // full window (the admin-configured default) rather than letting whatever time has silently
  // passed take effect instantly — a leader resuming the clock expects the full window back, not
  // an immediate close. That re-arm is capped at ONE use per raid (raid.keepOpenExtensionUsed) —
  // toggling keepOpen on then off used to reset the join timer to a brand new full window every
  // single time with no limit, letting a lobby stay open indefinitely. Turning keepOpen BACK ON
  // (pausing again) never counts against the cap — only the re-arm on the way back off does — so
  // a leader can still pause/resume freely, they just only get the fresh-window reset once.
  socket.on(EV('toggleKeepOpen'), async ({ raidId, keepOpen } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'FORMING') return socket.emit(EV('error'), { message: 'This raid is not open for joining' })
    const p = raid.participants.get(me.id)
    if (!p?.isInitiator) return socket.emit(EV('error'), { message: 'Only the raid leader can do that' })
    raid.leaderKeepOpen = !!keepOpen
    if (!raid.leaderKeepOpen) {
      if (!raid.keepOpenExtensionUsed) {
        raid.keepOpenExtensionUsed = true
        const config = await getGlobalConfig().catch(() => null)
        const seconds = Number.isInteger(config?.cMoonRaidJoinWindowSeconds) && config.cMoonRaidJoinWindowSeconds > 0
          ? config.cMoonRaidJoinWindowSeconds
          : JOIN_WINDOW_SECONDS
        raid.joinDeadlineAt = Date.now() + seconds * 1000
      } else if (raid.joinDeadlineAt <= Date.now()) {
        // The extension is already spent and the window has already elapsed while paused — give
        // just enough runway (the next sweep tick) for the join window to close normally instead
        // of it reading as already-expired the instant keepOpen comes off, which would otherwise
        // look like a bug rather than "your one extension is used up."
        raid.joinDeadlineAt = Date.now() + SWEEP_INTERVAL_MS
      }
    }
    fireSync(raidId, raid)
    broadcast(io, raid, EV('state'))
    broadcastLobby()
  })

  // Initiator-only: start combat immediately with whoever has joined so far (including just
  // themselves — the solo-queue entry point, see GlobalGameConfig.cMoonRaidSoloRewardMultiplierPercent
  // — unless raid.soloQueueEnabled is false, see below).
  socket.on(EV('forceStart'), async ({ raidId } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'FORMING') return socket.emit(EV('error'), { message: 'This raid is not open for joining' })
    const p = raid.participants.get(me.id)
    if (!p?.isInitiator) return socket.emit(EV('error'), { message: 'Only the raid leader can do that' })
    // Solo queueing disabled (GlobalGameConfig.cMoonRaidSoloQueueEnabled, snapshotted at creation
    // — see raid.soloQueueEnabled's own comment) means this raid may never start with just the
    // leader in it, whether via this explicit button or the join window simply expiring (see
    // sweep() below) — the leader needs at least one more player first.
    if (!raid.soloQueueEnabled && raid.participants.size < 2) {
      return socket.emit(EV('error'), { message: 'Solo raid queueing is disabled — you need at least one more player to start' })
    }
    startCombat(io, raid)
  })

  // Initiator-only, FORMING only: cancel the whole lobby, kicking out every other participant
  // too — unlike cmoonraid:leave (which only ever removes the caller), this is a leader action
  // that works even with other raiders already in it. No server-side time/headcount check, same
  // "unconditional leader power" stance as forceStart above — the 90s/<3-raiders condition the
  // client shows is purely a UX gate on when its OWN Cancel Raid button lights up (see that
  // button's own comment in cmoon-raid/[id].vue), never re-enforced here.
  socket.on(EV('cancelRaid'), async ({ raidId } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'FORMING') return socket.emit(EV('error'), { message: 'This raid can no longer be cancelled' })
    const p = raid.participants.get(me.id)
    if (!p?.isInitiator) return socket.emit(EV('error'), { message: 'Only the raid leader can do that' })
    const participantIds = Array.from(raid.participants.keys())
    // Broadcast BEFORE destroying — publicRaidView needs the live raid object, and every other
    // participant's own socket is still in the room at this point.
    broadcast(io, raid, EV('cancelled'), { message: 'The raid leader cancelled this raid.' })
    await db.cMoonEnemyRaidParticipant.updateMany({
      where: { raidId, userId: { in: participantIds } }, data: { activeUserId: null },
    }).catch(() => {})
    // Same cooldown restore a self-leave gives the ORIGINAL starter (see cmoonraid:leave's own
    // originalInitiatorUserId comment) — cancelling your own still-FORMING lobby shouldn't cost
    // you your next popup's worth of cooldown either. Gated the same way: the caller here is
    // definitionally the CURRENT leader (the isInitiator check above), but a promoted successor
    // calling this is not the same person this snapshot was ever taken from, and their own
    // lastCMoonRaidPopupAt was never touched by this raid at all.
    if (me.id === raid.originalInitiatorUserId) {
      db.user.update({ where: { id: me.id }, data: { lastCMoonRaidPopupAt: raid.initiatorPreviousPopupCooldownAt } }).catch(() => {})
    }
    destroyRaid(raidId)
  })

  // Any non-leader participant: vote to cut the join window down to 5 seconds. Re-votable
  // (idempotent — voting again while already counted is a no-op) but not revocable; resolves
  // automatically via maybeApplySpeedVote once a 2/3 majority of non-leader participants has
  // voted (requiredSpeedVotes), which itself requires at least 3 total raiders in the first place.
  socket.on(EV('voteSpeedUp'), async ({ raidId } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'FORMING' || !raid.participants.has(me.id)) {
      return socket.emit(EV('error'), { message: 'You are not in this raid' })
    }
    // Never trusted from a client, same stance the file's own eligibility checks take — the
    // vote button is hidden for the leader client-side, but requiredSpeedVotes' whole 2/3-of-
    // non-leaders math assumes the leader never appears in speedVotes at all. Without this guard
    // a direct cmoonraid:voteSpeedUp emit from the leader's own socket would count toward the
    // threshold anyway, letting them satisfy "2/3 of non-leaders" with fewer genuine non-leader
    // votes than that actually requires.
    if (raid.participants.get(me.id)?.isInitiator) {
      return socket.emit(EV('error'), { message: 'The raid leader cannot vote — use Start now instead' })
    }
    raid.speedVotes.add(me.id)
    maybeApplySpeedVote(raid)
    fireSync(raidId, raid)
    broadcast(io, raid, EV('state'))
    broadcastLobby()
  })

  // FORMING only, any participant — lets a player change (or set) which special attack they'll
  // fight THIS raid with while the lobby's still open. This is the only place that can retouch an
  // already-joined participant's p.specialAttack: loadParticipantProfile above only resolves it
  // once, at this player's own join/start moment, and the FORMING → IN_PROGRESS transition
  // (sweep/startCombat below) never re-snapshots it — so without this handler, a player who
  // changes their mind after joining would see their global Settings preference update
  // successfully (via setChosenSpecialAttack, same validation as choose-special-attack.post.js)
  // while this raid silently kept firing their OLD pick. The raid.status === 'FORMING' guard below
  // is what makes "only before, never during a battle" server-enforced rather than just a client-
  // side UI choice — once sweep() flips a raid to IN_PROGRESS, this handler refuses every request
  // for it, same as every other FORMING-only lobby control above.
  //
  // Takes an optional ack callback — unlike every other handler in this file, this one has a real
  // client-side optimistic update to confirm or roll back (see onChooseSpecialAttack in
  // pages/cmoon-raid/[id].vue). That page used to infer success/failure from the next change to
  // the raid-wide `lastError` ref, but `cmoonraid:error`/`kicked`/`cancelled` all funnel into that
  // SAME shared ref — any later, unrelated error in the raid (a rejected vote, an AFK-kick, the
  // raid itself getting cancelled) fired that stale one-shot watcher and silently reverted this
  // player's special-attack choice back to whatever it was before, even though this call itself
  // had already succeeded. An ack scoped to just this one request removes the ambiguity.
  socket.on(EV('setSpecialAttack'), async ({ raidId, specialAttackId } = {}, ack) => {
    const me = await resolveSocketUser(socket)
    if (!me) {
      socket.emit(EV('error'), { message: 'Not authenticated' })
      return typeof ack === 'function' && ack({ ok: false, message: 'Not authenticated' })
    }
    const id = specialAttackId ? String(specialAttackId) : null
    let chosen
    try {
      chosen = await setChosenSpecialAttack(me.id, id)
    } catch (err) {
      socket.emit(EV('error'), { message: err.message })
      return typeof ack === 'function' && ack({ ok: false, message: err.message })
    }
    // The global User.chosenSpecialAttackId default above is saved either way (it sticks for this
    // player's next fight even if this particular raid is gone/started) — only the in-memory
    // re-snapshot below is conditional on the raid still being joinable.
    const raid = raids.get(raidId)
    if (raid && raid.status === 'FORMING') {
      const p = raid.participants.get(me.id)
      if (p) {
        let fallback = null
        if (p.cMoonId) {
          const cMoon = await db.cMoon.findUnique({ where: { id: p.cMoonId }, select: { specialAttack: { select: SPECIAL_ATTACK_SELECT } } })
          fallback = cMoon?.specialAttack || null
        }
        p.specialAttack = pickEffectiveSpecialAttack(chosen, fallback)
        fireSync(raidId, raid)
        broadcast(io, raid, EV('state'))
      }
      // else: not joined yet — they'll get this pick fresh via loadParticipantProfile on join
    }
    if (typeof ack === 'function') ack({ ok: true })
  })

  // Lobby/live "quick chat" — fires one of the admin-configured CMoonQuickChatMessage lines to
  // everyone currently in this raid's room (see that model's own schema comment). No status
  // restriction (unlike setSpecialAttack above) — this is harmless chatter in FORMING OR
  // IN_PROGRESS alike, nothing it could do needs locking down once combat starts. Rate-limited
  // server-side via the shared quickChatCooldown tracker (2s/player) since a client could
  // otherwise emit this directly over the socket regardless of its own button's disabled state;
  // a request still inside the cooldown is silently dropped rather than erroring — the sender's
  // own client already disables the button for that window, so this only ever fires for a
  // bypassed/malicious client, which doesn't need an error echoed back to it.
  socket.on(EV('quickChat'), async ({ raidId, messageId } = {}) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (!raid || !raid.participants.has(me.id)) {
      return socket.emit(EV('error'), { message: 'You are not in this raid' })
    }
    const message = await db.cMoonQuickChatMessage.findUnique({
      where: { id: String(messageId || '') },
      select: { id: true, text: true, captainOnly: true, assignedCMoons: { select: { cMoonId: true } } },
    })
    if (!message) return socket.emit(EV('error'), { message: 'Unknown quick-chat message' })
    const senderCMoonId = participantCMoonId(raid, raid.participants.get(me.id))
    // A message restricted to specific cMoon(s) — see CMoonQuickChatMessage.assignedCMoons' own
    // schema comment — must never be sendable by someone outside that list, regardless of what
    // the client's own picker shows (the real gate is the list GET endpoint's own filter; this is
    // the same "never trust the client" backstop setSpecialAttack's status check above already
    // applies). An empty assignedCMoons means unrestricted, same convention everywhere else.
    if (message.assignedCMoons.length && !message.assignedCMoons.some(a => a.cMoonId === senderCMoonId)) {
      return socket.emit(EV('error'), { message: 'That quick-chat message is not available to your cMoon' })
    }
    // Same backstop for CMoonQuickChatMessage.captainOnly — must never be sendable by a
    // non-captain regardless of what the client's own picker shows. senderCMoonId is the
    // player's DISPLAY cMoon (participantCMoonId) — for a captain prestiging away from their
    // home team, this is still their home cMoon (see loadParticipantProfile), matching the
    // captaincy the CMoonCaptain row actually tracks.
    if (message.captainOnly) {
      const isCaptain = senderCMoonId
        ? !!(await db.cMoonCaptain.findUnique({ where: { cMoonId_userId: { cMoonId: senderCMoonId, userId: me.id } } }))
        : false
      if (!isCaptain) return socket.emit(EV('error'), { message: 'That quick-chat message is for captains only' })
    }
    // Checked AFTER validating messageId/cMoon/captaincy eligibility — a stale option (the admin
    // deleted or reassigned it after this player's list loaded) shouldn't burn their cooldown
    // window for a request that broadcasts nothing.
    if (!quickChatCooldown.tryConsume(me.id)) return
    io.local.to(raidRoom(raidId)).emit(EV('quickChat'), {
      id: randomUUID(), userId: me.id, username: me.username, text: message.text, at: Date.now(),
    })
  })

  socket.on(EV('getState'), async ({ raidId }) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    const raid = raids.get(raidId)
    if (raid) {
      if (raid.participants.has(me.id)) socket.join(raidRoom(raidId))
      return socket.emit(EV('state'), publicRaidView(raid))
    }
    // Not in memory — either it never existed or it already resolved; fall back to a read-only
    // view of the permanent record so a late notification click still shows something.
    const row = await db.cMoonEnemyRaid.findUnique({
      where: { id: raidId },
      include: {
        enemyMember: { include: { faction: true } },
        participants: { include: { user: { select: { username: true } } } },
        // The per-participant synthetic battle rows carry the cMoon each fighter was credited
        // to — the accurate team for a resolved cross-cMoon raid, even if they've switched since.
        battles: { select: { userId: true, cMoonId: true } },
      },
    })
    if (!row) return socket.emit(EV('error'), { message: 'Raid not found' })
    const teamByUser = new Map(row.battles.map(b => [b.userId, b.cMoonId]))
    const teamIds = [...new Set([...teamByUser.values()].filter(Boolean))]
    const teams = teamIds.length
      ? await db.cMoon.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true, color: true, avatarPath: true } })
      : []
    const teamById = new Map(teams.map(t => [t.id, t]))
    socket.emit(EV('state'), {
      id: row.id, enemyMemberId: row.enemyMemberId, cMoonId: row.cMoonId, status: row.status,
      enemyName: row.enemyMember.name, enemyImagePath: row.enemyMember.imagePath || null,
      enemySounds: resolveMemberSoundPaths(row.enemyMember, row.enemyMember.faction),
      battleMusicPath: row.enemyMember.faction?.battleMusicPath || null,
      enemyMaxHp: row.enemyMember.maxHp, enemyHpRemaining: row.enemyHpRemaining,
      roundNumber: row.roundNumber, joinDeadlineAt: row.joinDeadlineAt?.getTime() || null,
      roundDeadlineAt: null, outcome: row.outcome || null,
      participants: row.participants.map(p => ({
        userId: p.userId, username: p.user?.username || null, hpRemaining: p.hpRemaining,
        knockedOut: !!p.knockedOutAt, isInitiator: p.isInitiator, hasActed: false,
        rewardsGranted: p.rewardsGranted || null,
        // Rank isn't kept historically, so a resolved raid shows team colors only.
        cMoon: (() => {
          const t = teamById.get(teamByUser.get(p.userId))
          return t ? { id: t.id, name: t.name, color: t.color, avatarPath: t.avatarPath || null } : null
        })(),
        rank: null,
      })),
      // Same reasoning as publicRaidView's own battleReport field — only a RESOLVED row has a
      // meaningful roundLog to build one from. maxHp isn't kept historically here either (same
      // gap as `rank: null` just above), so the aggregator's own `?? null` fallback covers it.
      battleReport: row.outcome ? buildRaidBattleReport({
        roundLog: row.roundLog,
        participants: row.participants.map(p => ({
          userId: p.userId, username: p.user?.username || null, hpRemaining: p.hpRemaining,
          knockedOut: !!p.knockedOutAt, isInitiator: p.isInitiator,
        })),
        enemyName: row.enemyMember.name, enemyMaxHp: row.enemyMember.maxHp,
        enemyHpRemaining: row.enemyHpRemaining, outcome: row.outcome,
      }) : null,
    })
  })

  socket.on(EV('action'), async ({ raidId, action, roundNumber }) => {
    const me = await resolveSocketUser(socket)
    if (!me) return socket.emit(EV('error'), { message: 'Not authenticated' })
    if (!isValidPlayerSubmittedAction(action)) return socket.emit(EV('error'), { message: 'Invalid action' })
    const raid = raids.get(raidId)
    if (!raid || raid.status !== 'IN_PROGRESS') return socket.emit(EV('error'), { message: 'This raid is not in combat' })
    if (Number(roundNumber) !== raid.roundNumber) return socket.emit(EV('error'), { message: 'Stale round — reload this raid' })
    const p = raid.participants.get(me.id)
    if (!p) return socket.emit(EV('error'), { message: 'You are not in this raid' })
    if (p.knockedOutAt) return socket.emit(EV('error'), { message: 'You have been knocked out of this raid' })
    if (p.pendingAction) return // already locked in this round — a duplicate click is a no-op, not an error
    if (action === SPECIAL_ACTION) {
      if (!p.specialCharged) return socket.emit(EV('error'), { message: 'Your special attack is not charged yet' })
      if (!p.specialAttack) return socket.emit(EV('error'), { message: 'Your cMoon has no special attack assigned' })
      // The whole party can't act at all this round (see raid.partyParalyzedTurns's own shape
      // comment) — including firing an already-charged special, same guard the solo battle has
      // for its own paralyzed player. The charge itself is untouched so it's still there once
      // paralysis wears off. CLEANSE_SELF is exempt — its entire job is curing this paralysis,
      // so blocking it exactly while paralyzed would make it permanently unreachable.
      if (raid.partyParalyzedTurns > 0 && p.specialAttack?.effectType !== 'CLEANSE_SELF') {
        return socket.emit(EV('error'), { message: `Your party is paralyzed and can't act for ${raid.partyParalyzedTurns} more round(s)` })
      }
    }
    p.pendingAction = action
    fireSync(raid.id, raid)
    broadcast(io, raid, EV('participantActed'), { actedUserId: me.id })
    if (allActed(raid)) await closeRound(io, raid)
  })
}
