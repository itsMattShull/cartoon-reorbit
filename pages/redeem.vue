<template>
  <div class="rd-wrap">
        <!-- Balloons -->
        <div v-if="showBalloons" class="rd-balloons">
          <span
            v-for="b in balloons"
            :key="b.id"
            class="rd-balloon"
            :style="{ left: b.left, animationDelay: b.delay }"
          >
            🎈
          </span>
        </div>

        <div class="rd-panel">
          <h1 class="rd-title">Redeem Code</h1>

          <form @submit.prevent="submit">
            <label for="rd-code" class="rd-label">Enter your code</label>
            <input
              id="rd-code"
              v-model="code"
              type="text"
              required
              class="rd-input"
              placeholder="e.g. SPRING2025"
            />
            <button type="submit" class="rd-btn" :disabled="submitting" :aria-busy="submitting ? 'true' : 'false'">{{ submitting ? 'Redeeming…' : 'Redeem' }}</button>
          </form>

          <!-- Success -->
          <div v-if="success" class="rd-success-wrap">
            <p class="rd-success-heading" role="status">🎉 Success! You've been awarded:</p>

            <div v-if="rewards.points" class="rd-points-badge">
              {{ rewards.points.toLocaleString() }} points
            </div>

            <!-- Sealed packs: open them right here (same reveal as cMart) or leave them in My Collection > Packs -->
            <div v-if="packTiles.length" class="rd-packs">
              <h3 class="rd-bgs-title">Sealed packs</h3>
              <div class="rd-grid">
                <div v-for="t in packTiles" :key="t.packId" class="rd-card rd-pack-card">
                  <span class="rd-qty" :aria-label="`${t.userPackIds.length} pack${t.userPackIds.length === 1 ? '' : 's'}`">×{{ t.userPackIds.length }}</span>
                  <h2 class="rd-card-name">{{ t.name }}</h2>
                  <div class="rd-card-img-wrap">
                    <CtoonImage v-if="t.imagePath" :ctoon="{}" :src="t.imagePath" :alt="t.name" class="rd-card-img" />
                    <span v-else class="rd-pack-fallback" aria-hidden="true">🎁</span>
                  </div>
                  <button type="button" class="rd-open-btn" @click="startOpen(t)">
                    Open<template v-if="t.userPackIds.length > 1"> ({{ t.userPackIds.length }} left)</template>
                  </button>
                </div>
              </div>
            </div>
            <p v-if="hadPacks" class="rd-packs-note">
              <template v-if="!packTiles.length">All opened! </template>
              Any sealed packs are kept in
              <NuxtLink to="/MyCollection?tab=packs" class="rd-link">My Collection → Packs</NuxtLink>.
            </p>

            <!-- cToon cards -->
            <div class="rd-grid">
              <div
                v-for="item in rewards.ctoons"
                :key="item.ctoonId + '-' + item.mintNumber"
                class="rd-card"
              >
                <span class="rd-qty">{{ item.quantity || 1 }}×</span>
                <h2 class="rd-card-name">{{ item.name }}</h2>
                <div
                  class="rd-card-img-wrap rd-card-img-wrap--clickable"
                  role="button"
                  tabindex="0"
                  :aria-label="`View ${item.name}`"
                  @click="openRedeemedCtoon(item)"
                  @keydown.enter="openRedeemedCtoon(item)"
                  @keydown.space.prevent="openRedeemedCtoon(item)"
                >
                  <CtoonImage :ctoon="item" effects="full" :ambient="false" class="rd-card-img" />
                </div>
                <div class="rd-card-meta">
                  <p class="capitalize">
                    {{ item.rarity || '—' }}<span v-if="item.set"> • {{ item.set }}</span>
                  </p>
                </div>
              </div>
            </div>

            <!-- Background unlocks -->
            <div v-if="rewards.backgrounds?.length" class="rd-bgs">
              <h3 class="rd-bgs-title">Backgrounds</h3>
              <div class="rd-grid">
                <div v-for="bg in rewards.backgrounds" :key="bg.id" class="rd-bg-card">
                  <CtoonImage v-if="bg.imagePath" :ctoon="bg" :src="bg.imagePath" class="rd-bg-img" />
                  <div class="rd-bg-info">
                    <div class="rd-bg-label">{{ bg.label || 'Untitled' }}</div>
                    <div class="rd-bg-sub">Unlocked</div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Avatar unlocks -->
            <div v-if="rewards.avatars?.length" class="rd-bgs">
              <h3 class="rd-bgs-title">Avatars</h3>
              <div class="rd-grid">
                <div v-for="av in rewards.avatars" :key="av.id" class="rd-bg-card">
                  <CtoonImage v-if="av.imagePath" :ctoon="av" :src="av.imagePath" class="rd-bg-img" />
                  <div class="rd-bg-info">
                    <div class="rd-bg-label">{{ av.label || 'Untitled' }}</div>
                    <div class="rd-bg-sub">Unlocked</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <ClientOnly>
            <div v-html="rawHTML"></div>
          </ClientOnly>
        </div>
      </div>

      <PackOpenOverlay
        v-if="opening"
        :key="opening.userPackId"
        :user-pack-id="opening.userPackId"
        :pack="opening"
        :remaining="remainingPacks"
        @opened="onPackOpened"
        @open-next="openNextPack"
        @failed="onPackFailed"
        @close="closeOverlay"
      />

      <Teleport to="body">
        <transition name="rd-toast-fade">
          <div v-if="toast.visible" class="rd-toast" :class="toast.type" :role="toast.type === 'error' ? 'alert' : 'status'">
            {{ toast.message }}
          </div>
        </transition>
      </Teleport>
