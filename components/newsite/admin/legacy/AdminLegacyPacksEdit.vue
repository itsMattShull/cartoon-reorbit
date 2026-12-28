<!-- pages/admin/edit-pack/[id].vue -->
<template>

  <div class="bg-gray-50 text-xs">
    <div class="px-2 py-2 max-w-4xl mx-auto">
      <!-- 🡐 Back & title -->
      <div class="flex items-center gap-3 mb-3">
        <NuxtLink
          to="/admin/packs"
          class="text-blue-700 hover:underline text-xs"
        >
          ← Back to Packs
        </NuxtLink>
        <h1 class="text-base font-semibold">Edit Pack</h1>
      </div>

      <!-- loading / 404 states -->
      <div v-if="pending" class="text-center text-gray-500 py-6">Loading…</div>
      <div v-else-if="!loadedOk" class="text-center text-red-600 py-6">Pack not found.</div>

      <!-- ───────────── FORM ───────────── -->
      <template v-else>
        <p class="text-[11px] text-gray-600 mb-3">
          Change the thumbnail, counts, or which cToons are in the pool. By default you type
          each cToon's odds in yourself. Turn on auto-balance to have drop odds computed
          automatically from each cToon's remaining supply instead — and recomputed again
          whenever this pack is saved, goes live, or a cToon in it sells out — so every cToon
          in a rarity tends to run out around the same time.
        </p>

        <form
          @submit.prevent="submit"
          class="space-y-4 bg-white rounded border p-3"
        >
          <!-- 1️⃣  BASIC INFO --------------------------------------------------- -->
          <section class="grid sm:grid-cols-2 gap-3">
            <!-- name -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Pack name</label>
              <input v-model="name" required
                class="border rounded-md px-2 py-1.5 text-sm"/>
            </div>

            <!-- price -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Price (points)</label>
              <input v-model.number="price" type="number" min="0" required
                class="border rounded-md px-2 py-1.5 text-sm"/>
              <label class="flex items-start gap-2 mt-1 cursor-pointer">
                <input v-model="priceDecays" type="checkbox" class="mt-0.5"/>
                <span class="text-xs select-none">
                  Price drops over time
                  <span class="block text-[10px] text-gray-500">
                    On: the cMart price falls the longer the pack is listed, using the decay
                    settings in Global Settings. Off: the price stays exactly as set above.
                  </span>
                </span>
              </label>
            </div>

            <!-- description -->
            <div class="sm:col-span-2 flex flex-col gap-1">
              <label class="text-xs font-medium">Short description</label>
              <textarea v-model="description" rows="3"
                class="border rounded-md px-2 py-1.5 text-sm"/>
            </div>

            <!-- thumbnail -->
            <div class="sm:col-span-2 flex flex-col gap-1">
              <label class="text-xs font-medium">Thumbnail (png / jpeg)</label>

              <img v-if="!newImageFile && imagePreview"
                   :src="imagePreview"
                   class="w-20 h-20 object-cover rounded border mb-1"/>

              <input ref="fileInput" type="file" accept="image/png,image/jpeg"
                class="text-xs"
                @change="onFile"/>

              <p class="text-[10px] text-gray-500">Leave blank to keep current image.</p>

              <img v-if="newImageFile" :src="imagePreview"
                   class="mt-1 w-20 h-20 object-cover rounded border"/>
            </div>

            <!-- list in cmart -->
            <div class="flex items-start gap-2 sm:col-span-2">
              <input v-model="inCmart" type="checkbox"
                class="mt-0.5"/>
              <label class="select-none text-xs">List in cMart</label>
            </div>

            <!-- go live date/time -->
            <div class="sm:col-span-2 flex flex-col gap-1">
              <label for="pack-go-live" class="text-xs font-medium">
                Pack go live (CST)
              </label>
              <input
                id="pack-go-live"
                v-model="scheduledAtLocal"
                type="datetime-local"
                step="3600"
                class="border rounded-md px-2 py-1.5 text-sm"
              />
              <p class="text-[10px] text-gray-500">
                Time must be on the hour. Leave blank to keep this pack out of cMart.
              </p>
            </div>

            <div class="sm:col-span-2 flex flex-col gap-1">
              <label for="pack-go-dark" class="text-xs font-medium">
                Pack remove from cMart (CST)
              </label>
              <input
                id="pack-go-dark"
                v-model="scheduledOffAtLocal"
                type="datetime-local"
                step="3600"
                class="border rounded-md px-2 py-1.5 text-sm"
              />
              <p class="text-[10px] text-gray-500">
                Time must be on the hour. Leave blank to keep this pack listed.
              </p>
            </div>

            <!-- daily purchase limit -->
            <div class="sm:col-span-2 flex flex-col gap-1">
              <label class="text-xs font-medium">Daily purchase limit per user</label>
              <input
                v-model.number="dailyPurchaseLimit"
                type="number"
                min="1"
                placeholder="Leave blank for unlimited"
                class="border rounded-md px-2 py-1.5 text-sm"
                @input="onDailyLimitInput"
              />
              <p class="text-[10px] text-gray-500">
                Max purchases per user per day (8pm–7:59pm CST window). Leave blank for unlimited.
              </p>
            </div>

            <!-- total purchase limit -->
            <div class="sm:col-span-2 flex flex-col gap-1">
              <label class="text-xs font-medium">Total purchase limit per user</label>
              <input
                v-model.number="maxBuysPerUser"
                type="number"
                min="1"
                placeholder="Leave blank for unlimited"
                class="border rounded-md px-2 py-1.5 text-sm"
                @input="onMaxBuysInput"
              />
              <p class="text-[10px] text-gray-500">
                All-time cap on how many times a single user can buy this pack. Never resets. Leave blank for unlimited.
              </p>
            </div>

            <!-- odds mode -->
            <div class="sm:col-span-2 space-y-1">
              <label class="inline-flex items-center gap-2 text-xs font-medium">
                <input v-model="autoBalanceOdds" type="checkbox" />
                Auto-balance odds
              </label>
              <p class="text-[10px] text-gray-500">
                On: odds are computed for you and recomputed on every save, go-live, and sellout.
                Off: set each cToon's odds yourself below (must total 100% per rarity) — they're
                only ever proportionally rescaled, never recomputed, when a sellout drops one.
              </p>
            </div>

            <!-- sell-out behavior -->
            <div class="sm:col-span-2 space-y-1">
              <p class="text-xs font-medium">Pack sell-out behavior</p>
              <div class="flex flex-col gap-1 text-xs text-gray-700">
                <label class="inline-flex items-start gap-2">
                  <input
                    v-model="sellOutBehavior"
                    type="radio"
                    value="REMOVE_ON_ANY_RARITY_EMPTY"
                    class="mt-0.5"
                  />
                  <span>Remove pack when any rarity sells out</span>
                </label>
                <label class="inline-flex items-start gap-2">
                  <input
                    v-model="sellOutBehavior"
                    type="radio"
                    value="KEEP_IF_SINGLE_RARITY_EMPTY"
                    class="mt-0.5"
                  />
                  <span>Keep pack even if a rarity is sold out</span>
                </label>
              </div>
            </div>
          </section>

          <hr />

          <!-- 2️⃣  ADD / REMOVE CTOONS ---------------------------------------- -->
          <section class="space-y-2">
            <h2 class="text-xs font-semibold">Add / remove cToons</h2>
            <div class="flex items-center gap-2">
              <div class="relative flex-1 cto-autocomplete">
                <input
                  ref="searchInput"
                  v-model="search"
                  placeholder="Search cToons…"
                  class="w-full border rounded-md px-2 py-1.5 text-sm"
                  @focus="onInputFocus"
                  @keydown.down.prevent="highlightNext"
                  @keydown.up.prevent="highlightPrev"
                  @keydown.enter.prevent="chooseHighlighted"/>

                <ul v-if="suggestionsOpen && suggestions.length"
                    class="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto rounded-md border border-gray-300 bg-white shadow-lg divide-y">
                  <li v-for="(s,idx) in suggestions" :key="s.id"
                      @mousedown.prevent="toggleSelect(s)"
                      :class="['flex items-center gap-2 px-2 py-1.5 cursor-pointer',
                               idx===highlighted?'bg-blue-50':'hover:bg-gray-50']">
                    <div class="relative shrink-0 w-9 h-9">
                      <img v-if="s.assetPath" :src="s.assetPath"
                           class="w-full h-full object-contain rounded border bg-white"/>
                      <SecondEditionOverlay :ctoon="s"/>
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="truncate font-medium flex flex-wrap items-center gap-1">
                        <span class="truncate">{{ s.name }}</span>
                        <span :class="s.isSecondEdition ? 'edition-badge edition-badge-2nd' : 'edition-badge edition-badge-1st'">
                          {{ s.isSecondEdition ? '2nd Edition' : '1st Edition' }}
                        </span>
                        <span v-if="s.inCmart === false" class="exclusive-badge">Pack Exclusive</span>
                      </p>
                      <p class="text-[10px] text-gray-500">{{ s.rarity }}</p>
                    </div>
                  </li>
                </ul>
              </div>
              <span class="text-[11px] text-gray-600">Selected: {{ selectedCount }}</span>
            </div>
          </section>

          <hr />

          <!-- 3️⃣  GROUPED BY RARITY ------------------------------------------- -->
          <section class="space-y-3">
            <div v-for="(ids, rarity) in grouped" :key="rarity"
                 class="border rounded-md">
              <div class="flex flex-wrap items-center gap-2 bg-gray-100 px-2 py-1.5 rounded-t-md">
                <h3 class="text-xs font-medium">{{ rarity }}</h3>

                <!-- cards / pack -->
                <div class="flex items-center gap-1">
                  <input v-model.number="countsByRarity[rarity].count" type="number"
                         :min="1" :max="ids.length"
                         class="w-14 border rounded px-1 py-0.5 text-xs"/>
                  <span class="text-[10px] text-gray-500">cards</span>
                </div>

                <!-- probability -->
                <div class="flex items-center gap-1">
                  <input v-model.number="countsByRarity[rarity].probabilityPercent" type="number"
                         min="0.01" step="0.01" max="100"
                         class="w-16 border rounded px-1 py-0.5 text-xs"/>
                  <span class="text-[10px] text-gray-500">%</span>
                </div>

                <div v-if="!autoBalanceOdds" class="flex items-center gap-2">
                  <button type="button" @click="splitEvenly(rarity)" class="even-out-btn">
                    Split Evenly
                  </button>
                  <span class="weight-badge" :class="sumWeights(rarity) === 100 ? 'weight-ok' : 'weight-bad'">
                    {{ sumWeights(rarity) }} %
                  </span>
                </div>
              </div>

              <div>
                <div v-for="id in ids" :key="id"
                     class="group-row flex flex-wrap items-center gap-2 px-2 py-1.5">
                  <div class="flex items-center gap-2 flex-1 min-w-[160px]">
                    <div class="relative shrink-0 w-10 h-10">
                      <img v-if="lookup[id]?.assetPath" :src="lookup[id].assetPath"
                           class="w-full h-full object-contain rounded border bg-white"/>
                      <SecondEditionOverlay :ctoon="lookup[id]"/>
                    </div>
                    <div class="min-w-0">
                      <p class="text-xs font-medium flex flex-wrap items-center gap-1">
                        <span class="truncate">{{ lookup[id]?.name }}</span>
                        <span v-if="lookup[id]?.isSecondEdition" class="edition-badge edition-badge-2nd">2nd Edition</span>
                        <span v-if="lookup[id]?.inCmart === false" class="exclusive-badge">Pack Exclusive</span>
                      </p>
                    </div>
                  </div>

                  <div class="flex items-center gap-2 ml-auto">
                    <span v-if="autoBalanceOdds" class="weight-auto-note" title="Computed automatically when the pack is saved">
                      Odds: {{ weights[id] != null ? weights[id] + '% (auto)' : 'auto' }}
                    </span>
                    <div v-else class="flex items-center gap-1">
                      <input v-model.number="weights[id]" type="number" min="0.01" step="0.01" max="100"
                             class="w-16 border rounded px-1 py-0.5 text-xs"/>
                      <span class="text-[10px] text-gray-500">%</span>
                    </div>

                    <button type="button" @click="toggleSelect(lookup[id])"
                            class="text-red-700 hover:underline text-[11px] shrink-0">
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- 4️⃣  SUBMIT ------------------------------------------------------- -->
          <div>
            <button type="submit" :disabled="!allValid"
                    class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed">
              Save Changes
            </button>
          </div>
        </form>
      </template>
    </div>
  </div>
