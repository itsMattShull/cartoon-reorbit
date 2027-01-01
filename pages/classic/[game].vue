<template>
  <div ref="wrap" class="classic-wrap">
    <div class="classic-bar">
      <NuxtLink to="/games" class="classic-back">← Games</NuxtLink>
      <h1 class="classic-title">{{ info.label }}</h1>
      <span v-if="status?.enabled" class="classic-pool">
        Today's game points: <strong>{{ status.earnedToday }} / {{ status.dailyLimit }}</strong>
      </span>
    </div>

    <div v-if="!status" class="classic-message">
      <p v-if="loadFailed">Couldn't load the game. <button type="button" class="classic-retry" @click="refresh">Try again</button></p>
      <p v-else>Loading…</p>
    </div>

    <div v-else-if="!status.enabled" class="classic-message">
      <p>{{ info.label }} isn't available right now.</p>
      <NuxtLink to="/games" class="classic-back">Back to Games</NuxtLink>
    </div>

    <template v-else>
      <div v-if="status.milestones.length" class="classic-rewards">
        <span class="classic-rewards-label">Daily rewards:</span>
        <span
          v-for="m in status.milestones"
          :key="m.key"
          class="classic-chip"
          :class="{ 'classic-chip--done': m.claimed }"
        >
          {{ m.claimed ? '✓ ' : '' }}{{ m.label }} · {{ m.points }}
        </span>
      </div>
      <p v-if="info.note" class="classic-note">{{ info.note }}</p>

      <div class="classic-game">
        <p v-if="gameFailed" class="classic-message">
          <span>Couldn't start the game.</span>
          <button type="button" class="classic-retry" @click="retryGame">Try again</button>
        </p>
        <ClassicGame v-else :key="attempt" :slug="game.slug" @progress="onProgress" @failed="gameFailed = true" />
      </div>
    </template>

    <p v-if="toast" class="classic-toast" role="status">{{ toast }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { classicGameBySlug } from '@/utils/classicGames'
import { blockZoom } from '@/utils/blockZoom'
import ClassicGame from '@/components/newsite/ClassicGame.vue'

definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  showAdbar: true,
  showNav: true,
  showSidebar: false,
  showFooter: false,
  // Arrow keys and space drive some of these games, so the page must not scroll under them.
  fitHeight: true,
  ssr: false,
  validate: route => !!classicGameBySlug(route.params.game)
})

const route = useRoute()
const game = classicGameBySlug(route.params.game)

const NOTES = {
  'mini-golf': 'Points are paid for one-player rounds only.',
  'teen-titans-battle-blitz': 'Points are paid for fights against the computer, not for 2-player or online ones.'
}
const info = computed(() => ({ label: game.label, note: NOTES[game.slug] || '' }))

// These games are played by tapping fast, which must not zoom the page. Browsers that ignore this
// (iPhones) are handled by blockZoom and touch-action below. It goes back to normal on other pages.
useHead({
  title: game.label,
  meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no' }]
})

const api = `/api/game/classic/${game.slug}`
const wrap = ref(null)
const gameFailed = ref(false)
const attempt = ref(0)
const status = ref(null)
const loadFailed = ref(false)
const toast = ref('')

let run = null // { id: Promise<string|null>, tried: Set<key> }
let toastTimer = null
const retryTimers = new Set()

function showToast(text) {
  toast.value = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 4000)
}

async function refresh() {
  try {
    status.value = await $fetch(`${api}/status`)
    loadFailed.value = false
  } catch {
    loadFailed.value = true
  }
}

function startRun() {
  run = {
    tried: new Set(),
    id: $fetch(`${api}/start`, { method: 'POST' })
      .then(res => res.runId)
      .catch((err) => {
        showToast(err?.data?.statusMessage || 'Points are unavailable for this game right now.')
        return null
      })
  }
  refresh()
}

