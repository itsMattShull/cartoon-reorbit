<!--
  The scrolling strip of public codes that sits between the ad bar and the nav bar
  (mounted by layouts/newsite-template.vue, which also owns the data and decides whether the
  row exists at all — this component only draws what it is given).

  Which codes arrive here is decided on the server: server/utils/publicCodes.js.
-->
<template>
  <div class="code-marquee" role="region" aria-label="Current codes">
    <NuxtLink to="/redeem" class="cm-label">Codes</NuxtLink>

    <div class="cm-viewport">
      <!-- A real list of real links, not aria-hidden: each code is something a player can act
           on, so a screen reader or the Tab key reaches every one, in the order shown. -->
      <ul
        ref="trackEl"
        class="cm-track"
        :class="{ 'cm-track-static': reducedMotion }"
        :style="trackStyle"
      >
        <li v-for="c in codes" :key="c.code" class="cm-item">
          <NuxtLink
            :to="{ path: '/redeem', query: { code: c.code } }"
            class="cm-code"
            :title="`Redeem ${c.code}`"
          >{{ c.code }}</NuxtLink>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'

defineProps({
  // [{ code, expiresAt }] — already filtered and ordered by the layout.
  codes: { type: Array, default: () => [] }
})

// Slow enough to read and copy down a code as it passes.
const SPEED_PX_PER_SEC = 45
// Used only for the first frame, before the track has been measured.
const FALLBACK_SECONDS = 30

const trackEl = ref(null)
const trackWidth = ref(0)
const reducedMotion = ref(false)

// The animation always travels exactly one track width (see the CSS), so a constant speed
// means the duration has to follow the width: more codes take longer to go by, not faster.
const trackStyle = computed(() => {
  if (reducedMotion.value) return {}
  const seconds = trackWidth.value > 0 ? trackWidth.value / SPEED_PX_PER_SEC : FALLBACK_SECONDS
  return { animationDuration: `${seconds.toFixed(2)}s` }
})

let resizeObserver = null
let motionQuery = null
const onMotionChange = e => { reducedMotion.value = e.matches }

// offsetWidth is the layout width, untouched by the `transform: scale()` on the site chrome,
// which is what the animation's own translateX is measured in too.
const measure = () => { trackWidth.value = trackEl.value?.offsetWidth || 0 }

onMounted(() => {
  if (window.matchMedia) {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotion.value = motionQuery.matches
    motionQuery.addEventListener?.('change', onMotionChange)
  }
  measure()
  if (typeof ResizeObserver !== 'undefined' && trackEl.value) {
    // Fires when codes are added or removed, and when the strip itself is resized.
    resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(trackEl.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  motionQuery?.removeEventListener?.('change', onMotionChange)
})
</script>

<style scoped>
.code-marquee {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
  min-height: 24px;
  box-sizing: border-box;
  color: #fff;
  font-size: 0.8rem;
  line-height: 1;
}

.cm-label {
  flex-shrink: 0;
  align-self: stretch;
  display: flex;
  align-items: center;
  padding: 0 10px;
  background: var(--OrbitLightBlue);
  color: #fff;
  font-weight: 700;
  font-size: 0.7rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  text-decoration: none;
}

.cm-viewport {
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

/* A classic marquee, done in CSS so nothing runs on the main thread:
   `padding-left: 100%` pushes the codes just past the right edge of the strip, and the
   animation then slides the whole track (padding included) left by its own full width,
   which carries the last code off the left edge before starting over. */
.cm-track {
  display: inline-flex;
  align-items: center;
  gap: 28px;
  /* Without an explicit max-content width the track is capped at the strip's own width, and a
     long run of codes would overflow it and be cut off before the animation reaches the end. */
  box-sizing: content-box;
  width: max-content;
  margin: 0;
  padding: 0 0 0 100%;
  list-style: none;
  white-space: nowrap;
  will-change: transform;
  animation: cm-scroll 30s linear infinite;
}

/* Stop under the pointer or keyboard focus, so a code can be read, copied, or clicked. */
.code-marquee:hover .cm-track,
.code-marquee:focus-within .cm-track {
  animation-play-state: paused;
}

/* Players who ask for reduced motion get the same codes as a still row they can scroll. */
.cm-track-static {
  animation: none;
  padding-left: 10px;
  padding-right: 10px;
}

.cm-viewport:has(.cm-track-static) {
  overflow-x: auto;
  scrollbar-width: none;
}

.cm-item {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}

/* A separator between codes, but not before the first. */
.cm-item + .cm-item::before {
  content: '•';
  margin-right: 28px;
  opacity: 0.6;
}

.cm-code {
  color: #fff;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-decoration: none;
}

.cm-code:hover,
.cm-code:focus-visible {
  text-decoration: underline;
  outline: none;
}

@keyframes cm-scroll {
  from { transform: translateX(0); }
  to   { transform: translateX(-100%); }
}
</style>