</template>

<script setup>

/* ---------------- imports ---------------- */
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { MIN_ODDS, splitOdds, sumOdds } from '~/utils/packOdds'
import { useRouter, useRoute, useFetch } from '#app'
const uploadResources = useAdminResources()

/* ---------------- route & pack fetch ---------------- */
const route = useRoute()
// Rendered by the admin shell's catch-all route, which passes the
// trailing URL segments as `subPath`. The route.params fallback keeps
// this component usable if it is ever mounted from a real dynamic route.
const props = defineProps({ subPath: { type: Array, default: () => [] } })
const id = props.subPath[0] ?? route.params.id

const { data: packData, pending, error } = await useFetch(`/api/admin/packs/${id}`, {
  key: `pack-${id}`,
  credentials: 'include'
})

const loadedOk = computed(() => !pending.value && !error.value)

/* ---------------- basic meta refs ---------------- */
const name               = ref('')
const price              = ref(0)
const priceDecays        = ref(true)
const description        = ref('')
const inCmart            = ref(false)
const scheduledAtLocal   = ref('')
const scheduledOffAtLocal = ref('')
const sellOutBehavior    = ref('REMOVE_ON_ANY_RARITY_EMPTY')
const autoBalanceOdds    = ref(false)
const dailyPurchaseLimit = ref(null)
const maxBuysPerUser     = ref(null)

