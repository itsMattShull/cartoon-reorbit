<template>
  <div class="admin-auction-administration bg-gray-50">
    <div class="p-2 text-xs">
      <!-- Tabs -->
      <div class="mb-2 flex border-b" role="tablist">
        <button
          v-for="t in TABS"
          :key="t.id"
          role="tab"
          :aria-selected="tab === t.id"
          class="-mb-px border-b-2 px-3 py-1 text-xs font-medium"
          :class="tab === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-600 hover:text-gray-900'"
          @click="setTab(t.id)"
        >
          {{ t.label }}
        </button>
      </div>

      <!-- Filters -->
      <div class="mb-2 flex flex-wrap items-end gap-3">
        <div class="flex items-center">
          <label for="aaSearch" class="mr-1 font-medium">Search:</label>
          <input
            id="aaSearch"
            v-model="search"
            type="text"
            placeholder="cToon or seller..."
            class="border rounded px-1.5 py-0.5 text-xs"
          />
        </div>
        <div v-if="tab === 'completed'" class="flex items-center">
          <label for="aaDays" class="mr-1 font-medium">Ended in the last:</label>
          <select id="aaDays" v-model.number="days" class="border rounded px-1.5 py-0.5 text-xs">
            <option v-for="r in RANGES" :key="r.days" :value="r.days">{{ r.label }}</option>
          </select>
        </div>
        <button class="border rounded px-2 py-0.5 text-[11px]" :disabled="loading" @click="fetchAuctions">Refresh</button>
      </div>

      <div class="mb-2 text-[11px] text-gray-600">
        Total: {{ total }} {{ tab === 'current' ? 'current' : 'completed' }} auction{{ total === 1 ? '' : 's' }}
      </div>
      <div v-if="flash" class="mb-2 rounded border border-green-300 bg-green-50 p-1.5 text-[11px] text-green-900">{{ flash }}</div>

      <div v-if="loading" class="text-gray-500">Loading...</div>
      <div v-else-if="listError" class="text-red-600">{{ listError }}</div>
      <div v-else-if="auctions.length === 0" class="text-gray-500">No auctions found.</div>
      <div v-else>
        <!-- Desktop table -->
        <div class="hidden md:block overflow-x-auto">
          <table class="min-w-full bg-white rounded shadow text-[11px]">
            <thead class="bg-gray-100">
              <tr>
                <th class="px-1.5 py-1 text-left">Item</th>
                <th class="px-1.5 py-1 text-left">Seller</th>
                <th class="px-1.5 py-1 text-right">Start</th>
                <th class="px-1.5 py-1 text-right">{{ tab === 'current' ? 'Top bid' : 'Final bid' }}</th>
                <th class="px-1.5 py-1 text-left">{{ tab === 'current' ? 'Top bidder' : 'Winner' }}</th>
                <th class="px-1.5 py-1 text-right">Bids</th>
                <th class="px-1.5 py-1 text-left">{{ tab === 'current' ? 'Ends (CST)' : 'Ended (CST)' }}</th>
                <th v-if="tab === 'completed'" class="px-1.5 py-1 text-left">Result</th>
                <th class="px-1.5 py-1"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in auctions" :key="a.id" class="border-t align-top">
                <td class="px-1.5 py-1">
                  <div class="flex items-center gap-1.5">
                    <img v-if="a.item.image" :src="a.item.image" alt="" class="h-8 w-8 shrink-0 object-contain" loading="lazy" />
                    <div>
                      <div class="font-medium">
                        {{ a.item.name }}
                        <span v-if="a.isFeatured" class="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">Featured</span>
                      </div>
                      <div class="text-gray-500">{{ itemMeta(a) }}</div>
                    </div>
                  </div>
                </td>
                <td class="px-1.5 py-1 whitespace-nowrap">{{ a.seller?.username || 'Official' }}</td>
                <td class="px-1.5 py-1 text-right whitespace-nowrap">{{ fmt(a.initialBet) }}</td>
                <td class="px-1.5 py-1 text-right whitespace-nowrap">{{ a.bidCount ? fmt(a.highestBid) : '—' }}</td>
                <td class="px-1.5 py-1 whitespace-nowrap">{{ leaderName(a) }}</td>
                <td class="px-1.5 py-1 text-right">{{ a.bidCount }}</td>
                <td class="px-1.5 py-1 whitespace-nowrap">
                  {{ formatCST(endedAt(a)) }}
                  <div v-if="tab === 'current' && isPastEnd(a)" class="text-amber-700">Closing now</div>
                </td>
                <td v-if="tab === 'completed'" class="px-1.5 py-1">
                  <span class="rounded px-1 text-[10px] font-medium" :class="resultClass(a)">{{ resultLabel(a) }}</span>
                  <div v-if="actionNote(a)" class="mt-0.5 text-gray-600">
                    By {{ actionNote(a).by || 'an admin' }}<span v-if="actionNote(a).reason">: {{ actionNote(a).reason }}</span>
                  </div>
                </td>
                <td class="px-1.5 py-1 text-right whitespace-nowrap">
                  <NuxtLink :to="`/AuctionHouse/${a.id}`" target="_blank" class="mr-2 text-blue-700 hover:underline">View</NuxtLink>
                  <button
                    v-if="tab === 'current'"
                    class="border border-red-600 text-red-700 hover:bg-red-50 px-2 py-0.5 rounded text-[11px]"
                    @click="openCancel(a)"
                  >
                    Cancel
                  </button>
                  <button
                    v-if="canReverse(a)"
                    class="border border-red-600 text-red-700 hover:bg-red-50 px-2 py-0.5 rounded text-[11px]"
                    @click="openReverse(a)"
                  >
                    Reverse
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Mobile cards -->
        <div class="md:hidden grid grid-cols-1 gap-2">
          <div v-for="a in auctions" :key="a.id" class="border rounded p-2 shadow bg-white text-[11px]">
            <div class="flex items-center gap-1.5">
              <img v-if="a.item.image" :src="a.item.image" alt="" class="h-8 w-8 shrink-0 object-contain" loading="lazy" />
              <div>
                <div class="font-medium">
                  {{ a.item.name }}
                  <span v-if="a.isFeatured" class="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">Featured</span>
                </div>
                <div class="text-gray-500">{{ itemMeta(a) }}</div>
              </div>
            </div>
            <div class="mt-1 text-gray-700">Seller: {{ a.seller?.username || 'Official' }} · Start {{ fmt(a.initialBet) }}</div>
            <div class="text-gray-700">
              {{ a.bidCount }} bid{{ a.bidCount === 1 ? '' : 's' }}<template v-if="a.bidCount"> · {{ fmt(a.highestBid) }} by {{ leaderName(a) }}</template>
            </div>
            <div class="text-gray-500">{{ tab === 'current' ? 'Ends' : 'Ended' }} {{ formatCST(endedAt(a)) }}</div>
            <div v-if="tab === 'completed'" class="mt-0.5">
              <span class="rounded px-1 text-[10px] font-medium" :class="resultClass(a)">{{ resultLabel(a) }}</span>
              <span v-if="actionNote(a)" class="ml-1 text-gray-600">by {{ actionNote(a).by || 'an admin' }}<span v-if="actionNote(a).reason">: {{ actionNote(a).reason }}</span></span>
            </div>
            <div class="mt-2 flex items-center gap-3">
              <NuxtLink :to="`/AuctionHouse/${a.id}`" target="_blank" class="text-blue-700 hover:underline">View</NuxtLink>
              <button v-if="tab === 'current'" class="border border-red-600 text-red-700 px-2 py-0.5 rounded text-[11px]" @click="openCancel(a)">Cancel</button>
              <button v-if="canReverse(a)" class="border border-red-600 text-red-700 px-2 py-0.5 rounded text-[11px]" @click="openReverse(a)">Reverse</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Pagination -->
      <div v-if="!loading" class="mt-3 flex items-center justify-between">
        <div class="text-[11px] text-gray-600">Page {{ page }} of {{ totalPages }}</div>
        <div class="space-x-1">
          <button class="px-2 py-0.5 border rounded text-[11px]" :disabled="page <= 1" @click="goPage(page - 1)">Prev</button>
          <button class="px-2 py-0.5 border rounded text-[11px]" :disabled="page >= totalPages" @click="goPage(page + 1)">Next</button>
        </div>
      </div>
    </div>

    <!-- Cancel confirmation: fixed header and footer, scrollable body -->
    <div v-if="cancel.open" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" @click.self="closeCancel">
      <div class="flex max-h-[85vh] w-full max-w-md flex-col rounded bg-white text-xs shadow-lg" role="dialog" aria-modal="true" aria-labelledby="aaCancelTitle">
        <div class="flex shrink-0 items-start justify-between gap-2 border-b px-3 py-2">
          <h2 id="aaCancelTitle" class="text-sm font-semibold">Cancel auction</h2>
          <button class="text-base leading-none text-gray-500 hover:text-gray-800 disabled:opacity-30" :disabled="cancel.saving" aria-label="Close" @click="closeCancel">×</button>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-3">
          <p>
            Cancel the auction for <span class="font-medium">{{ cancel.auction.item.name }}</span>
            listed by <span class="font-medium">{{ cancel.auction.seller?.username || 'Official' }}</span>?
          </p>
          <p v-if="cancel.auction.bidCount" class="mt-1 text-gray-700">
            It has {{ cancel.auction.bidCount }} bid{{ cancel.auction.bidCount === 1 ? '' : 's' }}. The top bid is
            {{ fmt(cancel.auction.highestBid) }} by {{ leaderName(cancel.auction) }}.
          </p>
          <p v-else class="mt-1 text-gray-700">It has no bids.</p>

          <div class="mt-3 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
            <div class="font-semibold">What happens when you cancel it</div>
            <ul class="mt-1 list-disc pl-4 space-y-0.5">
              <li>The auction ends now with no winner. Nobody is charged.</li>
              <li>Bidders get their held points back and their auto-bids are turned off.</li>
              <li>The item stays with the seller.</li>
              <li>Bidders and the seller are not notified.</li>
              <li>This can't be undone. The auction can't be restarted.</li>
            </ul>
          </div>

          <label for="aaReason" class="mb-0.5 mt-3 block font-medium">Reason <span class="font-normal text-gray-500">(optional, only admins see it)</span></label>
          <textarea id="aaReason" v-model="cancel.reason" rows="3" :maxlength="MAX_REASON" class="w-full border rounded px-1.5 py-1 text-xs" />

          <div v-if="cancel.error" class="mt-2 rounded border border-red-300 bg-red-50 p-2 text-red-800">{{ cancel.error }}</div>
        </div>
        <div class="flex shrink-0 justify-end gap-2 border-t px-3 py-2">
          <button class="rounded border px-3 py-1" :disabled="cancel.saving" @click="closeCancel">Keep Auction</button>
          <button class="rounded bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50" :disabled="cancel.saving" @click="submitCancel">
            {{ cancel.saving ? 'Cancelling...' : 'Cancel Auction' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Reverse confirmation: fixed header and footer, scrollable body -->
    <div v-if="reverse.open" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" @click.self="closeReverse">
      <div class="flex max-h-[85vh] w-full max-w-md flex-col rounded bg-white text-xs shadow-lg" role="dialog" aria-modal="true" aria-labelledby="aaReverseTitle">
        <div class="flex shrink-0 items-start justify-between gap-2 border-b px-3 py-2">
          <h2 id="aaReverseTitle" class="text-sm font-semibold">Reverse auction</h2>
          <button class="text-base leading-none text-gray-500 hover:text-gray-800 disabled:opacity-30" :disabled="reverse.saving" aria-label="Close" @click="closeReverse">×</button>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-3">
          <div v-if="reverse.loading" class="text-gray-500">Checking where the cToon is now...</div>
          <div v-else-if="reverse.loadError" class="rounded border border-red-300 bg-red-50 p-2 text-red-800">{{ reverse.loadError }}</div>
          <template v-else-if="reverse.preview">
            <p>
              <span class="font-medium">{{ reverse.preview.itemName }}</span>, sold by
              <span class="font-medium">{{ reverse.preview.seller?.username || 'unknown' }}</span> to
              <span class="font-medium">{{ reverse.preview.winner?.username || 'unknown' }}</span>
              for {{ fmt(reverse.preview.amount) }} points.
            </p>

            <div v-if="!reverse.preview.reversible" class="mt-3 rounded border border-red-300 bg-red-50 p-2 text-red-800">
              <div class="font-semibold">This auction can't be reversed</div>
              <div class="mt-0.5">{{ reverse.preview.blocker }}</div>
            </div>

            <template v-else>
              <table class="mt-3 w-full border text-[11px]">
                <thead class="bg-gray-100">
                  <tr>
                    <th class="px-1.5 py-1 text-left">User</th>
                    <th class="px-1.5 py-1 text-left">cToon</th>
                    <th class="px-1.5 py-1 text-right">Points now</th>
                    <th class="px-1.5 py-1 text-right">After</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="border-t">
                    <td class="px-1.5 py-1">{{ reverse.preview.seller.username }} <span class="text-gray-500">(seller)</span></td>
                    <td class="px-1.5 py-1">Gets it back</td>
                    <td class="px-1.5 py-1 text-right">{{ fmt(reverse.preview.seller.points) }}</td>
                    <td class="px-1.5 py-1 text-right" :class="{ 'font-semibold text-red-700': reverse.preview.seller.pointsAfter < 0 }">{{ fmt(reverse.preview.seller.pointsAfter) }}</td>
                  </tr>
                  <tr class="border-t">
                    <td class="px-1.5 py-1">{{ reverse.preview.winner.username }} <span class="text-gray-500">(winner)</span></td>
                    <td class="px-1.5 py-1">Loses it</td>
                    <td class="px-1.5 py-1 text-right">{{ fmt(reverse.preview.winner.points) }}</td>
                    <td class="px-1.5 py-1 text-right">{{ fmt(reverse.preview.winner.pointsAfter) }}</td>
                  </tr>
                </tbody>
              </table>

              <div v-if="reverse.preview.seller.pointsAfter < 0" class="mt-2 rounded border border-red-300 bg-red-50 p-2 text-red-800">
                {{ reverse.preview.seller.username }} has already spent some of these points and will be left with a
                negative balance of {{ fmt(reverse.preview.seller.pointsAfter) }}.
              </div>

              <div class="mt-3 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
                <div class="font-semibold">What happens when you reverse it</div>
                <ul class="mt-1 list-disc pl-4 space-y-0.5">
                  <li>The cToon goes back to {{ reverse.preview.seller.username }}.</li>
                  <li>{{ fmt(reverse.preview.amount) }} points go from {{ reverse.preview.seller.username }} back to {{ reverse.preview.winner.username }}.</li>
                  <li v-if="reverse.preview.pendingOffers">
                    Open trade offers that include this cToon will be withdrawn ({{ reverse.preview.pendingOffers }} right now).
                  </li>
                  <li>Neither user is notified.</li>
                  <li>This can't be undone. An auction can only be reversed once.</li>
                </ul>
              </div>

              <label for="aaReverseReason" class="mb-0.5 mt-3 block font-medium">Reason <span class="font-normal text-gray-500">(optional, only admins see it)</span></label>
              <textarea id="aaReverseReason" v-model="reverse.reason" rows="3" :maxlength="MAX_REASON" class="w-full border rounded px-1.5 py-1 text-xs" />
            </template>

            <div v-if="reverse.error" class="mt-2 rounded border border-red-300 bg-red-50 p-2 text-red-800">{{ reverse.error }}</div>
          </template>
        </div>
        <div class="flex shrink-0 justify-end gap-2 border-t px-3 py-2">
          <button class="rounded border px-3 py-1" :disabled="reverse.saving" @click="closeReverse">{{ reverse.preview?.reversible ? 'Keep Sale' : 'Close' }}</button>
          <button
            v-if="reverse.preview?.reversible"
            class="rounded bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
            :disabled="reverse.saving"
            @click="submitReverse"
          >
            {{ reverse.saving ? 'Reversing...' : 'Reverse Auction' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'

const TABS = [
  { id: 'current', label: 'Current Auctions' },
  { id: 'completed', label: 'Completed Auctions' }
]
// The server defaults to 30 days and never looks back more than a year.
const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' }
]
const MAX_REASON = 500

// ── List ────────────────────────────────────────────────────────────────────
const tab = ref('current')
const days = ref(30)
const search = ref('')
const auctions = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = 50
const loading = ref(false)
const listError = ref('')
const flash = ref('')

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

// A slow response for an earlier tab/filter must not overwrite the current one.
let fetchToken = 0
async function fetchAuctions () {
  const token = ++fetchToken
  loading.value = true
  listError.value = ''
  try {
    const res = await $fetch('/api/admin/auction-administration', {
      query: {
        tab: tab.value,
        days: tab.value === 'completed' ? days.value : undefined,
        page: page.value,
        limit: pageSize,
        search: search.value.trim() || undefined
      }
    })
    if (token !== fetchToken) return
    auctions.value = res.items || []
    total.value = res.total || 0
  } catch (err) {
    if (token !== fetchToken) return
    auctions.value = []
    total.value = 0
    listError.value = errMessage(err, 'Could not load auctions.')
  } finally {
    if (token === fetchToken) loading.value = false
  }
}

function setTab (id) {
  if (tab.value === id) return
  tab.value = id
  flash.value = ''
  page.value = 1
  fetchAuctions()
}

function goPage (p) {
  if (p < 1 || p > totalPages.value) return
  page.value = p
  fetchAuctions()
}

watch(days, () => { page.value = 1; fetchAuctions() })

let searchDebounce = null
watch(search, () => {
  clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => { page.value = 1; fetchAuctions() }, 300)
})
onMounted(fetchAuctions)
onBeforeUnmount(() => clearTimeout(searchDebounce))

// ── Cancel ──────────────────────────────────────────────────────────────────
const cancel = reactive({ open: false, auction: null, reason: '', saving: false, error: '' })

function openCancel (auction) {
  Object.assign(cancel, { open: true, auction, reason: '', saving: false, error: '' })
}

function closeCancel () {
  if (cancel.saving) return
  cancel.open = false
}

async function submitCancel () {
  if (cancel.saving) return
  cancel.saving = true
  cancel.error = ''
  try {
    const res = await $fetch(`/api/admin/auction-administration/${cancel.auction.id}/cancel`, {
      method: 'POST',
      body: { reason: cancel.reason.trim() || null }
    })
    flash.value = `Cancelled the auction for ${res.itemName}. ` +
      `${res.releasedHolds} bidder hold${res.releasedHolds === 1 ? '' : 's'} released.`
    cancel.saving = false
    cancel.open = false
    if (auctions.value.length === 1 && page.value > 1) page.value--
    fetchAuctions()
  } catch (err) {
    cancel.error = errMessage(err, 'Could not cancel the auction.')
    cancel.saving = false
    // 409 = it ended or was cancelled while this dialog was open; the list behind it is stale.
    if ((err?.statusCode || err?.status || err?.response?.status) === 409) fetchAuctions()
  }
}

// ── Reverse ─────────────────────────────────────────────────────────────────
// Offered on every sold cToon auction not yet reversed. Whether it can really be reversed (the winner still simply
// holds that copy) is checked by the server when the dialog opens, and again when it is confirmed.
const canReverse = (a) => tab.value === 'completed' && a.status === 'CLOSED' && !!a.winner && a.kind !== 'PACK' && !a.reversal

const reverse = reactive({ open: false, auction: null, preview: null, loading: false, loadError: '', reason: '', saving: false, error: '' })

let previewToken = 0
async function loadReversePreview () {
  const token = ++previewToken
  reverse.loading = true
  reverse.loadError = ''
  try {
    const res = await $fetch(`/api/admin/auction-administration/${reverse.auction.id}/reverse`)
    if (token !== previewToken) return
    reverse.preview = res
  } catch (err) {
    if (token !== previewToken) return
    reverse.preview = null
    reverse.loadError = errMessage(err, 'Could not check this auction.')
  } finally {
    if (token === previewToken) reverse.loading = false
  }
}

function openReverse (auction) {
  Object.assign(reverse, { open: true, auction, preview: null, loading: false, loadError: '', reason: '', saving: false, error: '' })
  loadReversePreview()
}

function closeReverse () {
  if (reverse.saving) return
  previewToken++
  reverse.open = false
}

async function submitReverse () {
  if (reverse.saving || !reverse.preview?.reversible) return
  reverse.saving = true
  reverse.error = ''
  try {
    const res = await $fetch(`/api/admin/auction-administration/${reverse.auction.id}/reverse`, {
      method: 'POST',
      body: { reason: reverse.reason.trim() || null }
    })
    flash.value = `Reversed the auction for ${res.itemName}. It is back with ${res.seller.username}, ` +
      `and ${fmt(res.amount)} points went back to ${res.winner.username}.`
    reverse.saving = false
    reverse.open = false
    fetchAuctions()
  } catch (err) {
    const message = errMessage(err, 'Could not reverse the auction. Nothing was changed.')
    reverse.saving = false
    // 409 = something changed since the dialog opened (the cToon moved, or someone else reversed it). Re-check,
    // which replaces the confirm view with the reason; the list behind it is stale too.
    if ((err?.statusCode || err?.status || err?.response?.status) === 409) {
      await loadReversePreview()
      fetchAuctions()
      if (!reverse.preview || reverse.preview.reversible) reverse.error = message
    } else {
      reverse.error = message
    }
  }
}

// ── Display helpers ─────────────────────────────────────────────────────────
const fmt = (n) => Number(n || 0).toLocaleString('en-US')

function itemMeta (a) {
  const parts = []
  if (a.item.rarity) parts.push(a.item.rarity)
  if (a.item.mintNumber != null) parts.push(`Mint #${a.item.mintNumber}`)
  return parts.join(' · ')
}

function leaderName (a) {
  if (a.status === 'CLOSED') return a.winner?.username || '—'
  if (!a.bidCount) return '—'
  return a.highestBidder?.username || '—'
}

// A cancelled auction keeps its scheduled end time; show when it was actually cancelled if known.
const endedAt = (a) => (a.status === 'CANCELLED' && a.cancel?.at) ? a.cancel.at : a.endAt
const isPastEnd = (a) => new Date(a.endAt).getTime() <= Date.now()

// Who cancelled or reversed it, and why.
const actionNote = (a) => a.reversal || a.cancel || null

function resultLabel (a) {
  if (a.reversal) return 'Reversed'
  if (a.status === 'CANCELLED') return 'Cancelled'
  return a.winner ? 'Sold' : 'No sale'
}

function resultClass (a) {
  if (a.reversal) return 'bg-purple-100 text-purple-800'
  if (a.status === 'CANCELLED') return 'bg-red-100 text-red-800'
  return a.winner ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'
}

function formatCST (d) {
  if (!d) return '-'
  try {
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Chicago' }).format(new Date(d))
  } catch { return '-' }
}

function errMessage (err, fallback) {
  return err?.data?.statusMessage || err?.statusMessage || err?.data?.message || err?.message || fallback
}
</script>

<style scoped>
.admin-auction-administration {
  width: 100%;
  min-height: 100%;
  color: #111;
}
</style>
