<template>
  <div class="admin-daily-streak bg-gray-50 text-xs">
    <div class="px-2 py-2 space-y-4">
      <div class="flex items-center justify-between flex-wrap gap-2">
        <h1 class="text-base font-semibold">Manage Daily Streak</h1>
      </div>
      <p class="text-gray-500">
        A player's streak grows by 1 every day they complete every one of their daily tasks (the
        checklist on the newsite home page), and resets to 0 the first day they miss one. Configure
        a reward for any streak-day milestone below — a day can carry more than one reward row
        (e.g. a pack AND points), and every row for that day grants together the moment a player's
        streak reaches it.
      </p>

      <p v-if="loadError" class="text-red-600">{{ loadError }}</p>

      <!-- ── Settings ───────────────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Settings</h2>

        <label class="flex items-center gap-2">
          <input type="checkbox" v-model="settings.dailyStreakRepeatEnabled" />
          <span class="text-xs font-medium">Repeat the schedule indefinitely</span>
        </label>
        <p class="text-[11px] text-gray-500">
          Off (default): once a streak passes the highest configured day below, it keeps counting
          but stops granting further rewards. On: the whole schedule repeats, using the highest
          configured day as the cycle length — e.g. with rewards at days 3, 5, 10 and 25, day 28
          grants the day-3 reward again, day 30 grants day 5 again, and so on.
        </p>

        <p v-if="settingsError" class="text-red-600">{{ settingsError }}</p>
        <button
          type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          :disabled="savingSettings" @click="saveSettings"
        >{{ savingSettings ? 'Saving…' : 'Save settings' }}</button>
      </div>

      <!-- ── Milestone rewards ──────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Milestone rewards</h2>

        <div v-if="rewardsByDay.length" class="space-y-2">
          <div v-for="group in rewardsByDay" :key="group.day" class="border rounded p-2 space-y-1">
            <p class="font-semibold text-[11px]">Day {{ group.day }}</p>
            <div v-for="r in group.rewards" :key="r.id" class="flex items-center gap-2 text-[11px] bg-gray-50 rounded px-2 py-1">
              <span class="flex-1 min-w-0 break-words">{{ rewardLabel(r) }}</span>
              <button type="button" class="text-red-600 hover:underline flex-shrink-0" :disabled="deletingRewardId === r.id" @click="removeReward(r)">
                {{ deletingRewardId === r.id ? 'Removing…' : 'Remove' }}
              </button>
            </div>
          </div>
        </div>
        <p v-else class="text-gray-500">No milestones configured yet.</p>

        <p v-if="rewardFormError" class="text-red-600">{{ rewardFormError }}</p>
        <div class="flex gap-2 flex-wrap items-end">
          <div class="w-24 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Day</label>
            <input v-model.number="rewardForm.day" type="number" min="1" max="3650" class="w-full border rounded px-2 py-1" />
          </div>
          <div class="w-36 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Reward type</label>
            <select v-model="rewardForm.rewardType" class="w-full border rounded px-2 py-1">
              <option value="CTOON">cToon</option>
              <option value="PACK">Pack</option>
              <option value="POINTS">Points</option>
              <option value="CMOON_POINTS">cMoon points</option>
            </select>
          </div>
          <div v-if="rewardForm.rewardType === 'CTOON' || rewardForm.rewardType === 'PACK'" class="w-20 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Qty (1-20)</label>
            <input v-model.number="rewardForm.amount" type="number" min="1" max="20" class="w-full border rounded px-2 py-1" />
          </div>
          <div v-else class="w-28 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Amount</label>
            <input v-model.number="rewardForm.amount" type="number" min="1" max="100000" class="w-full border rounded px-2 py-1" />
          </div>
        </div>

        <div v-if="rewardForm.rewardType === 'CTOON'">
          <label class="block text-[11px] font-medium mb-1">cToon</label>
          <input
            v-model="rewardCtoonSearch" class="w-full border rounded px-2 py-1"
            :placeholder="rewardForm.ctoonId ? rewardCtoonSelectedName : 'Type 3+ characters of a cToon'"
            autocapitalize="none" autocorrect="off" spellcheck="false"
          />
          <div v-if="rewardCtoonSuggestions.length" class="mt-1 border rounded divide-y bg-white max-h-32 overflow-y-auto">
            <button
              v-for="c in rewardCtoonSuggestions" :key="c.id" type="button"
              class="w-full text-left px-2 py-1 text-[11px] hover:bg-gray-100" @click="selectRewardCtoon(c)"
            >{{ c.name }}</button>
          </div>
        </div>
        <div v-else-if="rewardForm.rewardType === 'PACK'">
          <label class="block text-[11px] font-medium mb-1">Pack</label>
          <select v-model="rewardForm.packId" class="w-full border rounded px-2 py-1">
            <option value="">Select a pack…</option>
            <option v-for="p in packsCatalog" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>

        <button
          type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          :disabled="rewardSaving" @click="addReward"
        >{{ rewardSaving ? 'Adding…' : 'Add reward' }}</button>
      </div>

      <!-- ── Player streak ────────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Player streak</h2>
        <p class="text-gray-500">
          Look up one player's streak and set it to an exact number of days — e.g. to restore a
          streak lost to a bug or outage. Only the streak counter changes; the next nightly check
          still evaluates this player normally from there.
        </p>

        <div class="relative max-w-xs">
          <input
            v-model="playerQuery" type="text" autocomplete="off"
            placeholder="Type 3+ characters of a username…"
            class="w-full border rounded px-2 py-1"
            @focus="playerDropdownOpen = true"
          />
          <div
            v-if="playerDropdownOpen && (playerResults.length || playerSearching)"
            class="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto bg-white border rounded shadow-lg"
          >
            <div v-if="playerSearching" class="px-2 py-1.5 text-gray-400">Searching…</div>
            <button
              v-for="u in playerResults" :key="u.id" type="button"
              class="w-full text-left px-2 py-1.5 hover:bg-gray-50 border-b last:border-b-0"
              @click="pickPlayer(u)"
            >
              <span class="font-medium">{{ u.username }}</span>
              <span v-if="u.banned" class="ml-1 text-red-500">(banned)</span>
            </button>
          </div>
        </div>

        <div v-if="playerDetailLoading" class="text-gray-400">Loading…</div>
        <div v-else-if="playerDetail" class="rounded border border-blue-200 bg-blue-50 px-3 py-2 space-y-1">
          <div class="font-medium text-gray-800">{{ playerDetail.username }}</div>
          <div class="text-[11px] text-gray-600">
            Current streak: {{ playerDetail.dailyStreakCount }} day{{ playerDetail.dailyStreakCount === 1 ? '' : 's' }}
          </div>
          <div class="text-[11px] text-gray-600">Last settled: {{ playerDetail.dailyStreakLastBoundaryCdt || '—' }}</div>
          <div v-if="playerDetail.dailyStreakPendingBoundaryCdt" class="text-[11px] text-amber-600">
            Pending verdict for: {{ playerDetail.dailyStreakPendingBoundaryCdt }}
          </div>

          <div class="flex items-center gap-2 pt-1 flex-wrap">
            <label class="text-[11px] text-gray-600">Set streak to</label>
            <input v-model.number="playerTargetStreak" type="number" min="0" max="3650" step="1" class="w-24 border rounded px-2 py-1" />
            <span class="text-[11px] text-gray-500">day(s)</span>
            <button
              type="button"
              class="px-3 py-1 rounded-md font-medium bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
              :disabled="!canSetPlayerStreak || playerSetting" @click="submitSetPlayerStreak"
            >{{ playerSetting ? 'Setting…' : 'Set streak' }}</button>
          </div>
          <p v-if="playerSetError" class="text-red-600">{{ playerSetError }}</p>
          <p v-if="playerSetSuccess" class="text-emerald-600">{{ playerSetSuccess }}</p>
        </div>
      </div>

      <!-- ── Grant everyone streak credit ─────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Grant Everyone Streak Credit</h2>
        <p class="text-amber-700">
          ⚠ Credits every active, non-banned player with one streak day for the date below —
          exactly as if they'd completed every daily task that day, including any milestone
          reward that day lands on. Meant for a day the site was down or a bug broke everyone's
          streak. Running this twice for the same date only double-credits anyone who wasn't
          already settled for that exact day before the first run — check the result message
          below before re-running.
        </p>

        <div class="flex items-center gap-2 flex-wrap">
          <input v-model="grantDate" type="date" :max="todayStr" :min="minGrantDateStr" class="border rounded px-2 py-1" />
          <button
            type="button"
            class="px-3 py-1 rounded-md font-medium bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
            :disabled="!canGrantDay || grantPhase === 'working'" @click="startGrantDay"
          >Grant credit</button>
        </div>

        <div v-if="grantPhase === 'confirm'" class="rounded border border-amber-300 bg-amber-50 px-3 py-2 space-y-2">
          <p class="text-amber-800">
            This will credit every active, non-banned player with one streak day for {{ grantDate }}. Are you sure?
          </p>
          <div class="flex gap-2">
            <button type="button" class="px-3 py-1 rounded-md font-medium bg-amber-600 hover:bg-amber-700 text-white" @click="confirmGrantDay">Yes, grant credit</button>
            <button type="button" class="px-3 py-1 rounded-md font-medium bg-gray-200 hover:bg-gray-300" @click="grantPhase = 'idle'">Cancel</button>
          </div>
        </div>
        <p v-else-if="grantPhase === 'working'" class="text-gray-400">Granting…</p>
        <p v-if="grantError" class="text-red-600">{{ grantError }}</p>
        <p v-if="grantSuccess" class="text-emerald-600">{{ grantSuccess }}</p>
      </div>

      <!-- ── Recent streak changes ─────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Recent streak changes</h2>
        <p v-if="logError" class="text-red-600">{{ logError }}</p>
        <div v-if="logLoading" class="text-gray-400">Loading…</div>
        <div v-else-if="logRows.length" class="space-y-1 max-h-96 overflow-y-auto">
          <div v-for="row in logRows" :key="row.id" class="border rounded px-2 py-1.5 bg-gray-50">
            <div class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-[10px] text-gray-500">{{ row.createdAtCdt }}</span>
              <span class="font-medium">{{ row.user?.username || row.user?.discordTag || 'Unknown admin' }}</span>
              <span class="text-gray-500">· {{ row.key }}</span>
              <span v-if="row.targetUsername" class="text-gray-500">· target: {{ row.targetUsername }}</span>
            </div>
            <div class="text-gray-700 break-words">
              <span v-if="row.prevValue != null">{{ row.prevValue }} →</span> {{ row.newValue ?? '—' }}
            </div>
          </div>
        </div>
        <p v-else class="text-gray-500">No streak changes logged yet.</p>
        <button type="button" class="text-blue-600 hover:underline" @click="loadLog">Refresh</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref, computed, onMounted, onUnmounted, watch } from 'vue'