</template>

<script setup>
import CtoonImage from '@/components/CtoonImage.vue'
import PackOpenOverlay from '@/components/PackOpenOverlay.vue'
definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  showAdbar: true,
  showNav: true,
  title: 'Redeem Code',
  description: 'Redeem a code on Cartoon ReOrbit to claim cToons, points, and other rewards.'
})

const { clearSidebarMiddle } = useNewsiteLayout()
clearSidebarMiddle()

const { open: openCtoonModal } = useCtoonModal()
function openRedeemedCtoon(item) {
  openCtoonModal({
    ctoonId: item.ctoonId,
    userCtoonId: item.userCtoonId,
    assetPath: item.assetPath,
    name: item.name,
    mintNumber: item.mintNumber,
    context: { source: 'redeem' }
  })
}

const rawHTML = '<!-- My special production comment for this page -->'

// The welcome email's button lands here as /redeem?code=XXXX (see server/api/welcome-email/open).
const routeCode = useRoute().query.code
const code = ref(typeof routeCode === 'string' ? routeCode.slice(0, 100) : '')
const success = ref(false)
const rewards = ref({ points: 0, ctoons: [], backgrounds: [], avatars: [] })
const submitting = ref(false)

// ── Sealed packs awarded by the code ─────────────────────────────
// One tile per pack TYPE with an ×N count; Open opens one at a time through the shared overlay (the same reveal as
// cMart). Whatever isn't opened stays in My Collection > Packs.
const packTiles = ref([])      // [{ packId, name, imagePath, userPackIds: [...] }]
const hadPacks = ref(false)
const opening = ref(null)       // { userPackId, packId, name, imagePath }
const remainingPacks = computed(() => packTiles.value.reduce((n, t) => n + t.userPackIds.length, 0))

function startOpen (t) {
  if (opening.value || !t.userPackIds.length) return
  opening.value = { userPackId: t.userPackIds[0], packId: t.packId, name: t.name, imagePath: t.imagePath }
}
function dropPack (userPackId) {
  packTiles.value = packTiles.value
    .map(t => ({ ...t, userPackIds: t.userPackIds.filter(id => id !== userPackId) }))
    .filter(t => t.userPackIds.length)
}
function onPackOpened () { if (opening.value) dropPack(opening.value.userPackId) }
// Already opened elsewhere (another tab) or not ours any more: forget it and carry on with the rest.
function onPackFailed (err) {
  const status = err?.statusCode || err?.status || err?.response?.status
  if (opening.value && (status === 400 || status === 404)) dropPack(opening.value.userPackId)
}
function closeOverlay () {
  opening.value = null
  // The overlay hands focus back to the Open button that launched it — but that tile is gone once its last pack was opened.
  nextTick(() => {
    if (document.activeElement && document.activeElement !== document.body) return
    document.querySelector('.rd-open-btn, .rd-link')?.focus?.()
  })
}
function openNextPack () {
  const t = packTiles.value[0]
  opening.value = t ? { userPackId: t.userPackIds[0], packId: t.packId, name: t.name, imagePath: t.imagePath } : null
}

const toast = reactive({ visible: false, message: '', type: 'error' })
let toastTimer = null
function showToast(message, type = 'error') {
  if (toastTimer) clearTimeout(toastTimer)
  toast.message = message
  toast.type = type
  toast.visible = true
  toastTimer = setTimeout(() => { toast.visible = false }, 3500)
}

const showBalloons = ref(false)
const balloons = ref([])

