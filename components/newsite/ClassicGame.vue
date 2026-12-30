<!--
  The screen of one classic game, and the game running on it. The game code finds these elements by
  id and changes them itself, so they are rendered once (v-once) and Vue never patches them.
  Everything here is scoped to this component; utils/classicGameHost.js keeps the code inside it.
-->
<template>
  <!-- On upright phones the outer element gives the game only the height it needs. -->
  <div class="cg-fit" :style="fit">
  <div ref="box" class="cg">
    <BattleBlitzScreen v-if="hasOwnScreen" @online="online.press()" />
    <BattleBlitzOnline v-if="hasOwnScreen" ref="online" :game="handle" />
    <div v-if="!hasOwnScreen" v-once id="app">
      <div id="stage">
        <canvas id="c" aria-label="Game"></canvas>
        <input v-if="hasNameBox" id="nm" aria-label="Your name" autocomplete="off" autocapitalize="words" spellcheck="false">
        <button id="go" type="button">Loading…</button>
      </div>
      <div id="bar" :class="{ 'bar-tall': hasHideButton }">
        <button v-if="hasHideButton" id="hide" type="button">Hide</button>
        <button id="snd" type="button" aria-label="Sound" aria-pressed="true">
          <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z" /><path id="w" d="M17 9a4 4 0 0 1 0 6M19.5 6.500a8 8 0 0 1 0 11" /></svg>
        </button>
        <button id="fs" type="button" aria-label="Full screen">
          <svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
        </button>
      </div>
    </div>
    <div v-if="hasPad" v-once id="pad" hidden>
      <div class="k">
        <button type="button" data-k="37" aria-label="Left">◀</button>
        <button type="button" data-k="39" aria-label="Right">▶</button>
      </div>
      <div class="k r">
        <div class="v">
          <button type="button" data-k="38" aria-label="Up">▲</button>
          <button type="button" data-k="40" aria-label="Down">▼</button>
        </div>
        <button id="act" type="button" data-k="32">SPACE</button>
      </div>
    </div>
  </div>
  </div>
</template>

<script setup>
import { ref, shallowRef, onMounted, onBeforeUnmount } from 'vue'
import { fetchClassicGame, startClassicGame } from '@/utils/classicGameHost'
import { createClassicGameWatcher } from '@/utils/classicGameWatchers'
import BattleBlitzScreen from '@/components/newsite/BattleBlitzScreen.vue'
import BattleBlitzOnline from '@/components/newsite/BattleBlitzOnline.vue'

const props = defineProps({
  slug: { type: String, required: true }
})
// 'progress' carries { type: 'run-start' | 'seconds' | 'milestone', … } as the game is played.
const emit = defineEmits(['progress', 'failed'])

const hasOwnScreen = props.slug === 'teen-titans-battle-blitz'
const hasNameBox = ['operation-startup', 'ghost-chaser', 'mini-golf'].includes(props.slug)
const hasHideButton = props.slug === 'food-bash'
const hasPad = props.slug === 'operation-startup'
// For fitting the box to the game: its stage's height as a share of the width, and the room its
// sizing code keeps back for the buttons.
const fit = {
  '--stage-height': ['food-bash', 'clone-a-doodle-doo'].includes(props.slug) ? `${330 / 432 * 100}%` : `${400 / 600 * 100}%`,
  '--button-room': hasHideButton ? '74px' : '54px',
  // The same with its touch controls showing (.pads).
  '--pad-room': hasOwnScreen ? '412px' : '268px'
}

const box = ref(null)
const online = ref(null)
// Shallow: Vue must not wrap the game's own objects.
const handle = shallowRef(null)
let session = null
let timer = null
let left = false

onMounted(async () => {
  try {
    const loaded = await fetchClassicGame(props.slug)
    if (left) return
    session = startClassicGame(loaded, box.value)
    handle.value = session.handle
    const check = createClassicGameWatcher(props.slug, session.handle, event => emit('progress', event))
    let reported = false
    timer = setInterval(() => {
      try {
        check()
      } catch (err) {
        if (!reported) console.error('[classic-game] watcher failed', err)
        reported = true
      }
    }, 100)
  } catch (err) {
    console.error('[classic-game] could not start', err)
    if (!left) emit('failed')
  }
})

onBeforeUnmount(() => {
  left = true
  clearInterval(timer)
  session?.destroy()
})
</script>