const loading = ref(false)
const loadError = ref('')

// ── Settings ──────────────────────────────────────────────────────────
const settings = reactive({ dailyStreakRepeatEnabled: false })
const savingSettings = ref(false)
const settingsError = ref('')

async function saveSettings() {
  settingsError.value = ''
  savingSettings.value = true
  try {
    const res = await $fetch('/api/admin/daily-streak-settings', { method: 'POST', body: { ...settings } })
    Object.assign(settings, res)
  } catch (e) {
    settingsError.value = e?.data?.statusMessage || 'Failed to save settings'
  } finally {
    savingSettings.value = false
  }
}

// ── Milestone rewards ───────────────────────────────────────────────────
const rewards = ref([])
const rewardsByDay = computed(() => {
  const byDay = new Map()
  for (const r of rewards.value) {
    if (!byDay.has(r.day)) byDay.set(r.day, [])
    byDay.get(r.day).push(r)
  }
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, dayRewards]) => ({ day, rewards: dayRewards }))
})

const ctoonsCatalog = ref([])
const packsCatalog = ref([])

const rewardSaving = ref(false)
const rewardFormError = ref('')
const deletingRewardId = ref('')
const rewardCtoonSearch = ref('')
const emptyRewardForm = () => ({ day: 1, rewardType: 'CTOON', ctoonId: '', packId: '', amount: 1 })
const rewardForm = reactive(emptyRewardForm())

