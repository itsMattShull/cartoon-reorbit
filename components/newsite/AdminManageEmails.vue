<template>
  <div class="admin-manage-emails bg-gray-50 text-xs">
    <div class="px-2 py-2 space-y-3">

      <div v-if="loadError" class="p-2 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">{{ loadError }}</div>
      <div v-else-if="loading" class="text-sm text-gray-500 py-6 text-center">Loading…</div>

      <template v-else-if="config">
        <!-- Sending status -->
        <div
          v-if="!config.smtp.configured"
          class="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-700"
        >
          <strong>Email isn't set up yet.</strong> Add <code class="font-mono">SMTP_USER</code> and
          <code class="font-mono">SMTP_PASS</code> (a Gmail App Password) to the server <code class="font-mono">.env</code>
          (see <code class="font-mono">.env.template</code>) and restart. Nothing is sent until then.
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <div class="bg-green-50 border border-green-200 rounded-md px-3 py-1.5 text-[11px]">
            <span class="text-gray-500">Sending from:</span>
            <span class="font-semibold ml-1">{{ config.smtp.from }}</span>
          </div>
          <div class="bg-blue-50 border border-blue-200 rounded-md px-3 py-1.5 text-[11px]">
            <span class="text-gray-500">Sent in the last 24h:</span>
            <span class="font-semibold ml-1 tabular-nums">{{ config.sentLast24h }} / {{ config.dailyLimit }}</span>
            <span class="text-gray-500 ml-1">(daily limit)</span>
          </div>
        </div>

        <!-- Total stats -->
        <section class="bg-white border rounded-lg shadow p-3">
          <h2 class="text-sm font-semibold mb-2">All emails</h2>
          <div v-if="stats" class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div class="p-3 bg-gray-50 border rounded-md text-center">
              <div class="text-2xl font-semibold tabular-nums">{{ stats.total.sent }}</div>
              <div class="text-[11px] text-gray-500">Emails sent</div>
            </div>
            <div class="p-3 bg-blue-50 border border-blue-200 rounded-md text-center">
              <div class="text-2xl font-semibold tabular-nums">{{ stats.total.opened }}</div>
              <div class="text-[11px] text-gray-500">Opened link <span v-if="stats.total.sent">· {{ pct(stats.total.opened, stats.total.sent) }}</span></div>
            </div>
            <div class="p-3 bg-green-50 border border-green-200 rounded-md text-center">
              <div class="text-2xl font-semibold tabular-nums">{{ stats.total.redeemed }}</div>
              <div class="text-[11px] text-gray-500">Redeemed code <span v-if="stats.total.sent">· {{ pct(stats.total.redeemed, stats.total.sent) }}</span></div>
            </div>
            <div class="p-3 bg-gray-50 border rounded-md text-center">
              <div class="text-2xl font-semibold tabular-nums" :class="stats.total.failed ? 'text-red-600' : ''">{{ stats.total.failed }}</div>
              <div class="text-[11px] text-gray-500">Failed<span v-if="stats.total.pending"> · {{ stats.total.pending }} waiting</span></div>
            </div>
          </div>
          <p class="mt-2 text-[11px] text-gray-500">
            Opened = followed a link in the email. Redeemed = redeemed that player's code after it was sent.
          </p>
        </section>

        <!-- One card per email -->
        <section
          v-for="c in config.campaigns"
          :key="c.type"
          class="bg-white border rounded-lg shadow p-3"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <h2 class="text-sm font-semibold">{{ c.label }}</h2>
              <p class="text-[11px] text-gray-500 mt-0.5">{{ c.blurb }}</p>
            </div>
            <span
              class="shrink-0 px-2 py-0.5 rounded text-[11px] font-medium"
              :class="c.enabled ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'"
            >{{ c.enabled ? 'On' : 'Off' }}</span>
          </div>

          <!-- This email's stats -->
          <div v-if="stats" class="mt-2 flex flex-wrap gap-1.5 text-[11px]">
            <span class="px-2 py-1 rounded bg-gray-50 border">Sent <strong class="tabular-nums">{{ stats.byType[c.type].sent }}</strong></span>
            <span class="px-2 py-1 rounded bg-blue-50 border border-blue-200">Opened <strong class="tabular-nums">{{ stats.byType[c.type].opened }}</strong><template v-if="stats.byType[c.type].sent"> · {{ pct(stats.byType[c.type].opened, stats.byType[c.type].sent) }}</template></span>
            <span class="px-2 py-1 rounded bg-green-50 border border-green-200">Redeemed <strong class="tabular-nums">{{ stats.byType[c.type].redeemed }}</strong><template v-if="stats.byType[c.type].sent"> · {{ pct(stats.byType[c.type].redeemed, stats.byType[c.type].sent) }}</template></span>
            <span v-if="c.discordCta" class="px-2 py-1 rounded bg-indigo-50 border border-indigo-200">Clicked Join Discord <strong class="tabular-nums">{{ stats.byType[c.type].discordClicks }}</strong></span>
            <span v-if="c.type === 'DISCORD_REMINDER'" class="px-2 py-1 rounded bg-indigo-50 border border-indigo-200">Now in Discord <strong class="tabular-nums">{{ stats.byType[c.type].inDiscord }}</strong></span>
            <span v-if="stats.byType[c.type].failed" class="px-2 py-1 rounded bg-red-50 border border-red-200 text-red-700">Failed <strong class="tabular-nums">{{ stats.byType[c.type].failed }}</strong></span>
          </div>

          <div v-if="drafts[c.type]" class="mt-3 space-y-3">
            <label class="flex items-center gap-2 text-sm">
              <input v-model="drafts[c.type].enabled" type="checkbox" class="h-4 w-4" />
              <span class="font-medium">Send this email automatically</span>
            </label>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-[11px] font-medium text-gray-700">{{ c.delayLabel }}</label>
                <div class="mt-1 flex items-center gap-2">
                  <input
                    v-model.number="drafts[c.type].delayValue"
                    type="number" :min="c.delayMin" :max="c.delayMax" inputmode="numeric"
                    class="w-24 border rounded-md px-2 py-2 text-base"
                  />
                  <span class="text-sm text-gray-600">{{ c.delayUnit }}</span>
                </div>
              </div>
              <div>
                <label class="block text-[11px] font-medium text-gray-700">Each player's code stays valid for</label>
                <div class="mt-1 flex items-center gap-2">
                  <input
                    v-model.number="drafts[c.type].codeValidDays"
                    type="number" min="1" max="365" inputmode="numeric"
                    class="w-24 border rounded-md px-2 py-2 text-base"
                  />
                  <span class="text-sm text-gray-600">days</span>
                </div>
              </div>
            </div>

            <div>
              <h3 class="text-xs font-semibold">What the one-off code gives the player</h3>
              <p class="text-[11px] text-gray-500 mb-1">Every email creates a fresh single-use code with these rewards.</p>
              <AchievementRewardBundleEditor
                :model-value="drafts[c.type].rewards"
                :ctoons="ctoons"
                :backgrounds="backgrounds"
                :packs="packs"
              />
            </div>

            <!-- Context notes -->
            <div class="text-[11px] text-gray-600 space-y-1">
              <p v-if="c.type === 'WINBACK'">
                <strong class="tabular-nums">{{ c.dueNow }}</strong> player{{ c.dueNow === 1 ? ' is' : 's are' }} inactive long enough to be emailed right now. They're
                sent gradually (at most {{ config.dailyLimit }} a day, most recently active first), and only players still in the Discord server are included.
              </p>
              <p v-else>
                <strong class="tabular-nums">{{ c.dueNow }}</strong> player{{ c.dueNow === 1 ? ' is' : 's are' }} due this email right now.
                Only players whose send time falls <em>after</em> this is switched on are emailed, so turning it on never emails your existing players.
                <template v-if="c.enabled && c.enabledAt"> Switched on {{ formatDate(c.enabledAt) }}.</template>
              </p>
              <p v-if="c.type === 'DISCORD_REMINDER'">Only players who aren't in the Discord server are emailed. Players who joined the server by then are skipped.</p>
              <p v-if="c.discordCta && !config.discordInviteConfigured" :class="c.type === 'DISCORD_REMINDER' ? 'text-red-700' : 'text-amber-700'">
                <code class="font-mono">DISCORD_INVITE</code> isn't set on the server, so
                <template v-if="c.type === 'DISCORD_REMINDER'">this email won't be sent until it is.</template>
                <template v-else>the "Join our Discord" button is left out of this email.</template>
              </p>
              <p v-if="c.rewardsProblem" class="text-red-700">{{ c.rewardsProblem }} This email won't send until you fix the rewards and save.</p>
            </div>

            <div v-if="msgs[c.type]" class="text-sm" :class="msgs[c.type].kind === 'ok' ? 'text-green-700' : 'text-red-600'">{{ msgs[c.type].text }}</div>

            <div class="flex flex-wrap items-center gap-2 [&>button]:flex-1 sm:[&>button]:flex-none">
              <button
                class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
                :class="busy[c.type] ? 'bg-blue-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'"
                :disabled="!!busy[c.type]"
                @click="save(c.type)"
              >{{ busy[c.type] === 'save' ? 'Saving…' : 'Save' }}</button>
              <button
                class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md bg-white hover:bg-gray-50"
                :disabled="!!busy[c.type] || !config.smtp.configured"
                :title="config.smtp.configured ? 'Emails a sample to your own address using the saved settings' : 'Set up SMTP first'"
                @click="sendTest(c.type)"
              >{{ busy[c.type] === 'test' ? 'Sending…' : 'Send me a test' }}</button>
              <button
                class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md bg-white hover:bg-gray-50"
                :disabled="!!busy[c.type] || !config.smtp.configured"
                :title="config.smtp.configured ? 'Emails a sample to a player you pick (no code is created)' : 'Set up SMTP first'"
                @click="togglePicker(c.type)"
              >{{ picker[c.type]?.open ? 'Cancel' : 'Send a test to a player…' }}</button>
              <span v-if="isDirty(c.type)" class="text-[11px] text-amber-700">Unsaved changes</span>
            </div>

            <div v-if="picker[c.type]?.open" class="border rounded-md p-2 space-y-2 bg-gray-50">
              <div class="text-xs text-gray-600">Sends the saved version of this email to the player you choose. It uses a sample code, creates nothing and doesn't affect the stats.</div>
              <div v-if="picker[c.type].chosen" class="flex flex-wrap items-center gap-2 text-sm">
                <span>To: <strong>{{ picker[c.type].chosen.username }}</strong></span>
                <button class="text-xs underline text-gray-600" @click="picker[c.type].chosen = null">Change</button>
                <button
                  class="px-3 py-1 text-sm rounded-md text-white"
                  :class="busy[c.type] ? 'bg-blue-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'"
                  :disabled="!!busy[c.type]"
                  @click="sendTest(c.type, picker[c.type].chosen)"
                >{{ busy[c.type] === 'test' ? 'Sending…' : 'Send test' }}</button>
              </div>
              <div v-else>
                <input
                  v-model="picker[c.type].q"
                  type="text"
                  placeholder="Search by username"
                  class="w-full px-2 py-1.5 text-sm border rounded-md bg-white"
                  @input="searchPlayers(c.type)"
                />
                <ul v-if="picker[c.type].results.length" class="mt-1 border rounded-md bg-white divide-y max-h-48 overflow-auto">
                  <li v-for="u in picker[c.type].results" :key="u.id">
                    <button
                      class="w-full text-left px-2 py-1.5 text-sm flex items-center justify-between gap-2"
                      :class="u.blockedReason ? 'text-gray-400 cursor-not-allowed' : 'hover:bg-gray-50'"
                      :disabled="!!u.blockedReason"
                      @click="picker[c.type].chosen = u"
                    >
                      <span class="truncate">{{ u.username }}</span>
                      <span v-if="u.blockedReason" class="text-[11px] shrink-0">{{ u.blockedReason }}</span>
                    </button>
                  </li>
                </ul>
                <p v-else-if="picker[c.type].q.trim() && !picker[c.type].searching" class="mt-1 text-xs text-gray-500">No players found.</p>
              </div>
            </div>
          </div>
        </section>

        <!-- Held / waiting + Recently sent open as modals -->
        <div class="flex flex-wrap gap-2">
          <button class="px-3 py-1.5 text-sm font-medium border rounded-md bg-white hover:bg-gray-50 shadow-sm" @click="showQueue = true">
            Held &amp; waiting
            <span v-if="queue" class="ml-1 px-1.5 py-0.5 rounded text-[11px] tabular-nums" :class="queue.counts.waiting + queue.counts.retrying + queue.counts.failed ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'">{{ queue.counts.waiting + queue.counts.retrying + queue.counts.failed }}</span>
          </button>
          <button class="px-3 py-1.5 text-sm font-medium border rounded-md bg-white hover:bg-gray-50 shadow-sm" @click="showRecent = true">Recently sent</button>
        </div>

        <!-- Held / waiting modal -->
        <div v-if="showQueue" class="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50" @click.self="showQueue = false">
          <div class="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col" role="dialog" aria-modal="true" aria-label="Held and waiting">
            <div class="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0">
              <h2 class="text-sm font-semibold">Held &amp; waiting</h2>
              <div class="flex items-center gap-2">
                <button class="px-2 py-1 text-xs border rounded-md bg-white hover:bg-gray-50" :disabled="queueLoading" @click="loadQueue">{{ queueLoading ? 'Refreshing…' : 'Refresh' }}</button>
                <button class="px-2 py-1 text-xs border rounded-md bg-white hover:bg-gray-50" aria-label="Close" @click="showQueue = false">✕</button>
              </div>
            </div>
            <div class="flex-1 min-h-0 overflow-y-auto px-4 py-3">
            <template v-if="queue">
              <div
                class="text-sm rounded-md border px-3 py-2 mb-2"
                :class="queue.state.kind === 'running' || queue.state.kind === 'idle' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-300 text-amber-900'"
              >
                <div>{{ queue.state.message }}</div>
                <div v-if="queue.state.reason" class="text-[11px] mt-1 font-mono break-words">{{ queue.state.reason }}</div>
                <div v-if="queue.state.resumesAt" class="text-[11px] mt-1">Next attempt: {{ formatDate(queue.state.resumesAt) }}</div>
              </div>
              <div class="flex flex-wrap gap-1.5 mb-2 text-[11px]">
                <span class="px-2 py-0.5 rounded bg-gray-100 text-gray-700">{{ queue.counts.waiting }} waiting</span>
                <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800">{{ queue.counts.retrying }} retrying</span>
                <span class="px-2 py-0.5 rounded bg-red-100 text-red-800">{{ queue.counts.failed }} failed</span>
                <span class="px-2 py-0.5 rounded bg-gray-100 text-gray-700">{{ queue.sentLast24h }} / {{ queue.dailyLimit }} sent in the last 24h</span>
              </div>
              <div v-if="!queue.items.length" class="text-sm text-gray-500 py-3 text-center">Nothing is held or waiting.</div>
              <ul v-else class="divide-y border rounded-md">
                <li v-for="q in queue.items" :key="q.id" class="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <div class="min-w-0">
                    <div class="font-medium truncate">{{ q.username }}</div>
                    <div class="text-[11px] text-gray-500 truncate">
                      {{ labelFor(q.type) }}<template v-if="q.attempts"> • attempt {{ q.attempts }} of 3</template><template v-if="q.nextAttemptAt"> • next try {{ formatDate(q.nextAttemptAt) }}</template>
                    </div>
                    <div class="text-[11px] break-words" :class="q.status === 'Failed' || q.status === 'Held' ? 'text-red-600' : 'text-gray-600'">{{ q.detail }}</div>
                  </div>
                  <span class="shrink-0 px-2 py-0.5 rounded text-[11px] font-medium" :class="queueStatusClass(q.status)">{{ q.status }}</span>
                </li>
              </ul>
              <p v-if="queue.counts.waiting > queue.items.filter(i => i.status === 'Waiting' || i.status === 'Held').length" class="mt-1 text-[11px] text-gray-500">
                Showing the first few waiting players per email ({{ queue.counts.waiting }} in total).
              </p>
              </template>
              <div v-else class="text-sm text-gray-500 py-3 text-center">Loading…</div>
            </div>
            <div class="flex justify-end px-4 py-3 border-t shrink-0">
              <button class="px-4 py-1.5 text-sm border rounded-md bg-white hover:bg-gray-50" @click="showQueue = false">Close</button>
            </div>
          </div>
        </div>

        <!-- Recently sent modal -->
        <div v-if="showRecent" class="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50" @click.self="showRecent = false">
          <div class="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col" role="dialog" aria-modal="true" aria-label="Recently sent">
            <div class="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0">
              <h2 class="text-sm font-semibold">Recently sent</h2>
              <div class="flex items-center gap-2">
                <select v-model="recentType" class="px-1.5 py-1 text-xs border rounded-md" @change="loadStats">
                  <option value="">All emails</option>
                  <option v-for="c in config.campaigns" :key="c.type" :value="c.type">{{ c.label }}</option>
                </select>
                <button class="px-2 py-1 text-xs border rounded-md bg-white hover:bg-gray-50" aria-label="Close" @click="showRecent = false">✕</button>
              </div>
            </div>
            <div class="flex-1 min-h-0 overflow-y-auto px-4 py-3">
            <div v-if="!stats?.recent.length" class="text-sm text-gray-500 py-3 text-center">Nothing has been sent yet.</div>
            <ul v-else class="divide-y border rounded-md">
              <li v-for="r in stats.recent" :key="r.id" class="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div class="min-w-0">
                  <div class="font-medium truncate">{{ r.username }}</div>
                  <div class="text-[11px] text-gray-500 truncate">
                    {{ labelFor(r.type) }} • {{ formatDate(r.at) }} • <span class="font-mono">{{ r.code }}</span>
                  </div>
                  <div v-if="r.reason" class="text-[11px] text-red-600 truncate" :title="r.reason">{{ r.reason }}</div>
                </div>
                <span class="shrink-0 px-2 py-0.5 rounded text-[11px] font-medium" :class="statusClass(r.status)">{{ r.status }}</span>
              </li>
            </ul>
            </div>
            <div class="flex justify-end px-4 py-3 border-t shrink-0">
              <button class="px-4 py-1.5 text-sm border rounded-md bg-white hover:bg-gray-50" @click="showRecent = false">Close</button>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import AchievementRewardBundleEditor from '@/components/newsite/admin/legacy/AchievementRewardBundleEditor.vue'

