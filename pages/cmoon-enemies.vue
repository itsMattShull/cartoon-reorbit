<template>
  <div class="enroster">
    <h1 class="enroster-title">Enemy Roster</h1>
    <p class="enroster-subtitle">
      Every faction cMoon Enemy Battles has to offer — locked members stay hidden until you've
      beaten enough of them to unlock the next tier.
    </p>

    <p v-if="loadError" class="enroster-error">{{ loadError }}</p>

    <template v-else-if="!loading">
      <!-- Personal summary — every number here is already returned by the same request that
           loads the roster below, nothing extra fetched for this. -->
      <div class="enroster-stats-strip">
        <div class="enroster-stat"><span class="enroster-stat-value">{{ personalWinCount }}</span><span class="enroster-stat-label">Wins</span></div>
        <div class="enroster-stat"><span class="enroster-stat-value">{{ personalLossCount }}</span><span class="enroster-stat-label">Losses</span></div>
        <!-- A fully independent count from the two above — a raid win credits every participant
             for one shared kill, so it's never folded into your own personal Wins/Losses tally. -->
        <div class="enroster-stat"><span class="enroster-stat-value">{{ personalRaidWinCount }}</span><span class="enroster-stat-label">Raid Wins</span></div>
        <div class="enroster-stat"><span class="enroster-stat-value">{{ personalRaidLossCount }}</span><span class="enroster-stat-label">Raid Losses</span></div>
        <div v-if="favoriteEnemy" class="enroster-stat">
          <span class="enroster-stat-value">{{ favoriteEnemy.wins }}x</span>
          <span class="enroster-stat-label">vs. {{ favoriteEnemy.name }}</span>
        </div>
      </div>

      <!-- Recently-defeated community bosses, server-wide — a small "hype feed" off the same
           permanent battle log the admin page reads, not anything tracked live. -->
      <div v-if="recentCommunityKills.length" class="enroster-ticker">
        <span class="enroster-ticker-label">Recently defeated:</span>
        <span v-for="(k, i) in recentCommunityKills" :key="i" class="enroster-ticker-item">
          <strong>{{ k.enemyName }}</strong> by {{ k.username }}<span v-if="i < recentCommunityKills.length - 1">, </span>
        </span>
      </div>

      <div v-for="f in factions" :key="f.id" class="enroster-faction">
        <div class="enroster-faction-header">
          <img v-if="f.bannerImagePath" :src="f.bannerImagePath" alt="" class="enroster-faction-banner" />
          <div>
            <h2 class="enroster-faction-name">{{ f.name }}</h2>
            <p v-if="f.description" class="enroster-faction-desc">{{ f.description }}</p>
          </div>
        </div>

        <div class="enroster-grid">
          <div v-for="m in f.members" :key="m.id" class="enroster-card" :class="{ 'enroster-card-locked': m.locked }">
            <template v-if="m.locked">
              <div class="enroster-portrait enroster-portrait-locked">
                <span class="enroster-lock-icon" aria-hidden="true">🔒</span>
              </div>
              <span class="enroster-name enroster-name-locked">???</span>
              <span v-if="m.rank" class="enroster-rank-badge" :class="'enroster-rank-' + m.rank">{{ RANK_LABELS[m.rank] }}</span>
              <p class="enroster-unlock-req">{{ m.unlockRequirement }}</p>
            </template>
            <template v-else>
              <button
                type="button"
                class="enroster-portrait enroster-portrait-clickable"
                :aria-label="`View possible drops for ${m.name}`"
                @click="openDrops(m)"
              >
                <img v-if="m.imagePath" :src="m.imagePath" alt="" />
                <span v-else class="enroster-no-art">No art</span>
                <span v-if="m.defeated" class="enroster-defeated-badge" title="Defeated">✔</span>
                <span v-if="m.isRaidBoss" class="enroster-raid-badge" title="Raid boss">⚔</span>
                <span class="enroster-info-badge" title="View possible drops">i</span>
              </button>
              <span class="enroster-name">{{ m.name }}</span>
              <span v-if="m.rank" class="enroster-rank-badge" :class="'enroster-rank-' + m.rank">{{ RANK_LABELS[m.rank] }}</span>
              <p class="enroster-stats">{{ m.maxHp }} HP · +{{ m.cMoonPointsReward }} pts</p>
              <p v-if="tallyLine(m)" class="enroster-tally">{{ tallyLine(m) }}</p>
              <p v-if="isNearlyDefeated(m)" class="enroster-enrage-tag">⚡ Nearly defeated!</p>
              <p v-if="respawnText(m)" class="enroster-respawn-tag">⏳ {{ respawnText(m) }}</p>
            </template>
          </div>
        </div>
      </div>

      <p v-if="!factions.length" class="enroster-empty">No enemies have been set up yet — check back soon.</p>
    </template>

    <CMoonEnemyDropsModal
      v-if="dropsMemberId"
      :member-id="dropsMemberId"
      @close="dropsMemberId = ''"
    />
  </div>