function resetRewardForm() {
  rewardFormError.value = ''
  rewardCtoonSearch.value = ''
  Object.assign(rewardForm, emptyRewardForm())
}

const rewardCtoonSelectedName = computed(() => ctoonsCatalog.value.find(c => c.id === rewardForm.ctoonId)?.name || '')
const rewardCtoonSuggestions = computed(() => {
  const v = rewardCtoonSearch.value.trim().toLowerCase()
  if (v.length < 3) return []
  return ctoonsCatalog.value.filter(c => c.name?.toLowerCase().includes(v)).slice(0, 20)
})
function selectRewardCtoon(c) {
  rewardForm.ctoonId = c.id
  rewardCtoonSearch.value = c.name
}

function rewardLabel(r) {
  if (r.rewardType === 'CTOON') return `${r.ctoon?.name || 'Unknown cToon'} x${r.amount}`
  if (r.rewardType === 'PACK') return `${r.pack?.name || 'Unknown pack'} x${r.amount}`
  if (r.rewardType === 'CMOON_POINTS') return `${r.amount} cMoon points`
  return `${r.amount} points`
}

async function loadRewards() {
  const res = await $fetch('/api/admin/daily-streak-rewards')
  rewards.value = res?.rewards || []
}

async function addReward() {
  rewardFormError.value = ''
  const day = Math.trunc(Number(rewardForm.day))
  if (!Number.isInteger(day) || day < 1 || day > 3650) {
    rewardFormError.value = 'Day must be between 1 and 3650.'
    return
  }
  const isCopyType = rewardForm.rewardType === 'CTOON' || rewardForm.rewardType === 'PACK'
  const amountMax = isCopyType ? 20 : 100000
  const amount = Math.trunc(Number(rewardForm.amount))
  if (!Number.isInteger(amount) || amount < 1 || amount > amountMax) {
    rewardFormError.value = `Amount must be between 1 and ${amountMax}.`
    return
  }
  const body = { day, rewardType: rewardForm.rewardType, amount }
  if (rewardForm.rewardType === 'CTOON') {
    if (!rewardForm.ctoonId) { rewardFormError.value = 'Pick a cToon.'; return }
    body.ctoonId = rewardForm.ctoonId
  } else if (rewardForm.rewardType === 'PACK') {
    if (!rewardForm.packId) { rewardFormError.value = 'Pick a pack.'; return }
    body.packId = rewardForm.packId
  }

  rewardSaving.value = true
  try {
    await $fetch('/api/admin/daily-streak-rewards', { method: 'POST', body })
    resetRewardForm()
    await loadRewards()
  } catch (e) {
    rewardFormError.value = e?.data?.statusMessage || 'Failed to add reward'
  } finally {
    rewardSaving.value = false
  }
}