<style scoped>
.cg-fit {
  position: absolute;
  inset: 0;
}

/*
  The games are wider than tall, so on an upright phone a box filling the screen is mostly empty.
  Make it the game's own height plus room for its buttons.
*/
@media (max-width: 768px) and (orientation: portrait) {
  .cg-fit { position: relative; inset: auto; padding-bottom: calc(var(--stage-height) + var(--button-room)); }
  /* The game adds .pads when it shows its on-screen controls. */
  .cg-fit:has(> .cg.pads) { padding-bottom: calc(var(--stage-height) + var(--pad-room)); }
}

/* The box stands in for the game's own page, so its layout rules measure this box, not the window. */
.cg {
  position: absolute;
  inset: 0;
  overflow: hidden;
  overscroll-behavior: none;
  container-type: size;
  border-radius: 8px;
  color: #e8ecf2;
  font: 600 16px system-ui, sans-serif;
  line-height: normal;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

/* The page shows around the game; full screen has no page behind it. */
.cg:fullscreen { background: #12161c; }

.cg,
.cg * {
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

#app {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  touch-action: none;
}

#stage { position: relative; line-height: 0; }
canvas { display: block; touch-action: none; }

#nm {
  display: none;
  position: absolute;
  margin: 0;
  padding: 0 4px;
  border: 0;
  outline: none;
  background: transparent;
  font-family: system-ui, sans-serif;
  font-weight: 700;
  line-height: 1;
  -webkit-user-select: text;
  user-select: text;
}

#bar { display: flex; gap: 8px; height: 44px; }
#bar button {
  width: 44px;
  height: 44px;
  padding: 11px;
  border: 0;
  border-radius: 10px;
  background: #232a35;
  color: #e8ecf2;
  cursor: pointer;
}
#bar svg {
  display: block;
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

#bar.bar-tall { height: 64px; align-items: center; }
#bar #hide {
  width: 150px;
  height: 64px;
  padding: 0;
  background: #e0a21b;
  color: #1a1206;
  font: 700 18px system-ui, sans-serif;
  touch-action: none;
}
#bar #hide:active { background: #ffc44a; }

#go {
  position: absolute;
  inset: 0;
  width: 100%;
  border: 0;
  background: #12161ccc;
  color: #fff;
  font: 700 22px system-ui, sans-serif;
  line-height: 1.3;
  cursor: pointer;
}

button:focus-visible { outline: 3px solid #ffd34d; outline-offset: 2px; }

#pad {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 24px;
  z-index: 2;
  display: flex;
  justify-content: space-between;
  padding: 0 14px;
  pointer-events: none;
}
#pad[hidden] { display: none; }
#pad .k { display: flex; gap: 8px; align-items: center; pointer-events: auto; touch-action: none; }
#pad .v { display: flex; flex-direction: column; gap: 8px; }
#pad button {
  width: 70px;
  height: 84px;
  border: 0;
  border-radius: 16px;
  background: #2b3546;
  color: #fff;
  font: 700 26px system-ui, sans-serif;
  touch-action: none;
  pointer-events: auto;
}
#pad .v button { width: 66px; height: 70px; }
#pad #act {
  width: 92px;
  height: 92px;
  border-radius: 50%;
  background: #d8282f;
  font-size: 16px;
  letter-spacing: .04em;
}
#pad button.on { background: #ffd21f; color: #111; }

@container (min-aspect-ratio: 3/2) and (max-height: 520px) {
  #app { flex-direction: row; }
  #bar,
  #bar.bar-tall { flex-direction: column; height: auto; }
  #bar #hide { width: 84px; height: 110px; }
}

@container (orientation: portrait) {
  .cg.pads #app { justify-content: flex-start; padding-top: 24px; }
}

@container (orientation: landscape) {
  #pad { bottom: 14px; padding: 0 8px; }
  #pad .k { gap: 6px; }
  #pad .k:not(.r) button { width: 54px; height: 92px; }
  #pad .r { flex-direction: column; }
  #pad .v button { width: 84px; height: 62px; }
  #pad #act { width: 84px; height: 84px; }
}

@container (min-aspect-ratio: 3/2) and (max-height: 520px) {
  .cg.pads #bar { position: absolute; left: 10px; top: 10px; flex-direction: row; }
}
</style>
