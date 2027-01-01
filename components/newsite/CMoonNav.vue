<template>
  <div class="cmn-page">
    <div class="cmn-header">
      <button type="button" class="cmn-back" @click="goBack">← Back</button>
      <h1 class="cmn-title">cMoons</h1>
      <NuxtLink to="/cmoon-enemies" class="cmn-roster-link">Enemy Roster</NuxtLink>
      <button v-if="showJoinCta" type="button" class="cmn-join-btn" @click="requestOpen">
        Join a cMoon
      </button>
      <p v-else-if="cooldownText" class="cmn-cooldown">{{ cooldownText }}</p>
    </div>

    <!-- Client-only: the lobby lives on a Socket.IO connection, which must never be opened during SSR. -->
    <ClientOnly>
      <CMoonRaidLobbyModal :open="raidLobbyOpen" @close="closeRaidLobby" />
      <CMoonPvpLobbyModal :open="pvpLobbyOpen" @close="closePvpLobby" />
    </ClientOnly>

    <div class="cmn-console">
      <div class="cmn-screen" ref="screenEl" :style="{ minHeight: stageSize + 'px' }">
        <svg
          class="cmn-screen-bg" :viewBox="`0 0 ${SPIRAL_W} ${SPIRAL_H}`"
          preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"
        >
          <rect x="0" y="0" :width="SPIRAL_W" :height="SPIRAL_H" fill="#04211f" />
          <path :d="spiralPath" fill="none" stroke="#5b79c9" :stroke-width="spiralStrokeWidth" stroke-linecap="round" />
        </svg>

        <!-- Overlaid on the screen itself rather than living in the header above it — keeps the
             console as one cohesive "unit" instead of leaving an awkward gap of empty space
             between the header and the bezel on every device. -->
        <div class="cmn-screen-actions">
          <button type="button" class="cmn-raid-btn" @click="openRaidLobby">
            <span aria-hidden="true">⚔️</span> Raid Boss Lobby
            <span v-if="openRaidCount" class="cmn-raid-count">{{ openRaidCount }} open</span>
          </button>
          <button type="button" class="cmn-raid-btn" @click="openPvpLobby">
            <span aria-hidden="true">🛡️</span> cMoon PvP
            <span v-if="openPvpCount" class="cmn-raid-count">{{ openPvpCount }} open</span>
          </button>
        </div>

        <div v-if="loading" class="cmn-status">Loading…</div>
        <div v-else-if="error" class="cmn-status">{{ error }}</div>
        <div v-else-if="!cmoons.length" class="cmn-status">No cMoons are available yet.</div>

        <!-- The orbit: every cMoon arranged on one or more concentric rings around the center
             hub image, slowly orbiting (see orbitItems' own comment for the layout math). Sized
             entirely off the screen's own measured width (stageSize, via ResizeObserver below),
             not a viewport media query, for the same reason the old grid layout gave — correct
             inside `.site-container`'s desktop transform:scale() box — and it naturally handles
             any cMoon count from 1 to many: more cMoons (or a narrower screen) just means more
             rings and/or smaller icons, computed fresh each time, never a hardcoded slot layout. -->
        <div v-else class="cmn-orbit" :style="prestigeAppearanceStyle">
          <div class="cmn-orbit-center" :style="{ width: centerSize + 'px', height: centerSize + 'px' }">
            <img :src="centerImageSrc" alt="" class="cmn-orbit-center-img" />
          </div>

          <div
            v-for="item in orbitItems" :key="item.cmoon.id"
            class="cmn-orbit-pivot"
            :style="{
              rotate: item.startAngle + 'deg',
              '--orbit-start': item.startAngle + 'deg',
              '--orbit-end': (item.startAngle + item.direction * 360) + 'deg',
              animationDuration: item.durationSec + 's',
            }"
          >
            <div class="cmn-orbit-arm" :style="{ transform: `translateX(${item.radius}px)` }">
              <NuxtLink
                :to="`/cmoon/${item.cmoon.id}`"
                class="cmn-orbit-tile"
                :class="{ 'cmn-orbit-tile--prestige': item.cmoon.isPrestigeCMoon, 'cmn-orbit-tile--under-attack': item.cmoon.underAttack }"
                :style="{
                  rotate: (-item.startAngle) + 'deg',
                  '--orbit-start': (-item.startAngle) + 'deg',
                  '--orbit-end': (-item.startAngle - item.direction * 360) + 'deg',
                  animationDuration: item.durationSec + 's',
                }"
              >
                <span v-if="item.cmoon.isPrestigeCMoon" class="cmn-orbit-prestige-glow" aria-hidden="true"></span>
                <span v-if="item.cmoon.underAttack" class="cmn-orbit-attack-glow" aria-hidden="true"></span>
                <span class="cmn-circle" :style="{ width: item.iconSize + 'px', height: item.iconSize + 'px' }">
                  <CMoonAvatar :avatar-path="item.cmoon.avatarPath" :color="item.cmoon.color" :name="item.cmoon.name" />
                  <span v-if="item.cmoon.joinLocked" class="cmn-lock" aria-hidden="true">🔒</span>
                  <span v-if="item.cmoon.underAttack" class="cmn-attack-badge" title="Under attack" aria-hidden="true">🔥</span>
                </span>
                <span class="cmn-name">
                  <span v-if="item.cmoon.isPrestigeCMoon" class="cmn-orbit-prestige-mark" aria-hidden="true">✦</span>
                  {{ item.cmoon.name }}
                  <span v-if="item.cmoon.joinLocked" class="sr-only">(locked — view only)</span>
                  <span v-if="item.cmoon.underAttack" class="sr-only">(under attack)</span>
                </span>
              </NuxtLink>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="cmn-footer">
      <div class="cmn-dots" aria-hidden="true"><span class="cmn-dot"></span><span class="cmn-dot"></span><span class="cmn-dot"></span></div>
      <div class="cmn-caption">
        <span class="cmn-caption-logo" aria-hidden="true"></span>
        <span class="cmn-caption-text">Click on the cMoon you want to visit!</span>
      </div>
    </div>

    <!-- Seasonal updates: admin-customizable via Manage Navigation. Three states: an active
         season (today's full panel plus a countdown to its end), no active season but a future
         one scheduled (countdown only, no leaderboard/trackers), or nothing scheduled at all
         (neutral empty state). The recap list below is always shown when any season has ended. -->
    <div v-if="seasonLoaded" class="cmn-season">
      <template v-if="seasonData.active">
        <h2 class="cmn-season-header">{{ seasonData.season.header }}</h2>
        <p class="cmn-season-countdown">{{ countdownText(seasonData.season.endAt, 'Season ends in') }}</p>

        <div v-if="seasonData.season.enemiesGoal?.enabled" class="cmn-season-panel">
          <h3 class="cmn-season-subheading">{{ seasonData.season.enemiesGoal.label }}</h3>
          <div class="cmn-season-progress-row">
            <div class="cmn-season-progress-bar">
              <div
                class="cmn-season-progress-fill"
                :style="{ width: progressPercent(seasonData.season.enemiesGoal.current, seasonData.season.enemiesGoal.target) + '%', background: 'var(--cmn-accent)' }"
              ></div>
            </div>
            <span class="cmn-season-progress-value">
              {{ Math.round(seasonData.season.enemiesGoal.current).toLocaleString() }} / {{ Math.round(seasonData.season.enemiesGoal.target).toLocaleString() }}
            </span>
          </div>
        </div>

        <div v-if="seasonData.leaderboard.length" class="cmn-season-panel">
          <h3 class="cmn-season-subheading">Team Leaderboard</h3>
          <div v-for="row in seasonData.leaderboard" :key="row.id" class="cmn-season-lb-row">
            <span class="cmn-season-lb-rank">{{ row.rank }}</span>
            <span class="cmn-season-lb-swatch" :style="{ background: safeColor(row.color) }"></span>
            <span class="cmn-season-lb-name">{{ row.name }}</span>
            <span class="cmn-season-lb-value">{{ row.wins }}W–{{ row.losses }}L <small>{{ Math.round(row.rate * 100) }}%</small></span>
          </div>
        </div>

        <div v-for="t in seasonData.season.trackers" :key="t.id" class="cmn-season-panel">
          <h3 class="cmn-season-subheading">{{ t.label }}</h3>
          <div v-for="p in t.progress" :key="p.cMoonId" class="cmn-season-progress-row">
            <span class="cmn-season-progress-name" :style="{ color: safeColor(p.color) }">{{ p.name }}</span>
            <div class="cmn-season-progress-bar">
              <div class="cmn-season-progress-fill" :style="{ width: progressPercent(p.value, t.targetValue) + '%', background: safeColor(p.color) }"></div>
            </div>
            <span class="cmn-season-progress-value">{{ formatMetricValue(p.value, t.metricType) }} / {{ formatMetricValue(t.targetValue, t.metricType) }}</span>
          </div>
          <p v-if="!t.progress.length" class="cmn-season-empty">No cMoons to track yet.</p>
        </div>

        <div v-if="seasonData.season.blurb" class="cmn-season-blurb" v-html="seasonData.season.blurb"></div>
      </template>

      <template v-else-if="seasonData.nextSeasonStartAt">
        <h2 class="cmn-season-header">Next Season</h2>
        <p class="cmn-season-countdown">{{ countdownText(seasonData.nextSeasonStartAt, 'Starts in') }}</p>
      </template>

      <template v-else>
        <h2 class="cmn-season-header">No Season Currently Running</h2>
      </template>

      <!-- Season recap list — always shown, in every state above, when any season has ended. -->
      <div v-if="seasonData.pastSeasons?.length" class="cmn-season-panel cmn-season-recaps">
        <h3 class="cmn-season-subheading">Season Recaps</h3>
        <div v-for="r in recapsNewestFirst" :key="r.seasonNumber" class="cmn-season-recap">
          <div class="cmn-season-recap-title">Season {{ r.seasonNumber }} Recap{{ r.header ? ` — ${r.header}` : '' }}</div>
          <div class="cmn-season-recap-dates">{{ formatRecapDate(r.startAt) }} – {{ formatRecapDate(r.endAt) }}</div>
          <div class="cmn-season-recap-line">
            <strong>Winning cMoon:</strong>
            <span v-if="r.winningCMoon">
              <span class="cmn-season-lb-swatch" :style="{ background: safeColor(r.winningCMoon.color) }"></span>
              {{ r.winningCMoon.name }} ({{ r.winningCMoon.wins }}W–{{ r.winningCMoon.losses }}L)
            </span>
            <span v-else>No battles recorded</span>
          </div>
          <div class="cmn-season-recap-line">
            <strong>Season's top slayer:</strong>
            {{ r.topSlayer ? `${r.topSlayer.username} (${(r.topSlayer.hpDefeated || 0).toLocaleString()} HP defeated, ${r.topSlayer.wins} win${r.topSlayer.wins === 1 ? '' : 's'})` : 'No battles recorded' }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { isSafeCMoonColor } from '~/utils/cmoonColor'
import { cMoonPrestigeAppearanceStyle } from '~/utils/cmoonPrestigeAppearance'

// Recreates the original Cartoon Orbit "click on the world you want to visit" console screen for
// cMoons: a metallic bezel around a screen with a hypnotic swirl background, clickable circles on
// top, and a caption bar below (see the reference screenshots this was built from). Number of
// cMoons is admin-controlled and unbounded, so they're laid out on rotating concentric rings sized
// off the screen's own measured width (see the "Orbit layout" section further down) rather than
// the original's fixed pixel-coordinate slots — it looks right at 1 cMoon or many, on a 320px
// phone or a desktop.
const router = useRouter()
const loading = ref(true)
const error = ref('')
const cmoons = ref([])
// GlobalGameConfig.cMoonNavCenterImagePath, admin-uploadable via Manage Navigation. Falls back to
// the site-wide topbar logo (which itself falls back to the bundled default) when unset, so the
// orbit always has a sensible hub image even before an admin uploads a dedicated one.
const navCenterImagePath = ref(null)
const { logoPath: siteLogoPath } = useSiteLogo()
const centerImageSrc = computed(() => navCenterImagePath.value || siteLogoPath.value)
// Admin-editable "epic" prestige-cMoon look (Manage cMoons > cMoon Prestige) — see
// resolveCMoonPrestigeAppearance in server/utils/cmoon.js. Global, so this is set once here and
// read by every prestige tile's CSS via var(--cmoon-prestige-*), not per-tile.
const prestigeAppearance = ref(null)
const prestigeAppearanceStyle = computed(() => cMoonPrestigeAppearanceStyle(prestigeAppearance.value))
// Whether to show "Join a cMoon" — true for anyone without a cMoon yet, whether they explicitly
// opted out of the join modal or just never saw it (feature disabled, logged out, etc.), AND not
// currently sitting out an admin-configured rejoin cooldown (see cooldownText below). Clicking it
// force-reopens the same globally-mounted CMoonSelectModal.vue via the shared composable. The
// same eligibility rule also backs the "Join a cMoon" button on pages/settings.vue — see
// composables/useCMoonJoinEligibility.js for the shared logic.
const { showJoinCta, cooldownText, refresh: refreshJoinEligibility } = useCMoonJoinEligibility()
const { requestOpen } = useCMoonJoinModal()

function goBack() {
  router.push('/MycWorld')
}

// ── Raid Boss Lobby (cross-cMoon raids) ──────────────────────────────────────────────────────
// Opened by the header button, or by ?raidLobby=1 — where raid-boss notifications link (see
// notificationRoute in components/Onboarding.vue). The query flag is cleared on close so a
// refresh or back navigation doesn't reopen it. This page also holds its own lobby subscription
// (ref-counted with the modal's, see useCMoonRaidSocket) so the button can show a live count.
const route = useRoute()
// Set in onMounted, never during setup: useCMoonRaidSocket opens a socket on first use, and setup
// also runs during SSR.
const raidSocket = shallowRef(null)
const raidLobbyOpen = ref(false)
const openRaidCount = computed(() => (raidSocket.value?.lobbyRaids.value || []).filter(r =>
  r.status === 'FORMING' && r.partySize < r.maxPartySize).length)
function openRaidLobby() {
  raidLobbyOpen.value = true
}
function closeRaidLobby(opts) {
  raidLobbyOpen.value = false
  // The modal is navigating to a raid itself; a query-clearing replace here would cancel it.
  if (opts?.navigating) return
  if (route.query.raidLobby) {
    const { raidLobby, ...rest } = route.query
    router.replace({ query: rest })
  }
}
watch(() => route.query.raidLobby, (flag) => { if (flag) raidLobbyOpen.value = true })

// ── cMoon PvP lobby — same ref-counted-subscription shape as the Raid Boss Lobby above, see that
// section's own comments. No query-param deep link yet: PvP has no Discord/notification entry
// point in V1 (see cmoonPvpSocket.js's own header comment on scope) to link one from.
const pvpSocket = shallowRef(null)
const pvpLobbyOpen = ref(false)
const openPvpCount = computed(() => (pvpSocket.value?.lobbyMatches.value || []).filter(m =>
  m.status === 'FORMING' && (m.teamASize < m.maxTeamSize || m.teamBSize < m.maxTeamSize)).length)
function openPvpLobby() {
  pvpLobbyOpen.value = true
}
function closePvpLobby() {
  pvpLobbyOpen.value = false
}

// ── Seasonal updates (bottom half, admin-customizable via Manage Navigation) ─────────────────
const seasonLoaded = ref(false)
const seasonData = ref({ active: false, season: null, leaderboard: [], nextSeasonStartAt: null, pastSeasons: [] })
const recapsNewestFirst = computed(() => [...(seasonData.value.pastSeasons || [])].reverse())

function safeColor(color) {
  return isSafeCMoonColor(color) ? color : '#3a4a63'
}

function progressPercent(value, target) {
  if (!target || target <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)))
}

