<template>
  <div class="admin-recyclon-logs bg-gray-50">
    <div class="p-2 text-xs">
      <h1 class="text-base font-bold mb-2">Recyclon Recycle Logs</h1>

      <!-- Summary -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-2 mb-2">
        <div class="bg-white rounded shadow p-2">
          <h2 class="text-sm font-semibold mb-1">Total Recycled</h2>
          <div v-if="summaryLoading" class="text-gray-500">Loading…</div>
          <div v-else class="text-2xl font-bold">{{ totalRecycled }}</div>
          <p class="text-[11px] text-gray-500 mt-1">Copies ever recycled to Henry Orbit's Recyclon, all time.</p>
        </div>
        <div class="bg-white rounded shadow p-2 lg:col-span-2">
          <h2 class="text-sm font-semibold mb-1">Most Commonly Recycled cToons</h2>
          <div v-if="summaryLoading" class="text-gray-500">Loading…</div>
          <div v-else-if="!topCtoons.length" class="text-gray-500">No recycles yet.</div>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-[11px]">
              <thead>
                <tr class="text-left border-b">
                  <th class="py-1">cToon</th>
                  <th class="py-1">Rarity</th>
                  <th class="py-1 text-right">Times Recycled</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in topCtoons" :key="row.ctoonId" class="border-b">
                  <td class="py-1">
                    <div class="flex items-center gap-1.5">
                      <img v-if="row.assetPath" :src="row.assetPath" alt class="w-6 h-6 object-contain rounded" />
                      <span class="break-words">{{ row.name }}</span>
                    </div>
                  </td>
                  <td class="py-1">{{ row.rarity || '-' }}</td>
                  <td class="py-1 text-right tabular-nums">{{ row.count }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Filters -->
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <div class="flex items-center">
          <label for="userFilter" class="mr-1 font-medium">User:</label>
          <input
            id="userFilter"
            v-model="userQuery"
            list="recyclonUserSuggestions"
            type="text"
            class="border rounded px-1.5 py-0.5 text-xs"
            placeholder="Type a username..."
          />
          <datalist id="recyclonUserSuggestions">
            <option v-for="u in userSuggestions" :key="u" :value="u" />
          </datalist>
        </div>

        <div class="flex items-center">
          <label for="ctoonFilter" class="mr-1 font-medium">cToon:</label>
          <input
            id="ctoonFilter"
            v-model="ctoonQuery"
            list="recyclonCtoonSuggestions"
            type="text"
            class="border rounded px-1.5 py-0.5 text-xs"
            placeholder="3+ chars"
          />
          <datalist id="recyclonCtoonSuggestions">
            <option v-for="n in ctoonSuggestions" :key="n" :value="n" />
          </datalist>
        </div>

        <div class="flex items-center">
          <label for="mintFilter" class="mr-1 font-medium">Mint #:</label>
          <input
            id="mintFilter"
            v-model.number="mintFilter"
            type="number"
            min="1"
            class="border rounded px-1.5 py-0.5 text-xs w-20"
            placeholder="Any"
          />
        </div>

        <div class="flex items-center">
          <label for="fromDate" class="mr-1 font-medium">From:</label>
          <input id="fromDate" v-model="fromDate" type="date" class="border rounded px-1.5 py-0.5 text-xs" />
        </div>
        <div class="flex items-center">
          <label for="toDate" class="mr-1 font-medium">To:</label>
          <input id="toDate" v-model="toDate" type="date" class="border rounded px-1.5 py-0.5 text-xs" />
        </div>
      </div>

      <div class="mb-2 text-[11px] text-gray-600">
        Total Results: {{ total }} logs
      </div>

      <div v-if="isLoading" class="text-gray-500">Loading...</div>
      <div v-else-if="!logs.length" class="text-center text-gray-500 mt-6">
        No logs match the current filters.
      </div>
      <div v-else>
        <!-- Desktop table -->
        <div class="hidden md:block overflow-x-auto">
          <table class="min-w-full bg-white rounded shadow text-[11px]">
            <thead class="bg-gray-100">
              <tr>
                <th class="px-1.5 py-1 text-left">Time</th>
                <th class="px-1.5 py-1 text-left">User</th>
                <th class="px-1.5 py-1 text-left">cToon</th>
                <th class="px-1.5 py-1 text-left">Rarity</th>
                <th class="px-1.5 py-1 text-right">Mint #</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="log in logs" :key="log.id" class="border-t">
                <td class="px-1.5 py-1 whitespace-nowrap">{{ formatTs(log.recycledAt) }}</td>
                <td class="px-1.5 py-1 break-words">{{ log.user?.username || 'Unknown' }}</td>
                <td class="px-1.5 py-1">
                  <div class="flex items-center gap-1.5">
                    <img v-if="log.ctoon?.assetPath" :src="log.ctoon.assetPath" alt class="w-6 h-6 object-contain rounded" />
                    <span class="break-words">{{ log.ctoon?.name || 'Unknown' }}</span>
                  </div>
                </td>
                <td class="px-1.5 py-1">{{ log.ctoon?.rarity || '-' }}</td>
                <td class="px-1.5 py-1 text-right tabular-nums">{{ log.mintNumber ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Mobile cards -->
        <div class="md:hidden grid grid-cols-1 gap-2">
          <div v-for="log in logs" :key="log.id" class="border rounded p-2 shadow text-[11px] bg-white">
            <div class="text-[10px] text-gray-500 mb-1">{{ formatTs(log.recycledAt) }}</div>
            <div class="mb-0.5"><span class="font-medium">User:</span> {{ log.user?.username || 'Unknown' }}</div>
            <div class="mb-0.5 flex items-center gap-1.5">
              <span class="font-medium">cToon:</span>
              <img v-if="log.ctoon?.assetPath" :src="log.ctoon.assetPath" alt class="w-6 h-6 object-contain rounded" />
              <span>{{ log.ctoon?.name || 'Unknown' }} <span class="text-gray-500">({{ log.ctoon?.rarity || '-' }})</span></span>
            </div>
            <div><span class="font-medium">Mint #:</span> {{ log.mintNumber ?? '—' }}</div>
          </div>
        </div>
      </div>

      <!-- Pagination -->
      <div v-if="!isLoading && logs.length" class="mt-3 flex items-center justify-between">
        <div class="text-[11px] text-gray-600">
          Page {{ page }} of {{ totalPages }} - Showing {{ showingRange }}
        </div>
        <div class="space-x-1">
          <button class="px-2 py-0.5 border rounded text-[11px]" :disabled="page <= 1" @click="prevPage">Prev</button>
          <button class="px-2 py-0.5 border rounded text-[11px]" :disabled="page >= totalPages" @click="nextPage">Next</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'

const totalRecycled = ref(0)
const topCtoons = ref([])
const summaryLoading = ref(false)

const logs = ref([])
const total = ref(0)
const isLoading = ref(false)
const page = ref(1)
const PAGE_SIZE = 100

const userQuery = ref('')
const userSuggestions = ref([])
const ctoonQuery = ref('')
const ctoonSuggestions = ref([])
const mintFilter = ref(null)
const fromDate = ref('')
const toDate = ref('')

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const showingRange = computed(() => {
  if (!total.value) return '0-0 of 0'
  const start = (page.value - 1) * PAGE_SIZE + 1
  const end = Math.min(page.value * PAGE_SIZE, total.value)
  return `${start}-${end} of ${total.value}`
})

function formatTs(ts) { try { return new Date(ts).toLocaleString() } catch { return String(ts || '') } }

async function fetchSummary() {
  summaryLoading.value = true
  try {
    const res = await $fetch('/api/admin/recyclon-logs-summary')
    totalRecycled.value = res.totalRecycled || 0
    topCtoons.value = res.topCtoons || []
  } catch {
    totalRecycled.value = 0
    topCtoons.value = []
  } finally {
    summaryLoading.value = false
  }
}

function normalizeDateRange() {
  if (!fromDate.value || !toDate.value) return
  if (new Date(fromDate.value) > new Date(toDate.value)) {
    const tmp = fromDate.value
    fromDate.value = toDate.value
    toDate.value = tmp
  }
}

async function fetchLogs() {
  if (isLoading.value) return
  normalizeDateRange()
  isLoading.value = true
  try {
    const userTerm = userQuery.value.trim()
    const ctoonTerm = ctoonQuery.value.trim()
    const params = {
      limit: PAGE_SIZE,
      page: page.value,
      ...(userTerm && { username: userTerm }),
      ...(ctoonTerm && { ctoonName: ctoonTerm }),
      ...(mintFilter.value && { mintNumber: Number(mintFilter.value) }),
      ...(fromDate.value && { from: fromDate.value }),
      ...(toDate.value && { to: toDate.value })
    }
    const res = await $fetch('/api/admin/recyclon-logs', { params })
    logs.value = res.items || []
    total.value = res.total || 0
    if (res.page) page.value = res.page
  } finally {
    isLoading.value = false
  }
}

async function fetchUserSuggestions() {
  const term = userQuery.value.trim()
  if (!term) {
    userSuggestions.value = []
    return
  }
  try {
    const res = await $fetch('/api/admin/user-mentions', { query: { q: term, limit: 10 } })
    userSuggestions.value = (res.items || []).map(item => item.username).filter(Boolean)
  } catch {
    userSuggestions.value = []
  }
}

async function fetchCtoonSuggestions() {
  const term = ctoonQuery.value.trim()
  if (term.length < 3) {
    ctoonSuggestions.value = []
    return
  }
  try {
    const res = await $fetch(`/api/admin/search-ctoons?q=${encodeURIComponent(term)}`)
    const names = (Array.isArray(res) ? res : []).map(ct => ct.name).filter(Boolean)
    ctoonSuggestions.value = Array.from(new Set(names))
  } catch {
    ctoonSuggestions.value = []
  }
}

function nextPage() {
  if (page.value >= totalPages.value) return
  page.value += 1
  fetchLogs()
}

function prevPage() {
  if (page.value <= 1) return
  page.value -= 1
  fetchLogs()
}

let filterDebounceId = null
watch([userQuery, ctoonQuery, mintFilter, fromDate, toDate], () => {
  if (filterDebounceId) clearTimeout(filterDebounceId)
  filterDebounceId = setTimeout(() => {
    page.value = 1
    fetchLogs()
  }, 300)
})

let userSuggestDebounceId = null
watch(userQuery, () => {
  if (userSuggestDebounceId) clearTimeout(userSuggestDebounceId)
  userSuggestDebounceId = setTimeout(fetchUserSuggestions, 200)
})

let ctoonSuggestDebounceId = null
watch(ctoonQuery, () => {
  if (ctoonSuggestDebounceId) clearTimeout(ctoonSuggestDebounceId)
  ctoonSuggestDebounceId = setTimeout(fetchCtoonSuggestions, 250)
})

onBeforeUnmount(() => {
  if (filterDebounceId) clearTimeout(filterDebounceId)
  if (userSuggestDebounceId) clearTimeout(userSuggestDebounceId)
  if (ctoonSuggestDebounceId) clearTimeout(ctoonSuggestDebounceId)
})

onMounted(() => {
  fetchSummary()
  fetchLogs()
})
</script>

<style scoped>
.admin-recyclon-logs {
  width: 100%;
  min-height: 100%;
  color: #111;
}
</style>