// Some codes can take a little longer than usual to finish — poll quietly in the background
// rather than failing the request, so the button just keeps reading "Redeeming…" for as long as
// it takes (see server/utils/codeRedemption.js). Deliberately reuses the exact same `submitting`
// state/button copy a normal request already shows: nothing on this page should look any
// different for a redemption that's taking a while.
// Each check also asks the server to retry releasing the hold (it releases once 3 other players
// have claimed the code). Checks run at 5s, 10s and 30s after the redemption started, then keep
// going every 30s so the button never gets stuck if the code is slow to be claimed by others.
const POLL_DELAYS_MS = [5000, 10000, 30000]
const POLL_REPEAT_MS = 30000
let pollHandle = null
let pollToken = 0
function stopPolling() {
  pollToken++
  if (pollHandle) { clearTimeout(pollHandle); pollHandle = null }
}
function startPolling(submittedCode) {
  stopPolling()
  const token = pollToken
  const startedAt = Date.now()
  let attempt = 0
  const schedule = () => {
    // Delays are measured from the start (5s, 10s, 30s), so the 2nd check fires 5s after the 1st
    // and the 3rd 20s after the 2nd; later checks repeat every POLL_REPEAT_MS.
    const target = attempt < POLL_DELAYS_MS.length ? startedAt + POLL_DELAYS_MS[attempt] : Date.now() + POLL_REPEAT_MS
    pollHandle = setTimeout(check, Math.max(0, target - Date.now()))
  }
  const check = async () => {
    pollHandle = null
    attempt++
    try {
      const status = await $fetch('/api/redeem/status', { params: { code: submittedCode } })
      if (token !== pollToken) return
      if (!status?.redeeming) { stopPolling(); applySuccess(status); return }
    } catch (err) {
      if (token !== pollToken) return
      const statusCode = err?.statusCode || err?.response?.status
      // A 4xx here means retrying won't help — the session expired (401) or the hold is simply
      // gone (404) — so stop rather than leaving the button stuck on "Redeeming…" and polling
      // forever with nothing left to wait for. Anything else (a network blip, a brief 5xx) is
      // worth just trying again on the next tick.
      if (statusCode && statusCode < 500) {
        stopPolling()
        submitting.value = false
        showToast(statusCode === 401 ? 'Please sign in again to see your redemption.' : 'Something went wrong — please try the code again.', 'error')
        return
      }
    }
    schedule()
  }
  schedule()
}
onBeforeUnmount(stopPolling)

function applySuccess(payload) {
  rewards.value.points = payload.points ?? 0
  rewards.value.ctoons = payload.ctoons ?? []
  rewards.value.backgrounds = payload.backgrounds ?? []
  rewards.value.avatars = payload.avatars ?? []
  packTiles.value = (payload.packs ?? []).map(p => ({ packId: p.packId, name: p.name, imagePath: p.imagePath, userPackIds: [...p.userPackIds] }))
  hadPacks.value = packTiles.value.length > 0
  success.value = true
  submitting.value = false

  balloons.value = Array.from({ length: 30 }, (_, i) => ({
    id: i,
    left: Math.random() * 90 + '%',
    delay: (Math.random() * 1.5) + 's'
  }))
  showBalloons.value = true
  setTimeout(() => { showBalloons.value = false }, 5000)
}

// Resumes the "Redeeming…" state (and its polling) across a reload — see server/api/redeem/
// pending.get.js. A no-op for everyone else: it only ever reports something when a hold is
// still open for this exact account.
onMounted(async () => {
  try {
    const res = await $fetch('/api/redeem/pending')
    if (res?.pending && res.code) {
      submitting.value = true
      startPolling(res.code)
    }
  } catch {
    // Nothing to resume — carry on with an ordinary empty form.
  }
})

async function submit() {
  if (submitting.value) return
  submitting.value = true
  success.value = false
  packTiles.value = []
  hadPacks.value = false
  rewards.value = { points: 0, ctoons: [], backgrounds: [], avatars: [] }

  const submittedCode = code.value.trim()
  try {
    const payload = await $fetch('/api/redeem', {
      method: 'POST',
      body: { code: submittedCode }
    })

    if (payload?.redeeming) {
      // Held — leave `submitting` on (the button keeps reading "Redeeming…") and poll quietly
      // in the background until it actually resolves. See startPolling/applySuccess above.
      code.value = ''
      startPolling(submittedCode)
      return
    }

    code.value = ''
    applySuccess(payload)
  } catch (err) {
    const msg = err?.data?.statusMessage || err?.message || 'An unexpected error occurred.'
    showToast(msg, 'error')
    submitting.value = false
  }
}
</script>

<style>
html {
  min-height: 100vh;
  background: linear-gradient(
    to bottom,
    #000000 0px,
    #000000 65px,
    #003466 115px,
    #003466 100%
  ) no-repeat fixed !important;
}

body {
  background: transparent !important;
  min-height: 100vh;
}
</style>

<style scoped>
.rd-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: 12px;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  justify-content: center;
}

.rd-panel {
  width: 100%;
  max-width: 440px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  padding: 24px;
}

.rd-title {
  font-size: 1.25rem;
  font-weight: 600;
  color: #fff;
  margin-bottom: 16px;
}

.rd-label {
  display: block;
  font-size: 0.8125rem;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 4px;
}