// AVG_POINTS is a plain float (see server/utils/cmoonSeasons.js) — shown to one decimal so a
// fractional average doesn't look like a typo; every other metric here is always a whole number.
function formatMetricValue(value, metricType) {
  const n = Number(value) || 0
  return metricType === 'AVG_POINTS' ? n.toFixed(1) : Math.round(n).toLocaleString()
}

function formatRecapDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

// Live countdown, ticking off the shared `now` ref below (re-rendered every 30s — a season
// boundary doesn't need second-level precision, just to visibly count down).
const now = ref(Date.now())
let nowTimer = null
function countdownText(targetIso, prefix) {
  const target = new Date(targetIso).getTime()
  const diffMs = target - now.value
  if (diffMs <= 0) return `${prefix.replace('in', 'any moment now')}`
  const days = Math.floor(diffMs / 86400000)
  const hours = Math.floor((diffMs % 86400000) / 3600000)
  const minutes = Math.floor((diffMs % 3600000) / 60000)
  const parts = []
  if (days) parts.push(`${days}d`)
  if (days || hours) parts.push(`${hours}h`)
  parts.push(`${minutes}m`)
  return `${prefix} ${parts.join(' ')}`
}

async function loadSeason() {
  try {
    const res = await $fetch('/api/cmoon-season')
    seasonData.value = res || { active: false, season: null, leaderboard: [], nextSeasonStartAt: null, pastSeasons: [] }
  } catch {
    // Leave the default (inactive, empty) state — the section still renders harmlessly.
  }
  seasonLoaded.value = true
}