async function claim(current, key, strokes, attempt = 0) {
  const runId = await current.id
  if (!runId) return
  let res
  try {
    res = await $fetch(`${api}/claim`, { method: 'POST', body: { runId, milestone: key, strokes } })
  } catch (err) {
    showToast(err?.data?.statusMessage || 'Those points could not be saved.')
    return
  }

  // Reached sooner than the server allows: ask again once the minimum time has passed.
  if (res.status === 'too-soon') {
    if (attempt >= 2) return
    const timer = setTimeout(() => {
      retryTimers.delete(timer)
      claim(current, key, strokes, attempt + 1)
    }, res.retryInMs + 500)
    retryTimers.add(timer)
    return
  }

  if (res.status === 'daily-cap') {
    showToast("You've reached today's game points limit.")
    return
  }
  const milestone = status.value?.milestones?.find(m => m.key === key)
  if (milestone) milestone.claimed = true
  if (res.status === 'awarded') {
    if (status.value) status.value.earnedToday += res.points
    showToast(`+${res.points} points!`)
  }
}

// One claim per milestone per run; the server enforces once per day.
function reach(key, strokes) {
  const milestone = status.value?.milestones?.find(m => m.key === key)
  if (!run || !milestone || milestone.claimed || run.tried.has(key)) return
  run.tried.add(key)
  claim(run, key, strokes)
}

function retryGame() {
  gameFailed.value = false
  attempt.value++
}

function onProgress(data) {
  const milestones = status.value?.milestones || []

  if (data.type === 'run-start') {
    startRun()
  } else if (data.type === 'seconds') {
    for (const m of milestones) {
      if (m.seconds && data.seconds >= m.seconds) reach(m.key)
    }
  } else if (data.type === 'milestone') {
    reach(data.key, data.strokes)
    if (data.key === 'finish') {
      for (const m of milestones) {
        if (m.strokes && data.strokes <= m.strokes) reach(m.key, data.strokes)
      }
    }
  }
}

let allowZoom = null
onMounted(() => {
  allowZoom = blockZoom(wrap.value)
  refresh()
})

onBeforeUnmount(() => {
  allowZoom?.()
  clearTimeout(toastTimer)
  for (const timer of retryTimers) clearTimeout(timer)
})
</script>

<style scoped>
.classic-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 6px;
  box-sizing: border-box;
  color: #fff;
  /* Scrolling only: no double-tap or pinch zoom. */
  touch-action: pan-x pan-y;
}

.classic-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  flex-shrink: 0;
}

.classic-title {
  flex: 1;
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
}

.classic-back {
  color: #fff;
  font-weight: 700;
  font-size: 0.85rem;
}

.classic-pool,
.classic-note {
  margin: 0;
  font-size: 0.8rem;
}

.classic-rewards {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 0.75rem;
}

.classic-rewards-label {
  font-weight: 700;
}

.classic-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--OrbitDarkBlue);
}

.classic-chip--done {
  background: var(--OrbitGreen);
  color: #0b2a00;
}

/* The game fills this box; components/newsite/ClassicGame.vue lays itself out to its size. */
.classic-game {
  position: relative;
  flex: 1;
  min-height: 0;
  width: 100%;
}

.classic-game .classic-message {
  height: 100%;
  margin: 0;
}

.classic-message {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.classic-retry {
  text-decoration: underline;
}

.classic-toast {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  margin: 0;
  padding: 8px 18px;
  border-radius: 999px;
  background: var(--OrbitGreen);
  color: #0b2a00;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
}

@media (max-width: 768px) {
  /* The layout lets the page grow on mobile, so the game needs a height of its own. */
  .classic-wrap { height: auto; }
  .classic-game { flex: none; height: 75svh; }
  .classic-toast { white-space: normal; text-align: center; width: max-content; max-width: 90%; }
}

@media (max-width: 768px) and (orientation: portrait) {
  /* The game sets its own height here, so the notice goes above it to stay off its buttons. */
  .classic-game { height: auto; }
  .classic-toast { top: 6px; bottom: auto; }
}
</style>