async function removeReward(r) {
  if (!confirm('Remove this reward row?')) return
  deletingRewardId.value = r.id
  try {
    await $fetch(`/api/admin/daily-streak-rewards/${r.id}`, { method: 'DELETE' })
    await loadRewards()
  } catch (e) {
    rewardFormError.value = e?.data?.statusMessage || 'Failed to remove reward'
  } finally {
    deletingRewardId.value = ''
  }
}

// ── Player streak: search + lookup + set (mirrors AdminManageUserHp.vue's own
// debounced/abortable search + per-request-token detail pattern) ──────────────────────────────
const playerQuery = ref('')
const playerResults = ref([])
const playerSearching = ref(false)
const playerDropdownOpen = ref(false)

let playerSearchTimer = null
let playerSearchAbort = null
let playerSearchToken = 0
let suppressNextPlayerQuerySearch = false

watch(playerQuery, (q) => {
  if (suppressNextPlayerQuerySearch) {
    suppressNextPlayerQuerySearch = false
    return
  }
  const trimmed = q.trim()
  if (playerSearchTimer) clearTimeout(playerSearchTimer)
  if (trimmed.length < 3) {
    playerResults.value = []
    playerSearching.value = false
    if (playerSearchAbort) playerSearchAbort.abort()
    return
  }
  playerSearching.value = true
  playerSearchTimer = setTimeout(() => runPlayerSearch(trimmed), 250)
})