onMounted(async () => {
  // Before any await, so an unmount mid-load can't run onBeforeUnmount before this subscribes.
  raidSocket.value = useCMoonRaidSocket()
  raidSocket.value.subscribeLobby()
  if (route.query.raidLobby) raidLobbyOpen.value = true
  pvpSocket.value = useCMoonPvpSocket()
  pvpSocket.value.subscribeLobby()

  const [listResult] = await Promise.allSettled([
    $fetch('/api/cmoons', { params: { view: 'nav' } }),
    refreshJoinEligibility(),
    loadSeason(),
  ])
  if (listResult.status === 'fulfilled') {
    cmoons.value = listResult.value?.cmoons || []
    navCenterImagePath.value = listResult.value?.navCenterImagePath || null
    prestigeAppearance.value = listResult.value?.cMoonPrestigeAppearance || null
  } else {
    error.value = 'Unable to load cMoons right now.'
  }
  loading.value = false

  nowTimer = setInterval(() => { now.value = Date.now() }, 30000)

  if (screenEl.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width
      if (w) stageWidth.value = w
    })
    resizeObserver.observe(screenEl.value)
  }
})

onBeforeUnmount(() => {
  if (nowTimer) clearInterval(nowTimer)
  raidSocket.value?.unsubscribeLobby()
  pvpSocket.value?.unsubscribeLobby()
  resizeObserver?.disconnect()
})

