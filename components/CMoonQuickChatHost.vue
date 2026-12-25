<template>
  <!-- Rendered as a layout-root sibling (see layouts/newsite-template.vue, same placement as
       CMoonBattlePopupHost/CMoonRewardModal below it) rather than from inside the raid page
       itself — `.site-container` gets `transform: scale()` on desktop (see the Onboarding
       comment just above this component's own mount point in that layout), which makes it a
       containing block for `position: fixed` descendants; mounted here, this escapes that and
       behaves like a true viewport-fixed overlay on every device. `pointer-events: none` on both
       layers (never overridden below) is what satisfies "doesn't disrupt the UI at all" — a
       bubble can't ever intercept a tap/click meant for the page underneath it. -->
  <div v-if="bubbles.length" class="cqc-stack" aria-live="polite">
    <TransitionGroup name="cqc-bubble" tag="div" class="cqc-stack-inner">
      <div v-for="b in bubbles" :key="b.id" class="cqc-bubble">
        <span class="cqc-bubble-user">{{ b.username || 'Someone' }}:</span>
        <span class="cqc-bubble-text">{{ b.text }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
// Global host for the cMoon raid "quick chat" feed (see cmoonraid:quickChat's own comment in
// server/utils/cmoonRaidSocket.js) — one fading bubble per message, shown for QUICK_CHAT_SHOW_MS
// then removed. Only shown while actually on a raid page: the shared useCMoonRaidSocket() socket
// can still be joined to a raid room (and so still receiving its events) for a moment after the
// player navigates elsewhere, and this component existing doesn't change that, since the socket
// is a module-level singleton the whole app shares regardless of which component calls the
// composable or where.
import { ref, computed, watch } from 'vue'
import { useRoute } from '#imports'

const QUICK_CHAT_SHOW_MS = 5000
// At most this many on screen at once — a full 8-player raid firing in the same instant
// shouldn't stack the whole viewport full of bubbles; the oldest just drops off early.
const MAX_VISIBLE = 4

const route = useRoute()
const onRaidPage = computed(() => route.path.startsWith('/cmoon-raid/'))
const raidSocket = useCMoonRaidSocket()

const bubbles = ref([])
const timers = new Map()

function removeBubble(id) {
  bubbles.value = bubbles.value.filter(b => b.id !== id)
  const t = timers.get(id)
  if (t) { clearTimeout(t); timers.delete(id) }
}

watch(() => raidSocket.quickChatEvents.value, (events) => {
  if (!onRaidPage.value || !events.length) return
  // Every entry not already bubbled, not just the newest — Vue can batch several synchronous
  // pushes onto quickChatEvents (e.g. two players firing in the same tick) into a single watcher
  // run, and looking at only the last one would silently drop every earlier message in that batch.
  const shown = new Set(bubbles.value.map(b => b.id))
  const unseen = events.filter(e => e?.id && !shown.has(e.id))
  if (!unseen.length) return
  bubbles.value = [...bubbles.value, ...unseen].slice(-MAX_VISIBLE)
  for (const e of unseen) {
    timers.set(e.id, setTimeout(() => removeBubble(e.id), QUICK_CHAT_SHOW_MS))
  }
})

// Leaving the raid page entirely clears whatever's still showing rather than letting a bubble
// outlive the page it was meant for.
watch(onRaidPage, (isOn) => {
  if (isOn) return
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  bubbles.value = []
})
</script>

<style scoped>
.cqc-stack {
  position: fixed;
  /* env() falls back to 0px on a browser that doesn't support it, same safe-area discipline the
     rest of this codebase's fixed-position mobile chrome already uses. */
  top: calc(env(safe-area-inset-top, 0px) + 56px);
  left: 0;
  right: 0;
  z-index: 4000;
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.cqc-stack-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 100%;
  max-width: 420px;
  padding: 0 10px;
}
.cqc-bubble {
  pointer-events: none;
  max-width: 100%;
  display: flex;
  align-items: baseline;
  gap: 5px;
  background: rgba(17, 24, 39, 0.88);
  color: #fff;
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 12px;
  line-height: 1.3;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
}
.cqc-bubble-user {
  flex-shrink: 0;
  font-weight: 800;
  opacity: 0.85;
}
.cqc-bubble-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Fade in/out only — no slide/scale — so a bubble never nudges its neighbors around mid-fade. */
.cqc-bubble-enter-active { transition: opacity 0.3s ease; }
.cqc-bubble-leave-active { transition: opacity 0.3s ease; position: absolute; }
.cqc-bubble-enter-from, .cqc-bubble-leave-to { opacity: 0; }
.cqc-bubble-move { transition: transform 0.3s ease; }
@media (prefers-reduced-motion: reduce) {
  .cqc-bubble-enter-active, .cqc-bubble-leave-active, .cqc-bubble-move { transition: none; }
}
</style>