async function runPlayerSearch(q) {
  if (playerSearchAbort) playerSearchAbort.abort()
  const abort = new AbortController()
  playerSearchAbort = abort
  const token = ++playerSearchToken
  try {
    const res = await $fetch('/api/admin/users/search', { params: { q }, signal: abort.signal })
    if (token !== playerSearchToken) return
    playerResults.value = res?.users || []
  } catch (e) {
    if (token !== playerSearchToken) return
    playerResults.value = []
  } finally {
    if (token === playerSearchToken) playerSearching.value = false
  }
}

const playerDetail = ref(null)
const playerDetailLoading = ref(false)
const playerTargetStreak = ref(null)
const playerSetting = ref(false)
const playerSetError = ref('')
const playerSetSuccess = ref('')
let playerDetailToken = 0

async function pickPlayer(u) {
  playerDropdownOpen.value = false
  playerResults.value = []
  suppressNextPlayerQuerySearch = true
  playerQuery.value = u.username
  playerSetError.value = ''
  playerSetSuccess.value = ''
  playerDetail.value = null
  playerDetailLoading.value = true
  const token = ++playerDetailToken
  try {
    const res = await $fetch('/api/admin/daily-streak-player', { params: { userId: u.id } })
    if (token === playerDetailToken) {
      playerDetail.value = res
      playerTargetStreak.value = res?.dailyStreakCount ?? 0
    }
  } catch (e) {
    if (token === playerDetailToken) playerSetError.value = e?.data?.statusMessage || 'Failed to load player streak'
  } finally {
    if (token === playerDetailToken) playerDetailLoading.value = false
  }
}

const canSetPlayerStreak = computed(() =>
  !!playerDetail.value && Number.isInteger(playerTargetStreak.value) && playerTargetStreak.value >= 0 && playerTargetStreak.value <= 3650
)

async function submitSetPlayerStreak() {
  if (!canSetPlayerStreak.value) return
  playerSetting.value = true
  playerSetError.value = ''
  playerSetSuccess.value = ''
  const token = playerDetailToken
  const userId = playerDetail.value.id
  try {
    const res = await $fetch('/api/admin/daily-streak-player', {
      method: 'POST',
      body: { userId, streakCount: playerTargetStreak.value },
    })
    if (token !== playerDetailToken) return
    playerDetail.value = { ...playerDetail.value, dailyStreakCount: res.dailyStreakCount }
    playerSetSuccess.value = `Streak set to ${res.dailyStreakCount} day${res.dailyStreakCount === 1 ? '' : 's'}.`
    await loadLog()
  } catch (e) {
    if (token !== playerDetailToken) return
    playerSetError.value = e?.data?.statusMessage || 'Failed to set streak'
  } finally {
    playerSetting.value = false
  }
}