// ── Orbit layout ─────────────────────────────────────────────────────────────────────────────
// Every cMoon arranged on one or more concentric rings around the center hub image, rotating
// slowly (CSS animation below; see components/newsite/CMoonNav.vue's .cmn-orbit-pivot/-tile
// rules). Sized entirely off the screen's own measured width (stageWidth, via ResizeObserver)
// rather than a viewport media query, for the same reason the old grid gave (see .cmn-screen's
// own comment on `.site-container`'s desktop transform:scale() box) — and it naturally handles
// any cMoon count from 1 to many: more cMoons, or a narrower screen, just means more rings and/or
// smaller icons, recomputed fresh on every resize and every cmoons.value change, never a
// hardcoded slot layout.
const screenEl = ref(null)
const stageWidth = ref(320) // sensible pre-measurement default, avoids a 0-size flash
let resizeObserver = null

// Capped above so a huge desktop doesn't blow the hub up to an absurd size — but never floored
// above the actual measured width: `.cmn-screen` has overflow:hidden, and the ring math below
// assumes stageSize IS the available room, so inflating it past a narrow real container would
// clip the outer rings instead of just rendering a smaller (but fully visible) orbit. The small
// floor below only guards the math against 0/near-0 before the first ResizeObserver measurement.
const stageSize = computed(() => Math.max(40, Math.min(stageWidth.value, 640)))
const centerSize = computed(() => Math.max(56, Math.min(stageSize.value * 0.22, 120)))

