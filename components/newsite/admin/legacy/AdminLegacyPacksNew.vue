<template>

  <div class="bg-gray-50 text-xs">
    <div class="px-2 py-2 max-w-4xl mx-auto">
      <!-- 🡐 Back & Title -->
      <div class="flex items-center gap-3 mb-3">
        <NuxtLink
          to="/admin/packs"
          class="text-blue-700 hover:underline text-xs"
        >
          ← Back to Packs
        </NuxtLink>
        <h1 class="text-base font-semibold">Create a New Pack</h1>
      </div>

      <!-- ✨ Intro -->
      <p class="text-[11px] text-gray-600 mb-3">
        Decide how many cards of each rarity the pack grants, then pick the eligible
        cToons. By default you type each cToon's odds in yourself. Turn on auto-balance to
        have drop odds computed automatically from each cToon's remaining supply instead —
        and recomputed again every time this pack is edited, goes live, or a cToon in it
        sells out — so every cToon in a rarity tends to run out around the same time.
      </p>

      <!-- ╭──────────────────────── PACK FORM ─────────────────────────╮ -->
      <form
        @submit.prevent="submit"
        class="space-y-4 bg-white rounded border p-3"
      >
        <!-- 1️⃣  BASIC INFO --------------------------------------------------- -->
        <section class="grid sm:grid-cols-2 gap-3">
          <!-- Name -->
          <div class="flex flex-col gap-1">
            <label for="pack-name" class="text-xs font-medium">
              Pack name <span class="text-red-500">*</span>
            </label>
            <input
              id="pack-name"
              v-model="name"
              type="text"
              placeholder="e.g. Spring Starter Pack"
              class="border rounded-md px-2 py-1.5 text-sm"
              required
            />
          </div>

          <!-- Price -->
          <div class="flex flex-col gap-1">
            <label for="pack-price" class="text-xs font-medium">
              Price (points) <span class="text-red-500">*</span>
            </label>
            <input
              id="pack-price"
              v-model.number="price"
              type="number"
              min="0"
              placeholder="900"
              class="border rounded-md px-2 py-1.5 text-sm"
              required
            />
            <label class="flex items-start gap-2 mt-1 cursor-pointer">
              <input v-model="priceDecays" type="checkbox" class="mt-0.5" />
              <span class="text-xs select-none">
                Price drops over time
                <span class="block text-[10px] text-gray-500">
                  On: the cMart price falls the longer the pack is listed, using the decay settings
                  in Global Settings. Off: the price stays exactly as set above.
                </span>
              </span>
            </label>
          </div>

          <!-- Description -->
          <div class="sm:col-span-2 flex flex-col gap-1">
            <label for="pack-desc" class="text-xs font-medium">Short description</label>
            <textarea
              id="pack-desc"
              v-model="description"
              rows="3"
              placeholder="A curated set perfect for new collectors!"
              class="border rounded-md px-2 py-1.5 text-sm"
            ></textarea>
          </div>

          <!-- Thumbnail upload -->
          <div class="sm:col-span-2 flex flex-col gap-1">
            <label for="pack-img" class="text-xs font-medium">
              Thumbnail image (PNG or JPEG) <span class="text-red-500">*</span>
            </label>
            <input
              id="pack-img"
              ref="fileInput"
              type="file"
              accept="image/png,image/jpeg"
              class="text-xs"
              @change="onFile"
            />
            <p class="text-[10px] text-gray-500">
              Square image ≥ 400 px. Smaller images will be up-scaled.
            </p>

            <!-- preview -->
            <img
              v-if="imagePreview"
              :src="imagePreview"
              alt="Preview"
              class="mt-1 w-20 h-20 object-cover rounded border"
            />
          </div>

          <!-- Visibility toggle -->
          <div class="flex items-start gap-2 sm:col-span-2">
            <input
              id="incmart"
              v-model="inCmart"
              type="checkbox"
              class="mt-0.5"
            />
            <label for="incmart" class="select-none text-xs">
              List in cMart (uncheck to save as draft).
            </label>
          </div>

          <!-- Go live date/time -->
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

          <!-- Go dark date/time -->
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

          <!-- Daily purchase limit -->
          <div class="sm:col-span-2 flex flex-col gap-1">
            <label for="daily-limit" class="text-xs font-medium">Daily purchase limit per user</label>
            <input
              id="daily-limit"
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

          <!-- Total purchase limit -->
          <div class="sm:col-span-2 flex flex-col gap-1">
            <label for="max-buys" class="text-xs font-medium">Total purchase limit per user</label>
            <input
              id="max-buys"
              v-model.number="maxBuysPerUser"
              type="number"
              min="1"
              :placeholder="`Default: ${globalDefaultMaxBuys ?? 5}`"
              class="border rounded-md px-2 py-1.5 text-sm"
              @input="onMaxBuysInput"
            />
            <p class="text-[10px] text-gray-500">
              All-time cap on how many times a single user can buy this pack. Never resets. Leave blank to use the site default.
            </p>
          </div>

          <!-- Odds mode -->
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

          <!-- Sell-out behavior -->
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

        <!-- 2️⃣  SEARCH / ADD CTOONS ---------------------------------------- -->
        <section class="space-y-2">
          <h2 class="text-xs font-semibold">Add cToons</h2>

          <!-- NEW: Add by Set -->
          <div class="flex items-center gap-2">
            <div class="relative flex-1 set-autocomplete">
              <input
                id="set-name-input"
                ref="setInput"
                v-model="setSearch"
                type="text"
                placeholder="Type a Set name…"
                class="w-full border rounded-md px-2 py-1.5 text-sm"
                @focus="onSetFocus"
                @keydown.down.prevent="setHighlightNext"
                @keydown.up.prevent="setHighlightPrev"
                @keydown.enter.prevent="addSetViaKeyboard"
              />
              <!-- dropdown -->
              <ul
                v-if="setSuggestionsOpen && setSuggestions.length"
                class="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto rounded-md border border-gray-300 bg-white shadow-lg divide-y"
              >
                <li
                  v-for="(s, idx) in setSuggestions"
                  :key="s"
                  @mousedown.prevent="selectSetSuggestion(s)"
                  :class="[
                    'flex items-center gap-2 px-2 py-1.5 cursor-pointer',
                    idx === setHighlighted ? 'bg-blue-50' : 'hover:bg-gray-50'
                  ]"
                >
                  <div class="flex-1 truncate">
                    <p class="truncate font-medium">{{ s }}</p>
                  </div>
                </li>
              </ul>
            </div>

            <button
              type="button"
              @click="addSetToSelection"
              class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
              :title="'Add all Common/Uncommon/Rare/Very Rare from the Set'"
            >
              Add Set
            </button>
          </div>
          <p class="text-[10px] text-gray-500">
            Only Common, Uncommon, Rare, and Very Rare are added from the Set.
          </p>

          <!-- Existing single cToon autocomplete -->
          <p class="text-[10px] text-gray-500">
            Leave the box empty then press <kbd>↓</kbd> / <kbd>↑</kbd> to browse all cToons.
            Already-selected cToons are hidden.
          </p>

          <div class="flex items-center gap-2">
            <div class="relative flex-1 cto-autocomplete">
              <input
                ref="searchInput"
                v-model="search"
                type="text"
                placeholder="Search cToons…"
                class="w-full border rounded-md px-2 py-1.5 text-sm"
                @focus="onInputFocus"
                @keydown.down.prevent="highlightNext"
                @keydown.up.prevent="highlightPrev"
                @keydown.enter.prevent="chooseHighlighted"
              />

              <!-- dropdown -->
              <ul
                v-if="suggestionsOpen && suggestions.length"
                class="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto rounded-md border border-gray-300 bg-white shadow-lg divide-y"
              >
                <li
                  v-for="(s, idx) in suggestions"
                  :key="s.id"
                  @mousedown.prevent="toggleSelect(s)"
                  :class="[
                    'flex items-center gap-2 px-2 py-1.5 cursor-pointer',
                    idx === highlighted ? 'bg-blue-50' : 'hover:bg-gray-50'
                  ]"
                >
                  <img
                    v-if="s.assetPath"
                    :src="s.assetPath"
                    class="w-7 h-7 object-cover rounded border"
                  />
                  <div class="flex-1 truncate">
                    <p class="truncate font-medium flex items-center gap-1">
                      <span class="truncate">{{ s.name }}</span>
                      <span :class="s.isSecondEdition ? 'edition-badge edition-badge-2nd' : 'edition-badge edition-badge-1st'">
                        {{ s.isSecondEdition ? '2nd Edition' : '1st Edition' }}
                      </span>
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

        <!-- 3️⃣  SELECTED CTOONS GROUPED BY RARITY --------------------------- -->
        <section class="space-y-3">
          <div
            v-for="(ids, rarity) in grouped"
            :key="rarity"
            class="border rounded-md"
          >
            <!-- header -->
            <div class="flex items-center justify-between bg-gray-100 px-2 py-1.5 rounded-t-md">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium">{{ rarity }}</h3>

                <!-- cards per pack -->
                <div class="flex items-center gap-1">
                  <input
                    v-model.number="countsByRarity[rarity].count"
                    type="number"
                    :min="1"
                    :max="ids.length"
                    class="w-14 border rounded px-1 py-0.5 text-xs"
                    :title="'How many ' + rarity + ' cards per pack (1–' + ids.length + ')'"
                  />
                  <span class="text-[10px] text-gray-500">cards</span>
                </div>

                <!-- probability percent -->
                <div class="flex items-center gap-1 ml-2">
                  <input
                    v-model.number="countsByRarity[rarity].probabilityPercent"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max="100"
                    class="w-16 border rounded px-1 py-0.5 text-xs"
                    :title="'Probability of receiving ' + rarity + ' (0.01%–100%)'"
                  />
                  <span class="text-[10px] text-gray-500">%</span>
                </div>
              </div>

              <div v-if="!autoBalanceOdds" class="flex items-center gap-2">
                <button
                  type="button"
                  @click="splitEvenly(rarity)"
                  class="even-out-btn"
                >
                  Split Evenly
                </button>
                <span
                  class="weight-badge"
                  :class="sumWeights(rarity) === 100 ? 'weight-ok' : 'weight-bad'"
                >
                  {{ sumWeights(rarity) }} %
                </span>
              </div>
            </div>

            <!-- rows -->
            <div>
              <div
                v-for="id in ids"
                :key="id"
                class="group-row flex items-center gap-2 px-2 py-1.5"
              >
                <img
                  v-if="lookup[id]?.assetPath"
                  :src="lookup[id].assetPath"
                  class="w-8 h-8 object-cover rounded border"
                />
                <div class="flex-1 truncate">
                  <p class="truncate font-medium flex items-center gap-1 text-xs">
                    <span class="truncate">{{ lookup[id]?.name }}</span>
                    <span v-if="lookup[id]?.isSecondEdition" class="edition-badge edition-badge-2nd">2nd Edition</span>
                  </p>
                </div>

                <!-- auto-computed odds (not editable — see intro copy above) -->
                <span v-if="autoBalanceOdds" class="weight-auto-note" title="Computed automatically when the pack is saved">
                  Odds: auto
                </span>
                <div v-else class="flex items-center gap-1">
                  <input
                    v-model.number="weights[id]"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max="100"
                    class="w-16 border rounded px-1 py-0.5 text-xs"
                  />
                  <span class="text-[10px] text-gray-500">%</span>
                </div>

                <!-- remove -->
                <button
                  type="button"
                  @click="toggleSelect(lookup[id])"
                  class="text-red-700 hover:underline text-[11px]"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 4️⃣  SUBMIT ------------------------------------------------------ -->
        <div>
          <button
            type="submit"
            :disabled="!allValid || !imageFile"
            :title="submitTooltip"
            class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
          >
            Create Pack
          </button>
        </div>
      </form>
      <!-- ╰──────────────────────────────────────────────────────────────────╯ -->
    </div>
  </div>