</template>

<script setup>
import CMoonEnemyDropsModal from '@/components/newsite/CMoonEnemyDropsModal.vue'

definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  title: 'Enemy Roster',
  description: 'Browse every faction and enemy in cMoon Enemy Battles.',
  mainContentScrollY: true,
})

// Mirrors components/CMoonBattlePopupHost.vue's own RANK_LABELS — same client-duplication
// reasoning that component's own copy already follows (no shared import path between pages and
// that component).
const RANK_LABELS = { GOON: 'Goon', ENFORCER: 'Enforcer', UNDERBOSS: 'Underboss', FINAL_BOSS: 'Final Boss' }

const factions = ref([])
const loading = ref(true)
const loadError = ref('')
const personalWinCount = ref(0)
const personalLossCount = ref(0)
const personalRaidWinCount = ref(0)
const personalRaidLossCount = ref(0)
const favoriteEnemy = ref(null)
const recentCommunityKills = ref([])
const dropsMemberId = ref('')

function openDrops(m) {
  dropsMemberId.value = m.id
}

// "Defeated Nx · Lost Nx · Captured Nx" — replaces the old defeated-only tally, same per-member
// counts for a raid boss as any other member (see enemies.get.js's own comment on why those
// tallies are never raidId-filtered). Omits any count that's still 0 rather than showing "0x".
function tallyLine(m) {
  const parts = []
  if (m.timesDefeated > 0) parts.push(`Defeated ${m.timesDefeated}x`)
  if (m.timesLost > 0) parts.push(`Lost ${m.timesLost}x`)
  if (m.timesCaptured > 0) parts.push(`Captured ${m.timesCaptured}x`)
  return parts.join(' · ')
}

const { data, error } = await useFetch('/api/cmoon/enemies')
if (error.value) {
  loadError.value = 'Could not load the enemy roster right now.'
} else {
  factions.value = data.value?.factions || []
  personalWinCount.value = data.value?.personalWinCount || 0
  personalLossCount.value = data.value?.personalLossCount || 0
  personalRaidWinCount.value = data.value?.personalRaidWinCount || 0
  personalRaidLossCount.value = data.value?.personalRaidLossCount || 0
  favoriteEnemy.value = data.value?.favoriteEnemy || null
  recentCommunityKills.value = data.value?.recentCommunityKills || []
}
loading.value = false

// A SHARED_POOL community boss reads as "nearly defeated" below 25% of its own currentHp/maxHp —
// same threshold the battle popup's own bossEnrageText uses (see CMoonBattlePopupHost.vue), just
// read off currentHp (added to this endpoint's response for exactly this) instead of that OFFER
// screen's own enemy.hp. Never true once `defeated` is already set (nothing left to be "nearly"
// about), and never true for a PER_PLAYER member (currentHp is always null for those — see
// server/api/cmoon/enemies.get.js's own comment on why).
function isNearlyDefeated(m) {
  if (m.defeated || m.currentHp == null || m.currentHp <= 0) return false
  return (m.currentHp / m.maxHp) <= 0.25
}

