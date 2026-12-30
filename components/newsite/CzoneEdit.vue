<template>
  <div class="czew">

    <!-- ── Tabs ── -->
    <div class="czew-tabs">
      <button
        v-for="tab in TABS" :key="tab.id"
        class="czew-tab" :class="{ active: activeTab === tab.id }"
        @click="activeTab = tab.id"
      >{{ tab.label }}</button>
    </div>

    <!-- ── cToons panel ── -->
    <div v-show="activeTab === 'ctoons'" class="czew-panel">
      <div class="czew-filters">
        <div class="czew-search">
          <span class="czew-search-icon">&#9906;</span>
          <input type="text" v-model="search" placeholder="Search…" />
        </div>
        <div class="czew-rarity-grid">
          <button
            v-for="r in RARITIES" :key="r.value"
            class="czew-rb" :class="[r.cls, { active: activeRarities.includes(r.value) }]"
            @click="toggleRarity(r.value)"
          >{{ r.label }}</button>
        </div>
        <select class="czew-select" v-model="selectedSeries">
          <option value="">All Series</option>
          <option v-for="s in seriesList" :key="s" :value="s">{{ s }}</option>
        </select>

        <div class="czew-toggle-row">
          <label class="czew-toggle">
            <input type="checkbox" v-model="hideOgGtoons" />
            <span>Hide OG gToons</span>
          </label>
          <label class="czew-toggle">
            <input type="checkbox" v-model="hidePokemon" />
            <span>Hide Pokémon</span>
          </label>
        </div>

        <div class="czew-sort-row">
          <select class="czew-select" v-model="sortField">
            <option value="name">Name</option>
            <option value="value">Value</option>
            <option value="releaseDate">Release Date</option>
            <option value="cMoon">cMoon</option>
          </select>
          <button class="czew-sort-dir" type="button" @click="sortAsc = !sortAsc">
            {{ sortAsc ? '▲' : '▼' }}
          </button>
        </div>
      </div>

      <div class="czew-grid" ref="gridEl">
        <template v-if="cz.loadingCollection">
          <div v-for="n in 12" :key="n" class="czew-skel czew-skel-toon" aria-hidden="true"></div>
        </template>
        <template v-else>
          <div
            v-for="c in visibleCollection" :key="c.id"
            class="czew-toon-wrap"
            @mousedown.prevent="startDrag(c, $event)"
            @touchstart="onToonTouchStart(c, $event)"
            @touchend="onToonTouchEnd(c, $event)"
          >
            <CtoonImage :ctoon="c" :alt="c.name" :title="c.name" draggable="false" class="czew-toon" />
            <SecondEditionOverlay :ctoon="c" />
          </div>
          <div v-if="!filteredCollection.length" class="czew-empty" style="grid-column:1/-1">No cToons found.</div>
          <!-- Progressive rendering: the grid shows PAGE_SIZE tiles at a time; this sentinel scrolling
               into view (see the IntersectionObserver below) renders the next page. -->
          <div v-if="hasMore" ref="sentinelEl" class="czew-sentinel" aria-hidden="true"></div>
        </template>
      </div>
    </div>

    <!-- ── Background panel ── -->
    <div v-show="activeTab === 'bg'" class="czew-panel">
      <!-- cMoon-affinity cZone border: only shown to a member who's actually earned one (see
           User.ownedBorders, populated by /api/auth/me). Purely a display toggle — checking a
           box here just re-POSTs whichever cMoonId (or null), plus cz.activeZone, to
           /api/czone/border, the same endpoint the viewer-mode equip picker in MyCzone.vue's
           topbar already uses; only one can be equipped at a time PER ZONE — switching the zone
           tab (MyCzone.vue's cz-zone-tab buttons, still visible in build mode) changes which
           zone this whole block is editing. -->
      <div v-if="ownedBorders.length" class="czew-border-block">
        <div class="czew-border-label">cZone Border (Zone {{ cz.activeZone + 1 }})</div>
        <label v-for="b in ownedBorders" :key="b.cMoonId" class="czew-border-row">
          <input
            type="checkbox"
            :checked="equippedBorderCMoonId === b.cMoonId"
            :disabled="borderSaving"
            @change="toggleBorder(b.cMoonId, $event.target.checked)"
          />
          <span class="czew-border-swatch" :style="{ background: b.color }"></span>
          <span class="czew-border-name">{{ b.name }}</span>
        </label>
        <p v-if="borderError" class="czew-border-error">{{ borderError }}</p>
      </div>

      <!-- cMoon-affinity cZone glow: same shape as the border block above, but its own
           independent equip choice — checking a glow box here always clears any equipped
           border for the SAME zone (and vice versa), enforced server-side by /api/czone/glow
           and border.post.js, so at most one of the two is ever equipped per zone. A member can
           own both at once; this list and the border list above just each reflect whichever one
           (if either) the active zone currently has equipped, refreshed via
           useCzoneActions().refreshZone() after every change. -->
      <div v-if="ownedGlows.length" class="czew-border-block">
        <div class="czew-border-label">cZone Glow (Zone {{ cz.activeZone + 1 }})</div>
        <label v-for="g in ownedGlows" :key="g.cMoonId" class="czew-border-row">
          <input
            type="checkbox"
            :checked="equippedGlowCMoonId === g.cMoonId"
            :disabled="glowSaving"
            @change="toggleGlow(g.cMoonId, $event.target.checked)"
          />
          <span class="czew-border-swatch" :style="{ background: g.color }"></span>
          <span class="czew-border-name">{{ g.name }}</span>
        </label>
        <p v-if="glowError" class="czew-border-error">{{ glowError }}</p>
      </div>

      <div class="czew-bg-grid">
        <template v-if="cz.loadingBackgrounds">
          <div v-for="n in 6" :key="n" class="czew-skel czew-skel-bg" aria-hidden="true"></div>
        </template>
        <template v-else>
          <CtoonImage
            v-for="bg in cz.backgrounds" :key="bg.id"
            :ctoon="bg" :src="bg.imagePath"
            :alt="bg.label || bg.filename"
            class="czew-bg-item"
            :class="{ 'czew-bg-active': (currentZoneBg || '').split('/').pop() === bg.filename }"
            @click="selectBg(bg)" />
          <div v-if="!cz.backgrounds.length" class="czew-empty" style="grid-column:1/-1">No backgrounds available.</div>
        </template>
      </div>
    </div>

    <!-- ── Actions ── -->
    <div class="czew-actions">
      <button class="czew-btn czew-save" :disabled="cz.saving" @click="$emit('save')">
        {{ cz.saving ? 'Saving…' : 'Save' }}
      </button>
      <button class="czew-btn czew-clear" @click="$emit('clear')">Remove All</button>
    </div>

  </div>
</template>

<script setup>
import CtoonImage from '@/components/CtoonImage.vue'
import { isPokemonSeries } from '@/utils/pokemonSeriesAliases.js'
defineEmits(['save', 'clear'])

const cz = useNewSiteCzoneState()

// cZone Border toggle — the owned-border CATALOG (`user`, the shared session singleton
// MyCzone.vue also reads) is account-wide, but which one is actually shown is a PER-ZONE choice
// (see server/utils/czoneZoneCosmetic.js) scoped to whichever zone tab is currently active in
// `cz` — the same shared state MyCzone.vue's own zone-tab switcher writes to, so switching tabs
// there changes which zone this panel is editing with no extra wiring needed.
const { user } = useAuth()
const ownedBorders = computed(() => user.value?.ownedBorders || [])
const equippedBorderCMoonId = computed(() => cz.value.zones?.[cz.value.activeZone]?.borderCMoonId ?? null)
const borderSaving = ref(false)
const borderError = ref('')

async function toggleBorder(cMoonId, checked) {
  // Checking one box equips it; unchecking the currently-equipped one turns it off. Checking a
  // different box while one is already equipped just switches which is shown (only one border
  // can ever be equipped at a time, PER ZONE) — the newly-checked box's own @change handles that
  // case.
  borderSaving.value = true
  borderError.value = ''
  try {
    await $fetch('/api/czone/border', { method: 'POST', body: { cMoonId: checked ? cMoonId : null, zoneIndex: cz.value.activeZone } })
    // No direct access to MyCzone.vue's own loadZone() from here (see useCzoneActions.js) — this
    // is the same registered-function bridge its own Save/Remove All buttons already use.
    await useCzoneActions().refreshZone()
  } catch (e) {
    borderError.value = e?.data?.statusMessage || 'Could not update your border right now.'
  } finally {
    borderSaving.value = false
  }
}

// cZone Glow toggle — mirrors the border toggle above exactly, against the separate /glow
// endpoint. Equipping a glow clears any equipped border server-side (and vice versa) for the
// SAME zone, so after refreshZone() re-fetches it, whichever list was just cleared will show its
// own box unchecked for that zone.
const ownedGlows = computed(() => user.value?.ownedGlows || [])
const equippedGlowCMoonId = computed(() => cz.value.zones?.[cz.value.activeZone]?.glowCMoonId ?? null)
const glowSaving = ref(false)
const glowError = ref('')

async function toggleGlow(cMoonId, checked) {
  glowSaving.value = true
  glowError.value = ''
  try {
    await $fetch('/api/czone/glow', { method: 'POST', body: { cMoonId: checked ? cMoonId : null, zoneIndex: cz.value.activeZone } })
    await useCzoneActions().refreshZone()
  } catch (e) {
    glowError.value = e?.data?.statusMessage || 'Could not update your glow right now.'
  } finally {
    glowSaving.value = false
  }
}

const TABS = [
  { id: 'ctoons', label: 'cToons' },
  { id: 'bg',     label: 'Background' },
]

const RARITIES = [
  { value: 'common',       label: 'C',  cls: 'czew-rb-common'       },
  { value: 'uncommon',     label: 'U',  cls: 'czew-rb-uncommon'     },
  { value: 'rare',         label: 'R',  cls: 'czew-rb-rare'         },
  { value: 'very rare',    label: 'VR', cls: 'czew-rb-very-rare'    },
  { value: 'crazy rare',   label: 'CR', cls: 'czew-rb-crazy-rare'   },
  { value: 'prize only',   label: 'PO', cls: 'czew-rb-prize-only'   },
  { value: 'code only',    label: 'CO', cls: 'czew-rb-code-only'    },
  { value: 'auction only', label: 'AO', cls: 'czew-rb-auction-only' },
]

const activeTab       = ref('ctoons')
const search          = ref('')
const activeRarities  = ref([])
const selectedSeries  = ref('')
const hideOgGtoons    = ref(false)
const hidePokemon     = ref(false)
const sortField       = ref('name') // name | value | releaseDate | cMoon
const sortAsc         = ref(true)

// ── Backgrounds: fetched the first time the Background tab is opened (not on entering build
// mode) so the cToons tab isn't competing with a download the user may never look at. This
// component only exists while build mode is on, so each build session re-fetches fresh.
let bgRequested = false
async function loadBackgrounds() {
  if (bgRequested) return
  bgRequested = true
  cz.value.loadingBackgrounds = true
  try {
    // Only sent when editing on someone else's behalf — an admin editing the Official account's
    // cZone, the one case cz.value.targetUsername differs from the logged-in user's own username
    // (see server/api/czone/backgrounds-available.get.js's own targetUsername comment).
    const isAdminEditing = cz.value.targetUsername && cz.value.targetUsername !== user.value?.username
    const data = await $fetch('/api/czone/backgrounds-available', {
      query: isAdminEditing ? { targetUsername: cz.value.targetUsername } : undefined
    })
    cz.value.backgrounds = Array.isArray(data) ? data : []
  } catch (e) {
    console.error('CzoneEdit: failed to load backgrounds', e)
    bgRequested = false // let reopening the tab retry
  } finally {
    cz.value.loadingBackgrounds = false
  }
}
watch(activeTab, (tab) => { if (tab === 'bg') loadBackgrounds() })

const currentZoneBg = computed(() => cz.value.zones?.[cz.value.activeZone]?.background ?? '')

// Stable identity for a cToon shared between the collection payload and the
// saved zone payload. The per-item `id` differs between the two (the
// collection uses a synthetic `uc|…` token while saved zones store the real
// UserCtoon UUID), so we key on ctoonId + mintNumber, which both carry.
function toonKey(item) {
  return `${item.ctoonId ?? 'x'}|${item.mintNumber ?? 'x'}`
}

// Keys of cToons already placed in ANY zone — hidden from the sidebar so they
// can't be dragged into a zone a second time (e.g. after a page refresh).
const placedToonKeys = computed(() => {
  const keys = new Set()
  for (const zone of cz.value.zones ?? []) {
    for (const t of zone?.toons ?? []) keys.add(toonKey(t))
  }
  return keys
})

const seriesList = computed(() =>
  [...new Set(cz.value.collection.map(c => c.series).filter(Boolean))].sort()
)

// Sort key for one cToon under the current sortField — null/undefined means "no basis to sort
// this one", which sortCompare always pushes to the end regardless of direction (an unpriced
// item sorting to the top of "Value: high → low" would look backwards, same for "no cMoon").
function sortKey(c, field) {
  switch (field) {
    case 'value':       return c.estimatedValue ?? null
    case 'releaseDate': return c.releaseDate ? new Date(c.releaseDate).getTime() : null
    case 'cMoon':       return c.cMoon?.name ? c.cMoon.name.toLowerCase() : null
    case 'name':
    default:             return (c.name || '').toLowerCase()
  }
}

function sortCompare(a, b, field, asc) {
  const va = sortKey(a, field)
  const vb = sortKey(b, field)
  if (va == null && vb == null) return 0
  if (va == null) return 1
  if (vb == null) return -1
  if (va < vb) return asc ? -1 : 1
  if (va > vb) return asc ? 1 : -1
  return 0
}

const filteredCollection = computed(() => {
  const q = search.value.toLowerCase()
  const rs = activeRarities.value
  const s  = selectedSeries.value
  const placed = placedToonKeys.value
  const hideOg = hideOgGtoons.value
  const hidePkm = hidePokemon.value
  const field = sortField.value
  const asc = sortAsc.value
  return cz.value.collection.filter(c => {
    if (placed.has(toonKey(c)))                               return false
    if (q  && !(c.name   || '').toLowerCase().includes(q))    return false
    if (rs.length && !rs.includes((c.rarity || '').toLowerCase())) return false
    if (s  && c.series !== s)                                  return false
    if (hideOg && c.isOgGtoon)                                 return false
    if (hidePkm && isPokemonSeries(c.series))                  return false
    return true
  }).sort((a, b) => sortCompare(a, b, field, asc))
})

// ── Progressive rendering of the cToon grid ───────────────────
// Mounting a tile (image + SecondEditionOverlay observers, or a GtoonCard for OG gToons) for an
// entire collection is what makes this sidebar slow on phones, so only render PAGE_SIZE at a time
// and add the next page as the user scrolls near the bottom. Filtering still runs over the whole
// collection; only the rendered slice is capped.
const PAGE_SIZE = 60
const hasIO = typeof IntersectionObserver !== 'undefined'
const visibleCount = ref(hasIO ? PAGE_SIZE : Infinity) // no IntersectionObserver → render everything
const gridEl = ref(null)
const sentinelEl = ref(null)
let io = null

const visibleCollection = computed(() => filteredCollection.value.slice(0, visibleCount.value))
const hasMore = computed(() => visibleCount.value < filteredCollection.value.length)

function loadMore() {
  if (!hasMore.value) return
  visibleCount.value += PAGE_SIZE
  // The sentinel keeps its "intersecting" state if it's still within range after the new page
  // renders, which would never re-fire — so re-observe it to force a fresh check.
  nextTick(() => {
    if (io && sentinelEl.value) { io.unobserve(sentinelEl.value); io.observe(sentinelEl.value) }
  })
}

watch(sentinelEl, (el, prev) => {
  if (!io) return
  if (prev) io.unobserve(prev)
  if (el) io.observe(el)
})

// A changed filter is a new list: start again from the first page, scrolled to the top.
watch([search, activeRarities, selectedSeries, hideOgGtoons, hidePokemon, sortField, sortAsc], () => {
  visibleCount.value = hasIO ? PAGE_SIZE : Infinity
  if (gridEl.value) gridEl.value.scrollTop = 0
}, { deep: true })

function toggleRarity(val) {
  const idx = activeRarities.value.indexOf(val)
  if (idx === -1) activeRarities.value.push(val)
  else            activeRarities.value.splice(idx, 1)
}

function startDrag(ctoon, e) {
  cz.value.activeDrag = { ctoon }
  const point = e.touches ? e.touches[0] : e
  cz.value.ghostX = point.clientX
  cz.value.ghostY = point.clientY
}

const isMobile = ref(false)
let touchStartX = 0
let touchStartY = 0

function updateMobile() {
  isMobile.value = window.innerWidth <= 768
}

onMounted(() => {
  updateMobile()
  window.addEventListener('resize', updateMobile)
  if (hasIO) {
    io = new IntersectionObserver(
      (entries) => { if (entries.some(e => e.isIntersecting)) loadMore() },
      { root: gridEl.value, rootMargin: '300px' }
    )
    if (sentinelEl.value) io.observe(sentinelEl.value)
  }
})

onUnmounted(() => {
  window.removeEventListener('resize', updateMobile)
  io?.disconnect()
  io = null
})

function onToonTouchStart(c, e) {
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
  if (!isMobile.value) {
    startDrag(c, e)
  }
}

function onToonTouchEnd(c, e) {
  if (!isMobile.value) return
  const touch = e.changedTouches[0]
  const dx = Math.abs(touch.clientX - touchStartX)
  const dy = Math.abs(touch.clientY - touchStartY)
  if (dx < 10 && dy < 10) {
    addToonToTopLeft(c)
  }
}

function addToonToTopLeft(c) {
  const zone = cz.value.zones?.[cz.value.activeZone]
  if (!zone || zone.toons.some(t => t.id === c.id)) return
  const img = new Image()
  img.onload = () => {
    zone.toons.push({
      id: c.id,
      ctoonId: c.ctoonId,
      mintNumber: c.mintNumber,
      assetPath: c.assetPath,
      name: c.name,
      x: 0,
      y: 0,
      width: img.naturalWidth,
      height: img.naturalHeight,
      isSecondEdition: c.isSecondEdition,
      secondEditionOverlayX: c.secondEditionOverlayX,
      secondEditionOverlayY: c.secondEditionOverlayY,
      secondEditionOverlaySize: c.secondEditionOverlaySize,
    })
  }
  img.src = c.assetPath
}

function selectBg(bg) {
  const zone = cz.value.zones?.[cz.value.activeZone]
  if (zone) zone.background = bg.imagePath
}
</script>

<style scoped>
.czew {
  display: flex;
  flex-direction: column;
  /* flex:1 fills the flex-column .sidebar-middle in build mode.
     Avoids height:100% which collapses to 0 when the parent has no
     explicit px height (e.g. flex-grown height isn't "definite" for
     percentage resolution in all browsers). */
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  padding: 4px;
  box-sizing: border-box;
  gap: 4px;
}

/* ── Tabs ── */
.czew-tabs {
  display: flex;
  gap: 2px;
  flex-shrink: 0;
}

.czew-tab {
  flex: 1;
  padding: 3px 4px;
  border-radius: 4px 4px 0 0;
  border: 1px solid rgba(255,255,255,0.12);
  border-bottom: none;
  background: rgba(0,0,0,0.2);
  color: rgba(255,255,255,0.45);
  font-size: 0.62rem;
  font-weight: bold;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  cursor: pointer;
  text-align: center;
}
.czew-tab.active { background: rgba(0,0,0,0.35); color: #fff; border-color: rgba(255,255,255,0.22); }

/* ── Panel ── */
.czew-panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 4px;
}

/* ── Filters ── */
.czew-filters { display: flex; flex-direction: column; gap: 4px; flex-shrink: 0; }

.czew-search {
  display: flex;
  align-items: center;
  background: rgba(0,0,0,0.25);
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: 20px;
  padding: 3px 8px;
  gap: 4px;
}
.czew-search-icon { font-size: 0.7rem; color: rgba(255,255,255,0.4); }
.czew-search input {
  background: none; border: none; outline: none;
  color: #fff; font-size: 0.72rem; width: 100%; padding: 0;
}
.czew-search input::placeholder { color: rgba(255,255,255,0.35); }

.czew-rarity-grid { display: flex; flex-wrap: wrap; gap: 3px; }

.czew-rb {
  border: none; border-radius: 4px; padding: 2px 5px;
  font-size: 0.6rem; font-weight: bold; cursor: pointer;
  opacity: 0.4; transition: opacity 0.15s; white-space: nowrap;
}
.czew-rb.active { opacity: 1; }
.czew-rb:hover  { opacity: 0.85; }

.czew-rb-common       { background: #6b7280; color: #fff; }
.czew-rb-uncommon     { background: #e5e7eb; color: #111; }
.czew-rb-rare         { background: #16a34a; color: #fff; }
.czew-rb-very-rare    { background: #2563eb; color: #fff; }
.czew-rb-crazy-rare   { background: #7c3aed; color: #fff; }
.czew-rb-prize-only   { background: #111;    color: #e5e7eb; }
.czew-rb-code-only    { background: #ea580c; color: #fff; }
.czew-rb-auction-only { background: #eab308; color: #111; }

.czew-select {
  width: 100%;
  background: rgba(0,0,0,0.25);
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: 6px;
  color: #fff; font-size: 0.72rem;
  padding: 3px 6px; outline: none; cursor: pointer;
}
.czew-select option { background: #1a3a58; color: #fff; }

/* ── Hide toggles ── */
.czew-toggle-row { display: flex; flex-wrap: wrap; gap: 6px 10px; }

.czew-toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
}
.czew-toggle input {
  accent-color: var(--OrbitLightBlue);
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  cursor: pointer;
}
.czew-toggle span {
  font-size: 0.68rem;
  font-weight: bold;
  color: rgba(255,255,255,0.75);
}
.czew-toggle:hover span { color: #fff; }

/* ── Sort ── */
.czew-sort-row { display: flex; gap: 4px; }

.czew-sort-dir {
  background: rgba(0,0,0,0.25);
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: 6px;
  color: #fff;
  font-size: 0.75rem;
  padding: 2px 7px;
  cursor: pointer;
  flex-shrink: 0;
}

/* ── cToon grid ── */
.czew-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  overflow-y: auto;
  scrollbar-width: thin;
  flex: 1;
  min-height: 0;
  align-content: start;
}

.czew-toon-wrap {
  position: relative;
  width: 100%;
  cursor: grab;
  user-select: none;
}
.czew-toon-wrap:hover .czew-toon { background: rgba(0,0,0,0.4); }

.czew-toon {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
  background: rgba(0,0,0,0.25);
  border-radius: 4px;
  padding: 3px;
  image-rendering: pixelated;
  box-sizing: border-box;
}

/* ── cZone Border toggle ── */
.czew-border-block {
  flex-shrink: 0;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(255,255,255,0.12);
  margin-bottom: 2px;
}
.czew-border-label {
  font-size: 0.62rem;
  font-weight: bold;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(255,255,255,0.45);
  margin-bottom: 3px;
}
.czew-border-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 2px;
  cursor: pointer;
}
.czew-border-row input[type="checkbox"] {
  width: 15px; height: 15px;
  flex-shrink: 0;
  cursor: pointer;
}
.czew-border-swatch {
  width: 12px; height: 12px;
  border-radius: 3px;
  flex-shrink: 0;
  box-shadow: 0 0 0 1px rgba(255,255,255,0.25);
}
.czew-border-name {
  font-size: 0.72rem;
  color: #fff;
}
.czew-border-error {
  font-size: 0.65rem;
  color: #ffb4a8;
  margin: 2px 0 0;
}

.czew-sentinel { grid-column: 1 / -1; height: 1px; }

/* ── Loading skeletons ── */
.czew-skel {
  background: rgba(255,255,255,0.08);
  border-radius: 4px;
  animation: czew-pulse 1.2s ease-in-out infinite;
}
.czew-skel-toon { aspect-ratio: 1; }
.czew-skel-bg   { aspect-ratio: 4/3; }
@keyframes czew-pulse {
  0%, 100% { opacity: 0.5; }
  50%      { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .czew-skel { animation: none; }
}

/* ── Background grid ── */
.czew-bg-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 4px;
  overflow-y: auto;
  scrollbar-width: thin;
  flex: 1;
  min-height: 0;
  align-content: start;
}

.czew-bg-item {
  width: 100%;
  aspect-ratio: 4/3;
  object-fit: cover;
  background: rgba(0,0,0,0.25);
  border-radius: 4px;
  cursor: pointer;
  border: 2px solid transparent;
  display: block;
  box-sizing: border-box;
}
.czew-bg-item:hover  { border-color: rgba(255,165,0,0.5); }
.czew-bg-active      { border-color: #f47b00 !important; }

/* ── Empty ── */
.czew-empty {
  font-size: 0.7rem; color: rgba(255,255,255,0.4);
  font-style: italic; padding: 6px 2px;
}

/* ── Actions ── */
.czew-actions { display: flex; gap: 4px; flex-shrink: 0; }

.czew-btn {
  flex: 1; padding: 4px;
  border-radius: 4px; border: none;
  font-size: 0.7rem; font-weight: bold;
  color: #fff; cursor: pointer;
}
.czew-btn:disabled { opacity: 0.5; cursor: default; }
.czew-save  { background: #2e7d32; }
.czew-save:hover:not(:disabled)  { filter: brightness(1.1); }
.czew-clear { background: #b03a2e; }
.czew-clear:hover { filter: brightness(1.1); }

@media (max-width: 768px) {
  .czew {
    flex: none;  /* revert to content-height on mobile */
    height: auto;
  }
  .czew-panel {
    flex: none;
  }
  .czew-grid,
  .czew-bg-grid {
    max-height: 45vh;
    min-height: 120px;
  }
}
</style>