function computeOrbitLayout(list, stage, center) {
  const n = list.length
  if (!n) return []

  // Fewer cMoons render bigger (up to 78px, matching the old grid's circle size); many cMoons
  // shrink down to a 44px floor so more of them fit without the rings running off the screen.
  const baseIcon = Math.max(44, Math.min(78, 78 - Math.max(0, n - 6) * 2))
  const outerMargin = 8
  const maxRadius = stage / 2 - baseIcon / 2 - outerMargin
  // The ring-0 anchor radius, not the hub's own edge, is what "+ a gap" needs to clear: an icon's
  // NEAR edge sits baseIcon/2 inside its anchor point, so the anchor itself has to clear the hub's
  // own radius (center/2) by that much plus the gap, or a floor-size icon at a big hub would
  // overlap it (verified: the old `center/2 + 20` constant produced a 2px overlap at center=120,
  // baseIcon=44 — the 44-count/120-hub extremes this formula is built to handle).
  const innerGap = 16
  const innerRadius = Math.min(center / 2 + baseIcon / 2 + innerGap, maxRadius)
  const ringStep = baseIcon * 1.35
  const spacingFactor = 1.3 // breathing room between neighbors on the same ring

  const ringRadii = [innerRadius]
  while (ringRadii.length < 6 && ringRadii[ringRadii.length - 1] + ringStep <= maxRadius) {
    ringRadii.push(ringRadii[ringRadii.length - 1] + ringStep)
  }

  // Each ring's capacity from its own circumference. Filled greedily ring-by-ring so no ring
  // holds more than it has geometric room for — except the last ring, which absorbs whatever's
  // left over rather than spawning a 7th ring that could run past the edge of the screen; a few
  // extra items sharing the outermost ring's room is a smaller problem than that.
  const capacities = ringRadii.map(r => Math.max(1, Math.floor((2 * Math.PI * r) / (baseIcon * spacingFactor))))

  // Fills as many of the given rings as needed (greedy, last ring absorbs overflow — same rule as
  // above) with poolList, in order, and returns each ring's count.
  function fillPool(poolList, poolRingRadii, poolCapacities) {
    const counts = new Array(poolRingRadii.length).fill(0)
    let remaining = poolList.length
    for (let i = 0; i < poolRingRadii.length && remaining > 0; i++) {
      const isLast = i === poolRingRadii.length - 1
      counts[i] = isLast ? remaining : Math.min(remaining, poolCapacities[i])
      remaining -= counts[i]
    }
    return counts
  }

  // Places poolList onto poolRingRadii per `counts`, appending to `items`. ringIndexOffset is the
  // pool's first ring's position among ALL rings on screen (prestige's rings sit after regular's),
  // so the alternating spin/stagger/speed-per-ring pattern below continues seamlessly across both
  // pools instead of restarting at ring 0 for each.
  function placePool(poolList, poolRingRadii, counts, ringIndexOffset, items) {
    let idx = 0
    for (let r = 0; r < poolRingRadii.length; r++) {
      const count = counts[r]
      if (!count) continue
      const globalRingIndex = ringIndexOffset + r
      const angleStep = 360 / count
      const ringAngleOffset = globalRingIndex * 17 // staggers rings so they don't all line up radially
      const direction = globalRingIndex % 2 === 0 ? 1 : -1 // alternating spin direction per ring, like orbiting bodies
      const durationSec = 70 + globalRingIndex * 22 // slow and non-distracting; outer rings drift a touch slower
      for (let i = 0; i < count; i++) {
        const cmoon = poolList[idx++]
        items.push({
          cmoon,
          radius: poolRingRadii[r],
          startAngle: ringAngleOffset + i * angleStep,
          direction,
          durationSec,
          iconSize: cmoon.isPrestigeCMoon ? Math.min(baseIcon * 1.3, 96) : baseIcon,
        })
      }
    }
  }

  const items = []
  const regular = list.filter(c => !c.isPrestigeCMoon)
  const prestige = list.filter(c => c.isPrestigeCMoon)

  // Prestige cMoons get a dedicated ring around the OUTSIDE of every regular cMoon — circling the
  // originals rather than being mixed in wherever they happen to fall in list order. Only kicks in
  // when there's a genuine split of both kinds AND at least 2 rings of room to give one away;
  // otherwise (no prestige, no regular, or too few rings to spare one) this falls back to the
  // original single-pool layout, completely unchanged.
  const reserveOuterRing = prestige.length > 0 && regular.length > 0 && ringRadii.length >= 2
  if (!reserveOuterRing) {
    placePool(list, ringRadii, fillPool(list, ringRadii, capacities), 0, items)
    return items
  }

  // Reserved from the outside in — spills onto the next ring inward only if there are more
  // prestige cMoons than the single outermost ring has room for — but never reserves every ring
  // away from regular cMoons, which always keep at least the innermost one.
  let ringsForPrestige = 0
  let reservedCapacity = 0
  while (ringsForPrestige < ringRadii.length - 1 && reservedCapacity < prestige.length) {
    reservedCapacity += capacities[ringRadii.length - 1 - ringsForPrestige]
    ringsForPrestige++
  }
  const splitAt = ringRadii.length - ringsForPrestige
  const regularRingRadii = ringRadii.slice(0, splitAt)
  const prestigeRingRadii = ringRadii.slice(splitAt)

  placePool(regular, regularRingRadii, fillPool(regular, regularRingRadii, capacities.slice(0, splitAt)), 0, items)
  placePool(prestige, prestigeRingRadii, fillPool(prestige, prestigeRingRadii, capacities.slice(splitAt)), splitAt, items)
  return items
}

const orbitItems = computed(() => computeOrbitLayout(cmoons.value, stageSize.value, centerSize.value))

// ── Swirl background ────────────────────────────────────────────────────
// A single Archimedean-spiral stroke on a dark fill reproduces the reference art's two-tone
// hypnotic swirl exactly (the "gap" between coils IS the dark background showing through — no
// second path needed). Computed once at module scope, not per-render: it's a fixed decorative
// shape with no reactive inputs, and the same viewBox/path is shared by every instance of this
// component. `preserveAspectRatio="xMidYMid slice"` on the <svg> lets it fill and crop correctly
// however tall `.cmn-screen` ends up being, since that height is content-driven (see the
// `.cmn-screen` comment above) rather than a fixed aspect ratio.
const SPIRAL_W = 900
const SPIRAL_H = 530

function buildSpiralPath(cx, cy, r0, rMax, turns, stepDeg) {
  const thetaMax = turns * 2 * Math.PI
  const b = (rMax - r0) / thetaMax
  const step = (stepDeg * Math.PI) / 180
  let d = ''
  for (let theta = 0; theta <= thetaMax; theta += step) {
    const r = r0 + b * theta
    const x = cx + r * Math.cos(theta)
    const y = cy + r * Math.sin(theta)
    d += (theta === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2) + ' '
  }
  return { d, pitch: 2 * Math.PI * b }
}

const rMax = Math.hypot(SPIRAL_W, SPIRAL_H) / 2 // overflows the viewBox on purpose, cropped by the rounded screen corners
const spiral = buildSpiralPath(SPIRAL_W / 2, SPIRAL_H / 2, 6, rMax, 7, 2)
const spiralPath = spiral.d
const spiralStrokeWidth = (spiral.pitch * 0.52).toFixed(2)
</script>

<style scoped>
/* No independent height/overflow here — the page opts into mainContentScrollY (see
   pages/cmoon-nav.vue's own comment), which makes the ancestor .main-content the real
   scroll container. This used to be `height: 100%; overflow-y: auto`, its own SECOND scroll box
   nested inside that one — harmless while the console was short enough to never need to scroll,
   but the season section below made the page tall enough that content was getting clipped inside
   this shorter inner box instead of reaching the outer scrollbar. Same fix pages/
   tutorial.vue's own .tutorial rule documents for the identical nested-scroll trap. */