function onDailyLimitInput(e) {
  const raw = e.target.value
  dailyPurchaseLimit.value = raw === '' ? null : Math.max(1, Math.floor(Number(raw)))
}

function onMaxBuysInput(e) {
  const raw = e.target.value
  maxBuysPerUser.value = raw === '' ? null : Math.max(1, Math.floor(Number(raw)))
}

/* ---------------- thumbnail upload ---------------- */
const fileInput    = ref(null)
const imagePreview = ref('')
const newImageFile = ref(null)
function onFile (e) {
  const file = e.target.files[0]
  if (!file) return
  if (!['image/png','image/jpeg'].includes(file.type)) {
    alert('Only PNG or JPEG images are allowed')
    fileInput.value.value = ''
    return
  }
  newImageFile.value = file
  // Revoke the previous preview before replacing it: each object URL pins
  // its whole Blob in memory until revoked or the document unloads.
  if (imagePreview.value?.startsWith('blob:')) URL.revokeObjectURL(imagePreview.value)
  imagePreview.value = uploadResources.objectUrl(file)
}

function centralDateTimeValue(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    hour12: false
  }).formatToParts(date)
  const map = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]))
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`
}

function normalizeToHour(value) {
  if (!value) return ''
  const [date, time] = String(value).split('T')
  if (!date || !time) return value
  const [hour] = time.split(':')
  if (!hour) return value
  return `${date}T${hour}:00`
}

watch(scheduledAtLocal, (value) => {
  const normalized = normalizeToHour(value)
  if (normalized !== value) scheduledAtLocal.value = normalized
})

watch(scheduledOffAtLocal, (value) => {
  const normalized = normalizeToHour(value)
  if (normalized !== value) scheduledOffAtLocal.value = normalized
})

/* ---------------- rarity / cToon state ------------ */
const rarities = ['Common','Uncommon','Rare','Very Rare','Crazy Rare']
const countsByRarity = reactive(
  Object.fromEntries(rarities.map(r => [r,{ count:0, probabilityPercent:100 }]))
)
const rarityConfigs = computed(() =>
  Object.entries(countsByRarity)
        .filter(([,c]) => c.count>0)
        .map(([rarity,c]) => ({ rarity, count:c.count, probabilityPercent:c.probabilityPercent }))
)

/* cToon collections */
const ctoons        = ref([])
const lookup        = ref({})
const selectedIds   = ref([])
const weights       = ref({})
const selectedCount = computed(() => selectedIds.value.length)

/* group by rarity */
const grouped = computed(() => {
  const m = {}
  for (const id of selectedIds.value) {
    const c = lookup.value[id]
    if (!c) continue                // ← skip any ID we don’t know about
    const r = c.rarity
    ;(m[r] ||= []).push(id)
  }
  return m
})

/* ------------- autocomplete -------------------- */
const search          = ref('')
const searchInput     = ref(null)
const suggestionsOpen = ref(false)
const highlighted     = ref(-1)

const suggestions = computed(() => {
  const t = search.value.toLowerCase().trim()
  let list = ctoons.value.filter(c => !selectedIds.value.includes(c.id))
  if (t) list = list.filter(c => c.name.toLowerCase().includes(t))
  return list.slice(0,50)
})

function onInputFocus () { suggestionsOpen.value = true }
watch(search, () => { suggestionsOpen.value = true })

function highlightNext () {
  if (suggestions.value.length)
    highlighted.value = (highlighted.value+1)%suggestions.value.length
}
function highlightPrev () {
  if (suggestions.value.length)
    highlighted.value = (highlighted.value-1+suggestions.value.length)%suggestions.value.length
}
function chooseHighlighted () {
  if (highlighted.value>=0) toggleSelect(suggestions.value[highlighted.value])
}

function toggleSelect (cto) {
  const { id } = cto
  const idx = selectedIds.value.indexOf(id)
  if (idx === -1) {
    selectedIds.value.push(id)
    // No DB weight yet for a cToon just added: auto mode shows "auto" until saved; manual mode
    // starts it at 0 so the admin has to set it before the rarity can total 100%.
    if (autoBalanceOdds.value) delete weights.value[id]
    else weights.value[id] = 0
  } else {
    selectedIds.value.splice(idx,1)
    delete weights.value[id]
  }
  search.value       = ''
  suggestionsOpen.value = false
  highlighted.value  = -1
  searchInput.value?.blur()
}

/* ------------- manual-mode weight helpers (only used when autoBalanceOdds is off) ------- */
const sumWeights = rarity => sumOdds((grouped.value[rarity] || []).map(id => weights.value[id] || 0))
function splitEvenly(rarity) {
  const ids = grouped.value[rarity] || []
  if (!ids.length) return
  const shares = splitOdds(100, ids.length)
  ids.forEach((id, i) => { weights.value[id] = shares[i] })
}

function handleOutsideClick(e) {
  if (!e.target.closest('.cto-autocomplete'))
    suggestionsOpen.value = false
}
if (process.client) window.addEventListener('click', handleOutsideClick)
onBeforeUnmount(() => {
  if (process.client) window.removeEventListener('click', handleOutsideClick)
})

/* ------------- load cToons & hydrate ------------ */
const router = useRouter()

onMounted(async () => {
  try {
    const all = await $fetch('/api/admin/ctoon-pool',{ credentials:'include' })
    ctoons.value = all
    lookup.value = Object.fromEntries(all.map(c=>[c.id,c]))

    if (!packData.value) return
    const p = packData.value

    /* base meta */
    name.value        = p.name
    price.value       = p.price
    // Only an explicit false turns decay off, so a pack predating the column keeps decaying.
    priceDecays.value = p.priceDecays !== false
    description.value = p.description
    inCmart.value     = p.inCmart
    sellOutBehavior.value    = p.sellOutBehavior || 'REMOVE_ON_ANY_RARITY_EMPTY'
    // Only an explicit true turns auto-balance on — manual is the default.
    autoBalanceOdds.value    = p.autoBalanceOdds === true
    dailyPurchaseLimit.value = p.dailyPurchaseLimit ?? null
    maxBuysPerUser.value     = p.maxBuysPerUser ?? null
    imagePreview.value= p.imagePath
    scheduledAtLocal.value = p.scheduledAt ? centralDateTimeValue(new Date(p.scheduledAt)) : ''
    scheduledOffAtLocal.value = p.scheduledOffAt ? centralDateTimeValue(new Date(p.scheduledOffAt)) : ''

    /* rarity configs */
    p.rarityConfigs.forEach(rc => {
      countsByRarity[rc.rarity] = {
        count: rc.count,
        probabilityPercent: rc.probabilityPercent ?? 100
      }
    })

    /* cToon options & their last-computed weights (read-only display only, see the
       "Odds: ... (auto)" note next to each row) */
    p.ctoonOptions.forEach(o => {
      selectedIds.value.push(o.ctoonId)
      weights.value[o.ctoonId] = o.weight
    })
  } catch (err) { console.error('Load error',err) }
})

/* ------------- validation / submit ------------- */
const countsValid = computed(() =>
  Object.entries(grouped.value).every(([r,ids]) =>
    !ids.length || (
      countsByRarity[r].count >= 1 &&
      countsByRarity[r].count <= ids.length &&
      countsByRarity[r].probabilityPercent >= MIN_ODDS &&
      countsByRarity[r].probabilityPercent <= 100
    )
  ) && rarityConfigs.value.some(r=>r.probabilityPercent===100)
)

const weightsValid = computed(() =>
  autoBalanceOdds.value ||
  Object.keys(grouped.value).every(r => sumWeights(r) === 100)
)
const allValid = computed(() => countsValid.value && selectedIds.value.length > 0 && weightsValid.value)

async function submit () {
  if (!allValid.value) return
  const form = new FormData()
  form.append('meta', JSON.stringify({
    name: name.value.trim(),
    price: price.value,
    priceDecays: priceDecays.value,
    description: description.value,
    inCmart: inCmart.value,
    scheduledAtLocal: scheduledAtLocal.value || '',
    scheduledOffAtLocal: scheduledOffAtLocal.value || '',
    sellOutBehavior: sellOutBehavior.value,
    dailyPurchaseLimit: dailyPurchaseLimit.value,
    maxBuysPerUser: maxBuysPerUser.value,
    rarityConfigs: rarityConfigs.value,
    autoBalanceOdds: autoBalanceOdds.value,
    // When auto-balancing, weight is computed server-side from remaining supply (see
    // utils/packOddsBalance.js) and whatever's sent here is ignored.
    ctoonOptions: selectedIds.value.map(id => ({
      ctoonId: id,
      ...(autoBalanceOdds.value ? {} : { weight: weights.value[id] })
    }))
  }))
  if (newImageFile.value) form.append('image', newImageFile.value)

  try {
    await $fetch(`/api/admin/packs/${id}`,{
      method:'PATCH',
      body: form,
      credentials:'include'
    })
    router.push('/admin/packs')
  } catch (err) {
    console.error(err)
    alert('Failed to save pack')
  }
}
</script>

<style scoped>
.cto-autocomplete ul { z-index: 60; }
.weight-auto-note {
  @apply inline-block rounded px-1.5 py-0 text-[10px] font-medium bg-gray-100 text-gray-500 whitespace-nowrap;
}
.weight-badge { @apply inline-block rounded px-1.5 py-0 text-[10px] font-medium; }
.weight-ok  { @apply bg-green-100 text-green-700; }
.weight-bad { @apply bg-red-100 text-red-700; }
.even-out-btn { @apply text-[11px] font-semibold text-blue-700 border border-blue-300 rounded-md px-2 py-0.5 hover:bg-blue-100 whitespace-nowrap; }
.edition-badge {
  display: inline-block;
  flex-shrink: 0;
  font-size: 0.55rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  padding: 1px 5px;
  border-radius: 10px;
}
.edition-badge-2nd { background: #7c3aed; color: #fff; }
.edition-badge-1st { background: #e5e7eb; color: #374151; }
.exclusive-badge {
  display: inline-block;
  flex-shrink: 0;
  font-size: 0.55rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  padding: 1px 5px;
  border-radius: 10px;
  background: #d97706;
  color: #fff;
}
.group-row:not(:last-child){ border-bottom:1px solid theme('colors.gray.200'); }
input[type='number']{ min-width:3.5rem; }
</style>
