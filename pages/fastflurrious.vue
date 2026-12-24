<template>
  <div class="ff-wrapper">
    <div class="ff-stage">
      <!-- The game is a self-contained HTML5 conversion of the original Flash game, served as
           static files from public/games/fastflurrious/. It runs in a frame because its runtime
           claims globals (it even shadows KeyboardEvent) and listens for keys on its own
           window — neither of which should leak into the site. -->
      <iframe
        ref="frame"
        class="ff-frame"
        src="/games/fastflurrious/index.html"
        title="The Powerpuff Girls: Fast and Flurrious"
        allow="autoplay"
        @load="focusGame"
      ></iframe>
    </div>

    <p class="ff-hint">
      <b>Left / Right</b> steer · <b>Space</b> jump · in mid-air <b>1 / 2 / 3</b> or the
      <b>arrow keys</b> do tricks · on phones <b>swipe</b> to steer and <b>double-tap</b> to jump
    </p>
  </div>
</template>

<script setup>
import { ref } from 'vue'

definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  showAdbar: true,
  showNav: true,
  // The stage is 432x330 and scales up; it wants the width, and a playfield that can scroll
  // out from under the player is a bad time in a steering game.
  showSidebar: false,
  showFooter: false,
  fitHeight: true,
  ssr: false,
  title: 'Fast and Flurrious',
  description: 'Race down the slopes of Townsville in The Powerpuff Girls: Fast and Flurrious on Cartoon ReOrbit.'
})

const { clearSidebarMiddle } = useNewsiteLayout()
clearSidebarMiddle()

const frame = ref(null)

// Keys only reach the game while its frame has focus. Focus it once loaded so the arrow keys
// and Space work without the player having to click the stage first.
function focusGame() {
  try { frame.value?.contentWindow?.focus() } catch {}
}
</script>

<style scoped>
.ff-wrapper {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 8px;
  box-sizing: border-box;
  background: #0b1a2b;
}

.ff-stage {
  flex: 1 1 auto;
  width: 100%;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Sized to the stage's own 432:330 shape so the frame has no dead bands to swallow taps. */
.ff-frame {
  display: block;
  aspect-ratio: 432 / 330;
  width: auto;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  border: 3px solid #2a4a6e;
  border-radius: 10px;
  background: #80d5ff;
}

.ff-hint {
  flex: 0 0 auto;
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.4;
  color: #9fc2e6;
  text-align: center;
}
.ff-hint b { color: #ffd23f; }

@media (max-width: 768px) {
  .ff-wrapper { height: auto; }
  .ff-stage { flex: none; }
  .ff-frame { width: 100%; height: auto; }
}
</style>
