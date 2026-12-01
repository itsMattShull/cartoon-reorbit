<template>
  <div ref="triggerWrap" class="encyclopedia-trigger-wrap">
    <BlueButton
      type="button"
      class="encyclopedia-trigger"
      :style="{ height: buttonHeight }"
      data-nav-sound="encyclopedia"
      aria-haspopup="true"
      :aria-expanded="open"
      @click="toggle"
    >
      Encyclopedia
      <span class="encyclopedia-caret" :class="{ 'encyclopedia-caret-open': open }" aria-hidden="true">▾</span>
    </BlueButton>

    <!-- Teleported to <body>, not just position:absolute in place — `.site-container` gets
         `transform: scale()` on desktop (see layouts/newsite-template.vue's own comment on
         fluidLayout), which makes it the containing block for any `position: fixed` descendant,
         and both it and `.topbar`/`.topbar-primary` are `overflow: hidden`. A panel left in place
         would be clipped by the first and mispositioned by the second — Teleport escapes both,
         same reason every modal in this app (AuctionModal, EconomyIndexModal, ...) does it. -->
    <Teleport to="body">
      <div
        v-if="open"
        ref="panelRef"
        class="nav-encyclopedia-dropdown-panel"
        role="menu"
        :style="panelStyle"
      >
        <NuxtLink to="/economy" class="nav-encyclopedia-dropdown-item" data-nav-sound="toononomics" role="menuitem" @click="close">
          Toononomics
        </NuxtLink>
        <NuxtLink to="/encyclopedia" class="nav-encyclopedia-dropdown-item" data-nav-sound="lore" role="menuitem" @click="close">
          Lore
        </NuxtLink>
        <NuxtLink to="/tutorial" class="nav-encyclopedia-dropdown-item" data-nav-sound="tutorial" role="menuitem" @click="close">
          Tutorial
        </NuxtLink>
        <NuxtLink to="/reorbit-round-up" class="nav-encyclopedia-dropdown-item" data-nav-sound="reorbit-round-up" role="menuitem" @click="close">
          ReOrbit Round-Up
        </NuxtLink>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
defineProps({
  buttonHeight: {
    type: String,
    default: '22px'
  }
})

const open = ref(false)
const triggerWrap = ref(null)
const panelRef = ref(null)
const panelStyle = ref({})
const route = useRoute()

function positionPanel() {
  const trigger = triggerWrap.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  // 190, not 160 — wide enough for "ReOrbit Round-Up" without wrapping at the item's own
  // font-size/weight (the longest label in this panel).
  const PANEL_WIDTH = 190
  const GAP = 4
  const VIEWPORT_MARGIN = 8
  // Right-align to the trigger's right edge if left-aligning would run the panel past the
  // viewport's right edge (the button sits near the right end of the top bar) — otherwise
  // left-align, so it doesn't jut out past the left edge on a narrow mobile viewport either.
  // Both branches are clamped to VIEWPORT_MARGIN so neither can push the panel's near edge
  // off-screen even in a hypothetical viewport narrower than PANEL_WIDTH itself.
  const overflowsRight = rect.left + PANEL_WIDTH > window.innerWidth - VIEWPORT_MARGIN
  panelStyle.value = {
    position: 'fixed',
    top: `${rect.bottom + GAP}px`,
    left: overflowsRight ? 'auto' : `${Math.max(VIEWPORT_MARGIN, rect.left)}px`,
    right: overflowsRight ? `${Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.right)}px` : 'auto',
    width: `${PANEL_WIDTH}px`,
  }
}

function onDocumentPointerDown(event) {
  if (triggerWrap.value?.contains(event.target)) return
  if (panelRef.value?.contains(event.target)) return
  close()
}

function onKeydown(event) {
  if (event.key === 'Escape') close()
}

function toggle() {
  if (open.value) {
    close()
  } else {
    open.value = true
    nextTick(positionPanel)
  }
}

function close() {
  open.value = false
}

let isMounted = true

watch(open, (isOpen) => {
  if (typeof document === 'undefined') return
  if (isOpen) {
    // Deferred a tick so the click that opened the dropdown doesn't also immediately close it
    // via this same listener (it hasn't finished bubbling yet when `open` first flips true). The
    // guard below covers the narrow window where `open` flips back to false again (e.g. a
    // same-tick route change closing it) or the component unmounts before this callback runs —
    // without it, listeners could get added with nothing left to ever remove them.
    nextTick(() => {
      if (!isMounted || !open.value) return
      document.addEventListener('click', onDocumentPointerDown)
      document.addEventListener('keydown', onKeydown)
      window.addEventListener('resize', positionPanel)
      window.addEventListener('scroll', positionPanel, true)
    })
  } else {
    document.removeEventListener('click', onDocumentPointerDown)
    document.removeEventListener('keydown', onKeydown)
    window.removeEventListener('resize', positionPanel)
    window.removeEventListener('scroll', positionPanel, true)
  }
})

// Closes the menu on navigation (e.g. back/forward, or any other in-app link) rather than
// leaving it open and misplaced over whatever page the user lands on.
watch(() => route.fullPath, close)

onBeforeUnmount(() => {
  isMounted = false
  document.removeEventListener('click', onDocumentPointerDown)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', positionPanel)
  window.removeEventListener('scroll', positionPanel, true)
})
</script>

<style scoped>
.encyclopedia-trigger-wrap {
  /* NOT display:contents (the old .nav-link wrapper pattern in NavRight.vue/NavLeft.vue) — that
     generates no box at all, so getBoundingClientRect() on it in positionPanel() below would
     return a zero/(0,0) rect instead of the trigger's real on-screen position. inline-flex keeps
     it sized to exactly its BlueButton child, so it still behaves like one flex item inside
     .nav-right's own flex row. */
  display: inline-flex;
  align-items: center;
}

.encyclopedia-trigger {
  display: inline-flex !important;
  align-items: center;
  gap: 4px;
}

@media (max-width: 768px) {
  /* Matches the .blue-button shrink NavRight.vue applies at this breakpoint (see its own
     comment) — without this, the caret would keep its full-size gap while the button's own
     font/padding shrink around it, throwing off the otherwise-tightened row. */
  .encyclopedia-trigger {
    gap: 2px;
  }
}

.encyclopedia-caret {
  display: inline-block;
  font-size: 0.7em;
  line-height: 1;
  transition: transform 0.15s ease;
}

.encyclopedia-caret-open {
  transform: rotate(180deg);
}
</style>

<style>
/* Unscoped: this panel is teleported to <body>, outside this component's own scoped-style
   subtree, so a `scoped` block (which relies on a data-v-* attribute Vue only adds within the
   component's own rendered tree) would never match it. */
.nav-encyclopedia-dropdown-panel {
  z-index: 1100;
  background: #062a4a;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 10px;
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  padding: 4px;
  box-sizing: border-box;
}

.nav-encyclopedia-dropdown-item {
  display: block;
  padding: 8px 10px;
  font-size: 0.85rem;
  font-weight: 600;
  color: #fff;
  text-decoration: none;
  border-radius: 6px;
  white-space: nowrap;
}

.nav-encyclopedia-dropdown-item:hover,
.nav-encyclopedia-dropdown-item:focus {
  background: rgba(255, 255, 255, 0.12);
}
</style>