.rd-input {
  display: block;
  width: 100%;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  padding: 8px 12px;
  color: #fff;
  font-size: 0.875rem;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.15s;
}

.rd-input::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.rd-input:focus {
  border-color: var(--OrbitLightBlue, #3399cc);
}

.rd-btn {
  margin-top: 12px;
  width: 100%;
  background: var(--OrbitDarkBlue, #003466);
  border: 1px solid var(--OrbitLightBlue, #3399cc);
  color: #fff;
  border-radius: 8px;
  padding: 9px;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
}

.rd-btn:hover {
  background: var(--OrbitLightBlue, #3399cc);
}

.rd-success-wrap {
  margin-top: 20px;
}

.rd-success-heading {
  font-weight: 600;
  color: #86efac;
  margin-bottom: 12px;
}

.rd-points-badge {
  margin-bottom: 16px;
  background: rgba(134, 239, 172, 0.1);
  border: 1px solid rgba(134, 239, 172, 0.3);
  border-radius: 10px;
  padding: 10px 14px;
  color: #86efac;
  font-size: 0.875rem;
  font-weight: 600;
}

.rd-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.rd-card {
  position: relative;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.rd-qty {
  position: absolute;
  top: 8px;
  right: 8px;
  background: var(--OrbitDarkBlue, #003466);
  border: 1px solid var(--OrbitLightBlue, #3399cc);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
}

.rd-card-name {
  font-size: 0.875rem;
  font-weight: 600;
  color: #fff;
  text-align: center;
  margin-top: 16px;
  margin-bottom: 8px;
  word-break: break-word;
}

.rd-card-img-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin-bottom: 10px;
}

.rd-card-img-wrap--clickable {
  cursor: pointer;
  border-radius: 8px;
  transition: transform 0.12s ease;
}
.rd-card-img-wrap--clickable:hover,
.rd-card-img-wrap--clickable:focus-visible {
  transform: scale(1.04);
  outline: none;
}
.rd-card-img-wrap--clickable:focus-visible {
  box-shadow: 0 0 0 3px rgba(51, 153, 204, 0.6);
}

.rd-card-img {
  max-width: 100%;
  height: 112px;
  object-fit: contain;
}

.rd-card-meta {
  font-size: 0.6875rem;
  text-align: center;
  color: rgba(255, 255, 255, 0.5);
}

.rd-packs { margin-bottom: 20px; }
.rd-pack-fallback { font-size: 3rem; }
.rd-open-btn {
  width: 100%;
  min-height: 44px;
  border: 1px solid #14532d;
  border-radius: 8px;
  background: #15803d;
  color: #fff;
  font-size: 0.9375rem;
  font-weight: 700;
  cursor: pointer;
}
.rd-open-btn:hover { background: #166534; }
.rd-open-btn:focus-visible, .rd-link:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
.rd-packs-note { margin: 12px 0 0; font-size: 0.8125rem; line-height: 1.5; color: rgba(255, 255, 255, 0.75); }
.rd-link { color: #9fd1ff; font-weight: 600; text-decoration: underline; }
.rd-btn:disabled { opacity: 0.6; cursor: progress; }

.rd-bgs {
  margin-top: 20px;
}

.rd-bgs-title {
  font-weight: 600;
  color: #fff;
  margin-bottom: 10px;
}

.rd-bg-card {
  display: flex;
  align-items: center;
  gap: 10px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  padding: 10px;
}

.rd-bg-img {
  width: 64px;
  height: 40px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  flex-shrink: 0;
}

.rd-bg-label {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #fff;
}

.rd-bg-sub {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.4);
}

.rd-toast {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  padding: 10px 20px;
  border-radius: 8px;
  font-size: 0.875rem;
  font-weight: 500;
  z-index: 9999;
  pointer-events: none;
  white-space: pre-wrap;
  max-width: 420px;
  text-align: center;
  box-shadow: 0 4px 12px rgba(0,0,0,0.4);
}
.rd-toast.error   { background: #dc2626; color: #fff; }
.rd-toast.success { background: #16a34a; color: #fff; }

.rd-toast-fade-enter-active,
.rd-toast-fade-leave-active { transition: opacity 0.2s, transform 0.2s; }
.rd-toast-fade-enter-from,
.rd-toast-fade-leave-to { opacity: 0; transform: translateX(-50%) translateY(-8px); }

.rd-balloons {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: hidden;
  z-index: 10;
}

.rd-balloon {
  position: absolute;
  bottom: -2rem;
  font-size: 2rem;
  animation: rd-rise 4s ease-in forwards;
}

@media (prefers-reduced-motion: reduce) {
  .rd-balloons { display: none; }
}

@keyframes rd-rise {
  0% { transform: translateY(0) scale(1); opacity: 1; }
  100% { transform: translateY(-120vh) scale(1.2); opacity: 0; }
}
</style>