</template>

<script setup>

// Meta & imports
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { MIN_ODDS, splitOdds, sumOdds } from '~/utils/packOdds'
import { useRouter } from '#app'
const uploadResources = useAdminResources()

// 1️⃣ Basic pack fields
const name        = ref('')
const price       = ref(900)
const priceDecays = ref(true)
const description = ref('')
const inCmart     = ref(false)
const scheduledAtLocal    = ref('')
const scheduledOffAtLocal = ref('')
const sellOutBehavior     = ref('REMOVE_ON_ANY_RARITY_EMPTY')
const autoBalanceOdds     = ref(false)
const weights             = reactive({})
const dailyPurchaseLimit  = ref(5)
const maxBuysPerUser      = ref(null)
const globalDefaultMaxBuys = ref(null)

function onDailyLimitInput(e) {
  const raw = e.target.value
  dailyPurchaseLimit.value = raw === '' ? null : Math.max(1, Math.floor(Number(raw)))
}
function onMaxBuysInput(e) {
  const raw = e.target.value
  maxBuysPerUser.value = raw === '' ? null : Math.max(1, Math.floor(Number(raw)))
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

// 2️⃣ Thumbnail upload
const fileInput    = ref(null)
const imageFile    = ref(null)
const imagePreview = ref('')
function onFile(e) {
  const file = e.target.files[0]
  if (!file) return
  if (!['image/png','image/jpeg'].includes(file.type)) {
    alert('Only PNG or JPEG images are allowed.')
    fileInput.value.value = ''
    return
  }
  imageFile.value    = file
  // Revoke the previous preview before replacing it: each object URL pins
  // its whole Blob in memory until revoked or the document unloads.
  if (imagePreview.value?.startsWith('blob:')) URL.revokeObjectURL(imagePreview.value)
  imagePreview.value = uploadResources.objectUrl(file)
}

// 3️⃣ Rarity counts
const countsByRarity = reactive({
  Common:      { count: 4, probabilityPercent: 100 },
  Uncommon:    { count: 2, probabilityPercent: 100 },
  Rare:        { count: 1, probabilityPercent: 100 },
  'Very Rare': { count: 1, probabilityPercent: 25 },
  'Crazy Rare':{ count: 1, probabilityPercent: 10 }
})
const rarityConfigs = computed(() =>
  Object.entries(countsByRarity)
    .filter(([rarity,cfg]) => cfg.count > 0 && (grouped.value[rarity]||[]).length > 0)
    .map(([rarity,cfg]) => ({
      rarity,
      count: cfg.count,
      probabilityPercent: cfg.probabilityPercent
    }))
)

// 4️⃣ cToon pool & selection
const ctoons        = ref([])
const lookup        = ref({})
const search        = ref('')
const searchInput   = ref(null)
const selectedIds   = ref([])
const selectedCount = computed(() => selectedIds.value.length)

const grouped = computed(() => {
  const map = {}
  for (const id of selectedIds.value) {
    const r = lookup.value[id]?.rarity || 'Unknown'
    if (!map[r]) map[r] = []
    map[r].push(id)
  }
  return map
})

// 5️⃣ Autocomplete & selection (single cToon)
const suggestionsOpen = ref(false)
const highlighted     = ref(-1)
const suggestions = computed(() => {
  const term = search.value.toLowerCase().trim()
  let list = ctoons.value.filter(c => !selectedIds.value.includes(c.id))
  if (term) list = list.filter(c => c.name.toLowerCase().includes(term))
  return list.slice(0, 50)
})
function onInputFocus() { suggestionsOpen.value = true }
watch(search, () => { suggestionsOpen.value = true })
function highlightNext() {
  if (!suggestions.value.length) return
  highlighted.value = (highlighted.value + 1) % suggestions.value.length
}
function highlightPrev() {
  if (!suggestions.value.length) return
  highlighted.value =
    (highlighted.value - 1 + suggestions.value.length) % suggestions.value.length
}
function chooseHighlighted() {
  if (highlighted.value >= 0) toggleSelect(suggestions.value[highlighted.value])
}
function toggleSelect(cto) {
  const { id } = cto
  const idx = selectedIds.value.indexOf(id)
  if (idx === -1) {
    selectedIds.value.push(id)
    weights[id] = 0
  } else {
    selectedIds.value.splice(idx, 1)
    delete weights[id]
  }
  suggestionsOpen.value = false
  highlighted.value     = -1
  searchInput.value?.blur()
}

/* ------------- manual-mode weight helpers (only used when autoBalanceOdds is off) ------- */
const sumWeights = rarity => sumOdds((grouped.value[rarity] || []).map(id => weights[id] || 0))
function splitEvenly(rarity) {
  const ids = grouped.value[rarity] || []
  if (!ids.length) return
  const shares = splitOdds(100, ids.length)
  ids.forEach((id, i) => { weights[id] = shares[i] })
}

// 6️⃣ NEW: Set picker + bulk add by Set
const sets                 = ref([])
const setSearch            = ref('')
const setInput             = ref(null)
const setSuggestionsOpen   = ref(false)
const setHighlighted       = ref(-1)
const allowedSetRarities   = new Set(['Common','Uncommon','Rare','Very Rare'])

const setSuggestions = computed(() => {
  const term = setSearch.value.trim().toLowerCase()
  if (term.length < 3) return []
  const list = sets.value.filter(s => s && s.toLowerCase().includes(term))
  return list.slice(0, 50)
})
function onSetFocus() { setSuggestionsOpen.value = true }
watch(setSearch, () => { setSuggestionsOpen.value = setSearch.value.trim().length >= 3 })

function setHighlightNext() {
  if (!setSuggestions.value.length) return
  setHighlighted.value = (setHighlighted.value + 1) % setSuggestions.value.length
}
function setHighlightPrev() {
  if (!setSuggestions.value.length) return
  setHighlighted.value =
    (setHighlighted.value - 1 + setSuggestions.value.length) % setSuggestions.value.length
}
function selectSetSuggestion(s) {
  setSearch.value = s
  addSetToSelection()
}
function addSetViaKeyboard() {
  if (setHighlighted.value >= 0) {
    selectSetSuggestion(setSuggestions.value[setHighlighted.value])
  } else {
    addSetToSelection()
  }
}
function addSetToSelection() {
  const raw = setSearch.value.trim()
  if (!raw) return

  const canonical =
    sets.value.find(s => s && s.toLowerCase() === raw.toLowerCase()) || raw

  const addables = ctoons.value.filter(c =>
    c.set === canonical &&
    allowedSetRarities.has(c.rarity) &&
    !selectedIds.value.includes(c.id)
  )

  if (!addables.length) {
    alert('No eligible cToons found in that Set.')
    return
  }

  // add ids
  addables.forEach(c => { selectedIds.value.push(c.id); weights[c.id] = 0 })

  setSuggestionsOpen.value = false
  setHighlighted.value = -1
  setInput.value?.blur()
}

// Close dropdowns on outside click
function handleOutsideClick(e) {
  if (!e.target.closest('.cto-autocomplete')) suggestionsOpen.value = false
  if (!e.target.closest('.set-autocomplete')) setSuggestionsOpen.value = false
}
if (process.client) window.addEventListener('click', handleOutsideClick)
onBeforeUnmount(() => {
  if (process.client) window.removeEventListener('click', handleOutsideClick)
})

// 7️⃣ Validation
const countsValid = computed(() =>
  Object.entries(grouped.value).every(([r,ids]) =>
    !ids.length ||
    (
      countsByRarity[r].count >= 1 && countsByRarity[r].count <= ids.length &&
      countsByRarity[r].probabilityPercent >= MIN_ODDS && countsByRarity[r].probabilityPercent <= 100
    )
  ) && rarityConfigs.value.some(r => r.probabilityPercent === 100)
)
const weightsValid = computed(() =>
  autoBalanceOdds.value ||
  Object.keys(grouped.value).every(r => sumWeights(r) === 100)
)
const allValid = computed(() => Object.keys(grouped.value).length > 0 && weightsValid.value)
const submitTooltip = computed(() => {
  if (!imageFile.value) return 'Thumbnail image required'
  if (!countsValid.value) return 'Ensure at least one rarity has 100% and others 0.01–100%'
  if (Object.keys(grouped.value).length === 0) return 'Select at least one cToon'
  if (!weightsValid.value) return 'Each rarity\'s odds must total exactly 100%'
  return ''
})

// 8️⃣ Fetch data
onMounted(async () => {
  try {
    const data = await $fetch('/api/admin/ctoon-pool')
    ctoons.value = data
    lookup.value = Object.fromEntries(data.map(c => [c.id, c]))
  } catch (err) {
    console.error('Failed to load cToons', err)
  }

  try {
    const setNames = await $fetch('/api/admin/sets')
    sets.value = (setNames || []).filter(Boolean).sort((a,b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    )
  } catch (err) {
    console.error('Failed to load Sets', err)
  }

  try {
    const cfg = await $fetch('/api/admin/global-config', { credentials: 'include' })
    globalDefaultMaxBuys.value = cfg?.packMaxDefaultBuysPerUser ?? 5
  } catch {
    globalDefaultMaxBuys.value = 5
  }
})

// 9️⃣ Submit
const router = useRouter()
async function submit() {
  if (!allValid.value || !countsValid.value || !imageFile.value) return
  const form = new FormData()
  const meta = {
    name: name.value,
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
      ...(autoBalanceOdds.value ? {} : { weight: weights[id] })
    }))
  }
  form.append('meta', JSON.stringify(meta))
  form.append('image', imageFile.value)
  try {
    await $fetch('/api/admin/packs', { method: 'POST', body: form })
    router.push('/admin/packs')
  } catch (err) {
    console.error(err)
    alert('Failed to create pack')
  }
}
</script>

<style scoped>
/* dropdown above modals */
.cto-autocomplete ul,
.set-autocomplete ul {
  z-index: 60;
}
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
.group-row:not(:last-child) {
  border-bottom: 1px solid theme('colors.gray.200');
}
input[type='number'] {
  min-width: 4rem;
}
</style>