const loading = ref(true)
const loadError = ref('')
const config = ref(null)
const stats = ref(null)
const recentType = ref('')
const queue = ref(null)
const queueLoading = ref(false)
const showQueue = ref(false)
const showRecent = ref(false)

const drafts = reactive({})   // type -> editable copy of the saved settings
const saved = reactive({})    // type -> JSON of what is saved, to flag unsaved edits
const msgs = reactive({})
const busy = reactive({})
const picker = reactive({})
let searchTimer = null

// Pickers for the reward editor (same endpoints the Achievements reward editor uses).
const ctoons = ref([])
const backgrounds = ref([])
const packs = ref([])

const errText = (e, fallback) => e?.data?.statusMessage || e?.message || fallback
const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '-')
const labelFor = type => config.value?.campaigns.find(c => c.type === type)?.label || type
const formatDate = dt => (dt ? new Date(dt).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-')
const statusClass = (s) => ({
  Redeemed: 'bg-green-100 text-green-800',
  Opened: 'bg-blue-100 text-blue-800',
  Sent: 'bg-gray-100 text-gray-700',
  Pending: 'bg-amber-100 text-amber-800',
  Failed: 'bg-red-100 text-red-800'
}[s] || 'bg-gray-100 text-gray-700')

const queueStatusClass = (s) => ({
  Waiting: 'bg-gray-100 text-gray-700',
  Retrying: 'bg-amber-100 text-amber-800',
  Held: 'bg-red-100 text-red-800',
  Failed: 'bg-red-100 text-red-800'
}[s] || 'bg-gray-100 text-gray-700')

function snapshot(d) {
  return JSON.stringify({ enabled: d.enabled, delayValue: d.delayValue, codeValidDays: d.codeValidDays, rewards: d.rewards })
}
const isDirty = type => !!drafts[type] && snapshot(drafts[type]) !== saved[type]

function adoptConfig(res) {
  config.value = res
  for (const c of res.campaigns) {
    drafts[c.type] = {
      enabled: c.enabled,
      delayValue: c.delayValue,
      codeValidDays: c.codeValidDays,
      rewards: {
        points: c.rewards?.points || 0,
        ctoons: [...(c.rewards?.ctoons || [])].map(x => ({ ...x })),
        packs: [...(c.rewards?.packs || [])].map(x => ({ ...x })),
        backgrounds: [...(c.rewards?.backgrounds || [])].map(x => ({ ...x }))
      }
    }
    saved[c.type] = snapshot(drafts[c.type])
  }
}

async function loadStats() {
  try {
    stats.value = await $fetch('/api/admin/email-campaigns/stats', { query: recentType.value ? { type: recentType.value } : {} })
  } catch (e) {
    loadError.value = errText(e, 'Failed to load stats.')
  }
}

async function loadQueue() {
  queueLoading.value = true
  try {
    queue.value = await $fetch('/api/admin/email-campaigns/queue')
  } catch (e) {
    loadError.value = errText(e, 'Failed to load the queue.')
  } finally {
    queueLoading.value = false
  }
}

async function loadAll() {
  try {
    const [cfg, , , ctoonRes, bgRes, packRes] = await Promise.all([
      $fetch('/api/admin/email-campaigns'),
      loadStats(),
      loadQueue(),
      $fetch('/api/admin/list-ctoons').catch(() => []),
      $fetch('/api/admin/backgrounds').catch(() => []),
      $fetch('/api/admin/packs', { query: { limit: 200 } }).catch(() => ({ items: [] }))
    ])
    adoptConfig(cfg)
    ctoons.value = Array.isArray(ctoonRes) ? ctoonRes : []
    backgrounds.value = Array.isArray(bgRes) ? bgRes : []
    packs.value = packRes?.items || []
  } catch (e) {
    loadError.value = errText(e, 'Failed to load Manage Emails.')
  } finally {
    loading.value = false
  }
}

async function save(type) {
  busy[type] = 'save'
  msgs[type] = null
  const d = drafts[type]
  try {
    await $fetch(`/api/admin/email-campaigns/${type}`, {
      method: 'PUT',
      body: { enabled: d.enabled, delayValue: Number(d.delayValue), codeValidDays: Number(d.codeValidDays), rewards: d.rewards }
    })
    adoptConfig(await $fetch('/api/admin/email-campaigns'))
    loadQueue()
    msgs[type] = { kind: 'ok', text: 'Saved.' }
  } catch (e) {
    msgs[type] = { kind: 'err', text: errText(e, 'Failed to save.') }
  } finally {
    busy[type] = null
  }
}

function togglePicker(type) {
  const open = !picker[type]?.open
  picker[type] = { open, q: '', results: [], chosen: null, searching: false }
}

function searchPlayers(type) {
  clearTimeout(searchTimer)
  const p = picker[type]
  const q = p.q.trim()
  if (!q) { p.results = []; return }
  p.searching = true
  searchTimer = setTimeout(async () => {
    try {
      const res = await $fetch('/api/admin/email-campaigns/users', { query: { q } })
      if (p.q.trim() === q) p.results = res.items || []
    } catch {
      p.results = []
    } finally {
      if (p.q.trim() === q) p.searching = false
    }
  }, 250)
}

// target = a player picked from the search, or omitted to send the test to yourself.
async function sendTest(type, target = null) {
  busy[type] = 'test'
  msgs[type] = null
  try {
    await $fetch(`/api/admin/email-campaigns/${type}/test`, {
      method: 'POST',
      body: target ? { targetUserId: target.id } : {}
    })
    msgs[type] = {
      kind: 'ok',
      text: target
        ? `Test email sent to ${target.username} (it uses the saved settings).`
        : 'Test email sent to your address (it uses the saved settings).'
    }
    if (target) picker[type] = { open: false, q: '', results: [], chosen: null, searching: false }
  } catch (e) {
    msgs[type] = { kind: 'err', text: errText(e, 'Failed to send the test.') }
  } finally {
    busy[type] = null
  }
}

onMounted(loadAll)
</script>