// ── Grant everyone streak credit ────────────────────────────────────────────────────────────
function chicagoTodayStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }) // en-CA => YYYY-MM-DD
}
// Pure calendar-day arithmetic on the Y/M/D parts via a UTC-anchored Date, deliberately not
// `new Date(`${todayStr}T12:00:00`)` — that string has no zone, so the JS Date it produces is in
// the BROWSER's local zone, not Chicago's, and in a far-enough-ahead zone (e.g. UTC+14) noon
// local can land on the previous UTC calendar day once re-read via toISOString(), shifting this
// bound off by one. Working entirely in UTC sidesteps the browser's zone altogether.
function chicagoMinDateStr(todayStr) {
  const [y, m, d] = todayStr.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  utc.setUTCDate(utc.getUTCDate() - 30)
  return utc.toISOString().slice(0, 10)
}

// Recomputed on `nowTick` (bumped on mount and whenever the tab regains focus/visibility), not
// frozen once at script-setup time — otherwise an admin who leaves this page open across a
// Chicago midnight rollover would keep seeing yesterday's bounds (can't pick the new "today",
// oldest selectable day also off by one) until a full reload. The server independently validates
// with a fresh clock on every request regardless, so this only affects the client-side bound
// display/guard, never correctness.
const nowTick = ref(0)
const todayStr = computed(() => { void nowTick.value; return chicagoTodayStr() })
const minGrantDateStr = computed(() => { void nowTick.value; return chicagoMinDateStr(todayStr.value) })

const grantDate = ref(todayStr.value)
const grantPhase = ref('idle') // idle | confirm | working
const grantError = ref('')
const grantSuccess = ref('')

const canGrantDay = computed(() => !!grantDate.value && grantDate.value >= minGrantDateStr.value && grantDate.value <= todayStr.value)

function startGrantDay() {
  if (!canGrantDay.value) return
  grantError.value = ''
  grantSuccess.value = ''
  grantPhase.value = 'confirm'
}

async function confirmGrantDay() {
  grantPhase.value = 'working'
  grantError.value = ''
  try {
    const res = await $fetch('/api/admin/daily-streak-grant-day', {
      method: 'POST',
      body: { date: grantDate.value },
    })
    grantSuccess.value = `Credited ${res.credited} of ${res.eligible} eligible account${res.eligible === 1 ? '' : 's'}; ${res.skipped} already settled for that day.`
    await loadLog()
  } catch (e) {
    grantError.value = e?.data?.statusMessage || 'Failed to grant streak credit'
  } finally {
    grantPhase.value = 'idle'
  }
}

// ── Recent streak changes ───────────────────────────────────────────────────────────────────
const logRows = ref([])
const logLoading = ref(false)
const logError = ref('')

async function loadLog() {
  logLoading.value = true
  logError.value = ''
  try {
    const res = await $fetch('/api/admin/daily-streak-changes', { params: { limit: 100 } })
    logRows.value = res || []
  } catch (e) {
    logError.value = e?.data?.statusMessage || 'Failed to load streak change log'
    logRows.value = []
  } finally {
    logLoading.value = false
  }
}

// ── Load ───────────────────────────────────────────────────────────────
async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [settingsData, ctoonsData, packsData] = await Promise.all([
      $fetch('/api/admin/daily-streak-settings'),
      $fetch('/api/admin/list-ctoons'),
      $fetch('/api/admin/packs', { query: { limit: 200 } }),
    ])
    Object.assign(settings, settingsData)
    ctoonsCatalog.value = ctoonsData || []
    packsCatalog.value = packsData?.items || []
    await loadRewards()
    await loadLog()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to load Daily Streak settings'
  } finally {
    loading.value = false
  }
}

function bumpNowTick() { nowTick.value++ }

onMounted(() => {
  load()
  document.addEventListener('visibilitychange', bumpNowTick)
})
onUnmounted(() => {
  document.removeEventListener('visibilitychange', bumpNowTick)
})
</script>