.cmn-page {
  --cmn-accent: #7ec8ff;
  width: 100%;
  box-sizing: border-box;
  padding: 16px;
  color: #fff;
  font-family: 'Nunito', sans-serif;
}

.cmn-header {
  position: relative;
  text-align: center;
  padding: 4px 0 14px;
}

.cmn-back {
  position: absolute;
  left: 0;
  top: 0;
  min-height: 44px;
  padding: 0 10px;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.75);
  font-size: 0.85rem;
  font-weight: 700;
  cursor: pointer;
}
.cmn-back:hover,
.cmn-back:focus-visible {
  color: #fff;
}
.cmn-back:focus-visible {
  outline: 3px solid #ffd75e;
  outline-offset: 2px;
}

.cmn-roster-link {
  position: absolute;
  right: 0;
  top: 0;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  padding: 0 10px;
  color: rgba(255, 255, 255, 0.75);
  font-size: 0.85rem;
  font-weight: 700;
  text-decoration: none;
}
.cmn-roster-link:hover,
.cmn-roster-link:focus-visible {
  color: #fff;
}
.cmn-roster-link:focus-visible {
  outline: 3px solid #ffd75e;
  outline-offset: 2px;
}

/* Overlaid on .cmn-screen's top edge, above the swirl background and the orbit (see their own
   z-indexes) but below nothing — always clickable even while an orbiting tile passes underneath.
   Centered and free to wrap so two pills + their "N open" badges never get clipped on a narrow
   phone; absolute positioning (not a flex item of .cmn-screen) keeps it from affecting the
   screen's own min-height or the orbit's centered layout. */