// Live "Respawns in …" countdown for a raid boss sitting out a timed cooldown (m.raidRespawnAt —
// see server/api/cmoon/enemies.get.js's own comment on when that's set) so players can see why a
// raid boss isn't up instead of only finding out when they try to start/join it. `now` ticks every
// second, same live-clock pattern CMoonRaidLobbyModal.vue's own secondsLeft() already uses.
const now = ref(Date.now())
let nowTimer = null
onMounted(() => { nowTimer = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => { if (nowTimer) clearInterval(nowTimer) })

function respawnText(m) {
  if (!m.raidRespawnAt) return ''
  const msLeft = new Date(m.raidRespawnAt).getTime() - now.value
  if (msLeft <= 0) return ''
  const totalSeconds = Math.ceil(msLeft / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const span = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes}m` : minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`
  return `Respawns in ${span}`
}
</script>

<style scoped>
.enroster {
  width: 100%;
  max-width: var(--main-content-width, 900px);
  min-width: 0;
  margin: 0 auto;
  padding: 16px;
  box-sizing: border-box;
  color: #fff;
}

.enroster-title { font-size: 1.6rem; font-weight: 800; margin: 0 0 4px; }
.enroster-subtitle { font-size: 0.9rem; color: rgba(255, 255, 255, 0.65); margin: 0 0 20px; }
.enroster-error, .enroster-empty { font-size: 0.9rem; color: rgba(255, 255, 255, 0.65); }

.enroster-stats-strip {
  display: flex;
  gap: 18px;
  margin-bottom: 14px;
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
}
.enroster-stat { display: flex; flex-direction: column; }
.enroster-stat-value { font-size: 1.15rem; font-weight: 800; }
.enroster-stat-label { font-size: 0.68rem; color: rgba(255, 255, 255, 0.55); white-space: nowrap; }

.enroster-ticker {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 20px;
  padding: 6px 10px;
  background: rgba(74, 222, 128, 0.06);
  border: 1px solid rgba(74, 222, 128, 0.15);
  border-radius: 8px;
}
.enroster-ticker-label { font-weight: 700; color: #4ade80; margin-right: 6px; }
.enroster-ticker-item strong { color: #fff; }

.enroster-faction { margin-bottom: 28px; }
.enroster-faction-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.enroster-faction-banner {
  width: 48px;
  height: 48px;
  object-fit: cover;
  border-radius: 8px;
  flex-shrink: 0;
}
.enroster-faction-name { font-size: 1.1rem; font-weight: 700; margin: 0; }
.enroster-faction-desc { font-size: 0.8rem; color: rgba(255, 255, 255, 0.6); margin: 2px 0 0; }

.enroster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 10px;
}

.enroster-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 10px;
  padding: 10px 8px;
}
.enroster-card-locked { background: rgba(255, 255, 255, 0.03); border-color: rgba(255, 255, 255, 0.08); }

.enroster-portrait {
  position: relative;
  width: 64px;
  height: 64px;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 6px;
}
.enroster-portrait img { width: 100%; height: 100%; object-fit: contain; }
.enroster-no-art { font-size: 9px; color: rgba(255, 255, 255, 0.4); }
.enroster-portrait-locked { background: rgba(0, 0, 0, 0.45); }
.enroster-lock-icon { font-size: 22px; filter: grayscale(1) brightness(0.7); }

/* The unlocked portrait is a real <button> (view-drops affordance) rather than a <div> — reset
   the native button chrome back to look exactly like the plain portrait it replaces. */
.enroster-portrait-clickable {
  border: none;
  padding: 0;
  margin: 0;
  font: inherit;
  cursor: pointer;
}
.enroster-portrait-clickable:hover,
.enroster-portrait-clickable:focus-visible {
  outline: 2px solid rgba(255, 255, 255, 0.5);
  outline-offset: 1px;
}
.enroster-info-badge {
  position: absolute;
  bottom: 2px;
  left: 2px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.5);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  font-style: italic;
  font-family: Georgia, 'Times New Roman', serif;
  display: flex;
  align-items: center;
  justify-content: center;
}

.enroster-defeated-badge {
  position: absolute;
  bottom: 2px;
  right: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #16a34a;
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
}
.enroster-raid-badge {
  position: absolute;
  top: 2px;
  left: 2px;
  font-size: 11px;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 4px;
  padding: 1px 3px;
}

.enroster-name { font-size: 0.82rem; font-weight: 700; word-break: break-word; }
.enroster-name-locked { color: rgba(255, 255, 255, 0.45); font-style: italic; }

.enroster-rank-badge {
  display: inline-block;
  margin-top: 4px;
  padding: 1px 7px;
  border-radius: 10px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.03em;
}
/* Same per-rank colors as components/CMoonBattlePopupHost.vue's cbp-rank-* badges — kept in sync
   so a member's tier reads identically wherever it shows up. */
.enroster-rank-GOON { background: rgba(255, 255, 255, 0.15); color: rgba(255, 255, 255, 0.85); }
.enroster-rank-ENFORCER { background: #1d4ed8; color: #dbeafe; }
.enroster-rank-UNDERBOSS { background: #7e22ce; color: #f3e8ff; }
.enroster-rank-FINAL_BOSS { background: #b91c1c; color: #fee2e2; }

.enroster-stats, .enroster-tally, .enroster-unlock-req {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.55);
  margin: 4px 0 0;
}
.enroster-tally { color: #4ade80; font-weight: 600; }
.enroster-unlock-req { color: rgba(255, 255, 255, 0.4); font-style: italic; }
/* Shared-pool "nearly defeated" tag — see isNearlyDefeated above. Same urgent-red family as the
   battle popup's own .cbp-boss-enrage banner, just sized to fit this page's smaller card. */
.enroster-enrage-tag { color: #fca5a5; font-weight: 700; }
/* Raid-boss respawn countdown — a cooler, calmer tone than the urgent enrage tag above since this
   is informational ("come back later"), not a call to act right now. */
.enroster-respawn-tag { color: #93c5fd; font-weight: 600; font-size: 0.7rem; margin: 4px 0 0; }
</style>