.cmn-screen-actions {
  position: absolute;
  z-index: 2;
  top: 10px;
  left: 10px;
  right: 10px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.cmn-raid-btn {
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 14px;
  border-radius: 999px;
  border: 3px solid #bcdcf5;
  background: linear-gradient(180deg, #7f1d1d 0%, #b91c1c 55%, #7f1d1d 100%);
  color: #fff;
  font-family: inherit;
  font-size: 0.85rem;
  font-weight: 900;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 4px 0 #04211f, 0 2px 6px rgba(0, 0, 0, 0.5);
}
.cmn-raid-btn:hover { filter: brightness(1.12); }
.cmn-raid-btn:active { transform: translateY(2px); box-shadow: 0 2px 0 #04211f; }
.cmn-raid-btn:focus-visible { outline: 3px solid #ffd75e; outline-offset: 2px; }
.cmn-raid-count {
  font-size: 0.72rem;
  font-weight: 800;
  color: #04211f;
  background: #ffd75e;
  border-radius: 999px;
  padding: 1px 8px;
}
/* Narrow phones: the unscaled-down pills above (padding 0 14px, 0.85rem text) can still crowd two
   abreast next to their badges — shrink further rather than let them wrap to an uneven stack. */
@media (max-width: 420px) {
  .cmn-raid-btn { padding: 0 10px; font-size: 0.72rem; gap: 4px; }
  .cmn-raid-count { font-size: 0.65rem; padding: 1px 6px; }
}
@media (prefers-reduced-motion: reduce) {
  .cmn-raid-btn:active { transform: none; }
}

.cmn-title {
  margin: 0;
  font-size: 1.3rem;
  font-weight: 800;
  letter-spacing: 0.02em;
}

/* Metallic bezel — `position: relative`/`absolute` only, never `position: fixed` anywhere in this
   component. `.site-container` in layouts/newsite-template.vue applies `transform: scale()` even
   at scale(1), which makes it the containing block for any fixed-position descendant, so a
   fixed-position element in here would render at the wrong size/place on desktop. */
.cmn-console {
  position: relative;
  border-radius: 28px;
  padding: 12px;
  background: linear-gradient(160deg, #6b6f75 0%, #2a2c30 18%, #101113 45%, #2a2c30 75%, #75797f 100%);
  box-shadow:
    inset 0 2px 4px rgba(255, 255, 255, 0.25),
    inset 0 -6px 14px rgba(0, 0, 0, 0.6),
    0 10px 30px rgba(0, 0, 0, 0.35);
}

.cmn-screen {
  position: relative;
  border-radius: 20px;
  overflow: hidden;
  border: 5px solid #bcdcf5;
  box-shadow: inset 0 0 24px rgba(0, 0, 0, 0.55);
  /* Intentionally no fixed aspect-ratio here — with overflow:hidden, a fixed-ratio height would
     clip a grid that needs more rows than the ratio has space for (verified: 8 cMoons on a 390px
     viewport overflowed a 16/9.4 ratio box top and bottom before this was changed to min-height +
     auto). Few cMoons still get a reasonable minimum height via the clamp() below instead. */
  min-height: clamp(220px, 34vw, 340px);
}

.cmn-screen-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.cmn-join-btn {
  margin: 12px auto 0;
  display: block;
  min-height: 44px;
  padding: 0 20px;
  border: none;
  border-radius: 8px;
  background: #256e45;
  color: #fff;
  font-weight: 700;
  font-size: 0.85rem;
  cursor: pointer;
}
@media (hover: hover) and (pointer: fine) {
  .cmn-join-btn:hover { background: #2e8b57; }
}
.cmn-join-btn:focus-visible {
  outline: 3px solid #ffd75e;
  outline-offset: 2px;
}

.cmn-cooldown {
  margin: 12px 0 0;
  font-size: 0.78rem;
  color: rgba(255, 255, 255, 0.65);
}

.cmn-status {
  position: relative;
  z-index: 1;
  padding: 32px 8px;
  text-align: center;
  font-size: 0.85rem;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.85);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
}

.cmn-circle {
  position: relative;
  width: 78px;
  height: 78px;
  border-radius: 50%;
  border: 4px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
  transition: box-shadow 0.15s ease, border-color 0.15s ease;
}

.cmn-name {
  font-size: 0.78rem;
  font-weight: 800;
  text-align: center;
  word-break: break-word;
  line-height: 1.15;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
}

.cmn-lock {
  position: absolute;
  right: -4px;
  bottom: -4px;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #1a2f4d;
  border: 2px solid #061224;
  font-size: 0.8rem;
}

/* ── Orbit layout ──────────────────────────────────────────────────────────────────────────
   Classic nested "pivot / arm / content" orbit technique: .cmn-orbit-pivot rotates around the
   stage's center, carrying its zero-size .cmn-orbit-arm (translated outward by the item's own
   radius) along with it; .cmn-orbit-tile then rotates the OPPOSITE way by the same amount, which
   cancels the pivot's rotation out so the icon and name stay upright while still tracing the
   circle. Both use the standalone `rotate` CSS property (not `transform: rotate()`) so it can be
   keyframe-animated independently of the `translate`/centering below, which stays static. The
   non-animated `rotate:` set directly on each element is also the resting value once the
   @media (prefers-reduced-motion: reduce) rule below turns the animation off — so reduced motion
   freezes every cMoon at its correct spread-out angle instead of collapsing to 0deg. */
.cmn-orbit {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  min-height: inherit;
}

.cmn-orbit-center {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  border-radius: 50%;
  overflow: hidden;
  background: radial-gradient(circle, rgba(126, 200, 255, 0.35), rgba(4, 33, 31, 0) 70%);
  box-shadow: 0 0 22px 6px rgba(126, 200, 255, 0.35);
}

.cmn-orbit-center-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.cmn-orbit-pivot {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 0;
  height: 0;
  animation-name: cmn-orbit-spin;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

.cmn-orbit-arm {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
}

.cmn-orbit-tile {
  position: absolute;
  top: 0;
  left: 0;
  translate: -50% -50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  max-width: 110px;
  text-decoration: none;
  color: #fff;
  animation-name: cmn-orbit-spin;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

.cmn-orbit-tile .cmn-circle {
  position: relative;
  border-radius: 50%;
  border: 4px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
  transition: box-shadow 0.15s ease, border-color 0.15s ease;
}

.cmn-orbit-tile .cmn-name {
  max-width: 96px;
}

@keyframes cmn-orbit-spin {
  from { rotate: var(--orbit-start, 0deg); }
  to   { rotate: var(--orbit-end, 360deg); }
}

/* Prestige cMoons ("epic") — same holographic shimmer language as CMoonPage.vue's own
   .cmp-prestige-badge, adapted into a spinning ring behind the circle instead of a border. */
.cmn-orbit-tile--prestige .cmn-circle {
  border-color: var(--cmoon-prestige-accent, #ffd75e);
}
.cmn-orbit-prestige-glow {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  width: calc(100% + 16px);
  height: calc(100% + 16px);
  border-radius: 50%;
  background: conic-gradient(from 0deg, var(--cmoon-prestige-colors, #ff5ec0, #ffd75e, #4fd6ff, #8a5cf6, #ff5ec0));
  filter: blur(var(--cmoon-prestige-blur, 3px));
  opacity: var(--cmoon-prestige-opacity, 0.85);
  animation: cmn-orbit-prestige-spin 6s linear infinite;
}
.cmn-orbit-prestige-mark {
  color: var(--cmoon-prestige-accent, #ffd75e);
  text-shadow: 0 0 6px var(--cmoon-prestige-accent-glow, rgba(255, 215, 94, 0.9));
}
@keyframes cmn-orbit-prestige-spin {
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
}

/* "Under attack" — admin-toggleable, purely cosmetic (see CMoon.underAttack's own schema
   comment). A flickering fire-colored glow behind the circle, plus a small flame badge that
   stays visible even with the flicker animation turned off (reduced motion, or just a glance). */
.cmn-orbit-tile--under-attack .cmn-circle {
  border-color: #ff6a3d;
}
.cmn-orbit-attack-glow {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  width: calc(100% + 20px);
  height: calc(100% + 20px);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 150, 40, 0.65) 0%, rgba(255, 70, 10, 0.4) 45%, rgba(255, 30, 0, 0) 72%);
  filter: blur(2px);
  opacity: 0.85;
  animation: cmn-orbit-attack-flicker 1.1s ease-in-out infinite;
}
@keyframes cmn-orbit-attack-flicker {
  0%, 100% { opacity: 0.6; scale: 0.94; }
  45%      { opacity: 1;   scale: 1.08; }
  70%      { opacity: 0.8; scale: 1;    }
}
.cmn-attack-badge {
  position: absolute;
  left: -4px;
  top: -4px;
  font-size: 0.85rem;
  filter: drop-shadow(0 0 4px rgba(255, 90, 0, 0.9));
}

@media (prefers-reduced-motion: reduce) {
  .cmn-orbit-pivot,
  .cmn-orbit-tile,
  .cmn-orbit-prestige-glow,
  .cmn-orbit-attack-glow {
    animation: none;
  }
}

/* Hover highlight only for devices that actually have a real mouse — otherwise touch devices get
   a "sticky hover" that never clears until a second tap elsewhere. */
@media (hover: hover) and (pointer: fine) {
  .cmn-orbit-tile:hover .cmn-circle {
    border-color: var(--cmn-accent);
    box-shadow: 0 0 18px 4px rgba(126, 200, 255, 0.65);
  }
  .cmn-orbit-tile:hover {
    scale: 1.08;
  }
}

/* Focus gets the same highlight as hover, so keyboard users get an equivalent affordance rather
   than relying on the default outline alone. */
.cmn-orbit-tile:focus-visible {
  outline: 3px solid #ffd75e;
  outline-offset: 3px;
  scale: 1.08;
}
.cmn-orbit-tile:focus-visible .cmn-circle {
  border-color: var(--cmn-accent);
  box-shadow: 0 0 18px 4px rgba(126, 200, 255, 0.65);
}

.cmn-footer {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 14px;
}

.cmn-dots {
  display: flex;
  gap: 8px;
  padding-left: 4px;
  flex-shrink: 0;
}
.cmn-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #baffc9, #26b24a 60%, #0c6b23);
  box-shadow: 0 0 6px rgba(60, 255, 120, 0.7);
}

.cmn-caption {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  background: #fff;
  border: 3px solid #cfd8e3;
  border-radius: 14px;
  padding: 8px 14px;
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.25);
}

.cmn-caption-logo {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  background: radial-gradient(circle at 35% 30%, #7ec8ff, #1a5a9a 70%);
}

.cmn-caption-text {
  color: #0a3d91;
  font-weight: 800;
  font-size: 0.9rem;
  line-height: 1.15;
}

/* ── Seasonal updates (admin-customizable via Manage Navigation) ──────────────────────────── */
.cmn-season {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.15);
}

.cmn-season-header {
  margin: 0 0 14px;
  font-size: 1.2rem;
  font-weight: 800;
  text-align: center;
}

.cmn-season-panel {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 12px;
}

.cmn-season-subheading {
  margin: 0 0 8px;
  font-size: 0.85rem;
  font-weight: 800;
  color: var(--cmn-accent);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.cmn-season-empty {
  margin: 0;
  font-size: 0.8rem;
  color: rgba(255, 255, 255, 0.55);
}

.cmn-season-lb-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  font-size: 0.82rem;
}
.cmn-season-lb-row + .cmn-season-lb-row { border-top: 1px solid rgba(255, 255, 255, 0.08); }
.cmn-season-lb-rank {
  width: 18px;
  flex-shrink: 0;
  text-align: center;
  font-weight: 800;
  color: rgba(255, 255, 255, 0.55);
}
.cmn-season-lb-swatch {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.3);
}
.cmn-season-lb-name {
  flex: 1;
  min-width: 0;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.cmn-season-lb-value {
  flex-shrink: 0;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.cmn-season-lb-value small {
  font-weight: 600;
  color: rgba(255, 255, 255, 0.5);
  font-size: 0.7rem;
}

.cmn-season-progress-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
}
.cmn-season-progress-name {
  width: 90px;
  flex-shrink: 0;
  font-size: 0.78rem;
  font-weight: 800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cmn-season-progress-bar {
  flex: 1;
  min-width: 0;
  height: 10px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.35);
  overflow: hidden;
}
.cmn-season-progress-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.3s ease;
}
.cmn-season-progress-value {
  flex-shrink: 0;
  width: 88px;
  text-align: right;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.75);
}

/* Same hand-written prose rhythm as .tutorial-prose (pages/tutorial.vue) — this blurb is
   explicitly meant to share that page's aesthetic. No @tailwindcss/typography plugin in this app. */
.cmn-season-blurb {
  font-size: 0.95rem;
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.85);
  overflow-wrap: anywhere;
  word-break: break-word;
}
.cmn-season-blurb :deep(p) { margin: 0 0 0.75em; }
.cmn-season-blurb :deep(p:last-child) { margin-bottom: 0; }
.cmn-season-blurb :deep(h2),
.cmn-season-blurb :deep(h3),
.cmn-season-blurb :deep(h4) {
  font-weight: 700;
  color: #fff;
  margin: 1em 0 0.4em;
}
.cmn-season-blurb :deep(h2:first-child),
.cmn-season-blurb :deep(h3:first-child),
.cmn-season-blurb :deep(h4:first-child) { margin-top: 0; }
.cmn-season-blurb :deep(ul),
.cmn-season-blurb :deep(ol) {
  margin: 0 0 0.75em;
  padding-left: 1.25em;
}
.cmn-season-blurb :deep(li) { margin: 0.25em 0; }
.cmn-season-blurb :deep(a) {
  color: var(--OrbitLightBlue, #3399CC);
  text-decoration: underline;
}
.cmn-season-blurb :deep(blockquote) {
  border-left: 3px solid rgba(255, 255, 255, 0.25);
  margin: 0 0 0.75em;
  padding-left: 0.75em;
  color: rgba(255, 255, 255, 0.65);
}

.cmn-season-countdown {
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.75);
  margin: -0.25rem 0 0.75rem;
}

.cmn-season-recaps {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.cmn-season-recap {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 0.5rem;
}
.cmn-season-recap:first-child {
  border-top: none;
  padding-top: 0;
}

.cmn-season-recap-title {
  font-weight: 600;
}

.cmn-season-recap-dates {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 0.25rem;
}

.cmn-season-recap-line {
  font-size: 0.8rem;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-wrap: wrap;
}

/* Short viewports (landscape phones): trim the chrome so the console itself keeps most of the
   available height, matching the pattern in CMoonSelectModal.vue's own short-viewport rule. */
@media (max-height: 700px) {
  .cmn-header { padding: 2px 0 8px; }
  .cmn-footer { margin-top: 10px; }
}
</style>
