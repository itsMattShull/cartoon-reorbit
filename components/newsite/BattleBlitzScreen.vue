<!--
  Teen Titans Battle Blitz's screen, shown inside components/newsite/ClassicGame.vue's box. It has
  more on it than the other classic games: a touch stick with one-tap special moves, a second set of
  controls for two players on one device, and a dialog for online play by room code. The game finds these elements by id, fills in the
  move and dialog buttons, and puts these classes on the box:
    pads   touch controls are in use        fight  a fight is on screen
    easy   special moves are one tap        vs     two players on this device
    onl    playing a friend online
-->
<template>
  <div v-once id="app">
    <div id="stage">
      <canvas id="c" aria-label="Game"></canvas>
      <button id="go" type="button">Loading…</button>
    </div>
    <div id="bar">
      <button id="snd" type="button" aria-label="Sound" aria-pressed="true">
        <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z" /><path id="w" d="M17 9a4 4 0 0 1 0 6M19.5 6.500a8 8 0 0 1 0 11" /></svg>
      </button>
      <button id="fs" type="button" aria-label="Full screen">
        <svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
      </button>
      <button id="psb" type="button" aria-label="Pause and show moves">
        <svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14" /></svg>
      </button>
      <button id="ez" type="button" aria-label="One-tap special moves">
        <svg viewBox="0 0 24 24"><path d="M13 3L5 14h6l-1 7 8-11h-6z" /></svg>
      </button>
      <button id="two" type="button" aria-pressed="false">2 PLAYERS</button>
      <button id="onl" type="button">ONLINE</button>
      <div id="who">
        <strong>Hero</strong> W A S D to move, F punch, G kick<br>
        <strong>Villain</strong> arrows to move, K punch, L kick
      </div>
    </div>
    <div id="note"><span></span><button id="swap" type="button">SWAP SIDES</button></div>
  </div>

  <div v-once id="net" role="dialog" aria-modal="true" aria-label="Play online" hidden>
    <div class="card">
      <h2 id="nt"></h2>
      <p id="np1"></p>
      <div id="ncode"></div>
      <input id="nin" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Room code">
      <div id="nb"></div>
    </div>
  </div>

  <div v-once id="pad">
    <div id="sp" class="mv"></div>
    <div id="cl" class="mv"></div>
    <div id="stick" class="stick" role="application" aria-label="Slide to move, jump and duck">
      <i>◀</i><i>▶</i><i>▲</i><i>▼</i><b class="knob"></b>
    </div>
    <div id="hit"><button type="button">PUNCH</button><button type="button">KICK</button></div>
  </div>

  <div v-once id="pad2">
    <div v-for="side in SIDES" :id="side.id" :key="side.id" class="vp">
      <div class="tag">{{ side.name }}</div>
      <div class="mv"></div>
      <div class="vhit"><button type="button">PUNCH</button><button type="button">KICK</button></div>
      <div class="stick" role="application" :aria-label="`${side.name}: slide to move, jump and duck`">
        <i>◀</i><i>▶</i><i>▲</i><i>▼</i><b class="knob"></b>
      </div>
    </div>
  </div>
</template>

<script setup>
const SIDES = [{ id: 'vl', name: 'HERO' }, { id: 'vr', name: 'VILLAIN' }]
</script>

<style scoped>
#app,
#net,
#pad,
#pad2 { font: 600 15px system-ui, sans-serif; color: #eef2e4; }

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

button,
#nb :deep(button),
.mv :deep(button) {
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  touch-action: none;
}
button:focus-visible { outline: 3px solid #c6e41b; outline-offset: 2px; }

#go { position: absolute; inset: 0; width: 100%; background: #101408; font-size: 22px; line-height: 1.3; }

/* Buttons under the game */
#bar { display: flex; gap: 8px; height: 44px; }
#bar button { width: 44px; height: 44px; padding: 11px; border-radius: 10px; background: #28301a; }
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
#bar #two,
#bar #onl { width: auto; padding: 0 14px; font-size: 13px; letter-spacing: .03em; }
.vs #bar #two,
.easy #bar #ez { background: #c6e41b; color: #111; }
#who { display: none; align-self: center; font-size: 13px; line-height: 1.55; white-space: nowrap; }
.vs:not(.pads) #who { display: block; }
#psb,
#ez,
.onl #two,
.fight:not(.onl) #onl,
.fight #two { display: none; }
.onl #bar #onl { background: #b3202a; }
.pads.fight #psb,
.pads.fight #ez { display: block; }

/* Online play: which side you are, and the room code dialog */
#note { display: none; max-width: 600px; padding: 0 14px; font-size: 14px; line-height: 1.4; text-align: center; }
.onl #note { display: block; }
.pads.onl.fight #note { display: none; }
.cg:not(.pads) #note { max-width: none; }
#swap { height: 32px; margin: 0 0 0 10px; padding: 0 14px; border-radius: 10px; background: #28301a; font-size: 13px; }
.pads #swap { height: 40px; margin: 6px 8px 0; }
.fight #swap { display: none; }

#net {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(8, 10, 4, .82);
}
#net[hidden] { display: none; }
.card {
  width: min(360px, 100%);
  max-height: 100%;
  overflow: auto;
  padding: 20px;
  border: 1px solid #43512a;
  border-radius: 16px;
  background: #1d2413;
  text-align: center;
}
#nt { margin: 0 0 8px; color: inherit; font-size: 20px; font-weight: 700; }
#np1 { margin: 0 0 14px; color: #c3cbb0; font-weight: 500; line-height: 1.45; }
#ncode {
  margin: 0 0 14px;
  color: #c6e41b;
  font: 800 44px/1.1 ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: .12em;
  -webkit-user-select: text;
  user-select: text;
}
#ncode:empty { display: none; }
#nin {
  display: block;
  width: 100%;
  height: 58px;
  margin: 0 0 12px;
  border: 2px solid #43512a;
  border-radius: 12px;
  background: #101408;
  color: #eef2e4;
  font: 800 30px ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: .15em;
  text-align: center;
  text-transform: uppercase;
  -webkit-user-select: text;
  user-select: text;
  touch-action: auto;
}
#nin[hidden] { display: none; }
#nin:focus { outline: 3px solid #c6e41b; }
#nb { display: grid; gap: 8px; }
#nb :deep(button) { height: 50px; border-radius: 12px; background: #28301a; }
#nb :deep(button.go) { background: #c6e41b; color: #111; }

/* Touch controls */
#pad,
#pad2,
.pads.fight.vs #pad { display: none; }
.pads.fight:not(.vs) #pad,
.pads.fight.vs #pad2 { display: block; }

.stick {
  position: relative;
  width: 132px;
  height: 132px;
  border: 2px solid #43512a;
  border-radius: 50%;
  background: #1d2413;
  touch-action: none;
}
#stick { position: absolute; left: 14px; bottom: 16px; }
.stick i { position: absolute; transform: translate(-50%, -50%); color: #8b9a68; font: 700 18px/1 system-ui, sans-serif; }
.stick i.on { color: #c6e41b; }
.stick i:nth-child(1) { left: 12%; top: 50%; }
.stick i:nth-child(2) { left: 88%; top: 50%; }
.stick i:nth-child(3) { left: 50%; top: 12%; }
.stick i:nth-child(4) { left: 50%; top: 88%; }
.knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 52px;
  height: 52px;
  margin: -26px;
  border-radius: 50%;
  background: #6d8038;
  pointer-events: none;
}

#hit { position: absolute; right: 14px; bottom: 20px; display: flex; gap: 10px; align-items: flex-end; }
#hit button { width: 72px; height: 72px; border-radius: 50%; background: #b3202a; font-size: 14px; letter-spacing: .03em; }
#hit button:last-child { margin-bottom: 34px; background: #2c5fb3; }
#hit button.on,
.vhit button.on { background: #c6e41b; color: #111; }

/* Special moves: the game adds these buttons. Without .easy they are a list of combinations to enter. */
.mv { display: grid; gap: 5px; grid-template-columns: 1fr 1fr; }
.mv :deep(button) {
  height: 34px;
  padding: 0 4px;
  border: 1px solid #43512a;
  border-radius: 9px;
  background: #28301a;
  font-size: 13px;
  line-height: 1.1;
}
.mv :deep(button.on) { background: #c6e41b; color: #111; }
.mv :deep(button:disabled) { opacity: .35; }
.mv :deep(span) { display: block; }
.mv :deep(b) { margin: 0 1.5px; color: #7f8d5d; font: 700 12px/1.1 system-ui, sans-serif; }
.mv :deep(b.on) { color: #d6f52a; }
.cg:not(.easy) .mv :deep(button) { border-color: #28301a; background: #161b0d; font-size: 12px; pointer-events: none; }
.easy .mv :deep(.cb) { display: none; }
#sp,
#cl { position: absolute; left: 14px; right: 14px; }
#cl { bottom: 158px; }
#sp { bottom: 236px; }

/* Two players on one device: a half of the box each */
.vp {
  position: absolute;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: calc(50% - 16px);
}
#vl { left: 8px; }
#vr { right: 8px; }
.tag { color: #c6e41b; font-size: 12px; letter-spacing: .08em; }
#vr .tag { color: #ff7d7d; }
.vp .mv { width: 100%; }
.vp .mv :deep(button),
.cg:not(.easy) .vp .mv :deep(button) { height: 29px; padding: 0 1px; font-size: 10px; }
.vp .mv :deep(b) { margin: 0 .5px; font-size: 10px; }
.vp .stick { width: 112px; height: 112px; }
.vhit { display: flex; gap: 8px; width: 100%; }
.vhit button { flex: 1; height: 46px; padding: 0; border-radius: 16px; background: #b3202a; font-size: 13px; }
.vhit button:last-child { background: #2c5fb3; }

@container (orientation: portrait) {
  .pads #app { justify-content: flex-start; padding-top: 12px; }
}

/* On its side, the game keeps 140px free down each edge for the controls. */
@container (orientation: landscape) {
  .pads #bar { position: absolute; left: 8px; top: 7px; gap: 3px; }
  .pads #bar button { width: 30px; height: 42px; padding: 12px 6px; }
  .pads #bar svg { width: 18px; height: 18px; }
  .pads #bar #two,
  .pads #bar #onl { width: 48px; padding: 0 2px; font-size: 10px; line-height: 1.15; letter-spacing: 0; }
  .pads:not(.fight) #fs,
  .pads.onl.fight #fs { display: none; }
  .pads.onl.fight #bar button:not(#onl) { width: 25px; }
  .pads #note { position: absolute; right: 7px; top: 12px; width: 126px; padding: 0; font-size: 12px; }
  .pads #swap { width: 100%; margin: 8px 0 0; padding: 0; }

  #stick { left: 8px; bottom: 10px; width: 124px; height: 124px; }
  #hit { right: 6px; bottom: 14px; gap: 6px; }
  #hit button { width: 61px; height: 70px; border-radius: 20px; font-size: 13px; }
  #hit button:last-child { margin-bottom: 0; }
  #sp,
  #cl { top: 54px; bottom: auto; width: 126px; grid-template-columns: 1fr; }
  #sp { left: 7px; right: auto; }
  #cl { left: auto; right: 7px; }
  .mv :deep(button),
  .cg:not(.easy) .mv :deep(button) { height: 36px; font-size: 11px; }

  .vp { bottom: 8px; width: 126px; }
  .tag { display: none; }
  .vp .stick { width: 108px; height: 108px; }
  .vhit { gap: 5px; }
  .vhit button { height: 50px; font-size: 12px; }
  .vp .mv { gap: 4px; }
  .vp .mv :deep(button),
  .cg:not(.easy) .vp .mv :deep(button) { height: 32px; font-size: 9.5px; letter-spacing: -.01em; }
}

@container (orientation: landscape) and (max-height: 370px) {
  #sp,
  #cl { grid-template-columns: 1fr 1fr; gap: 4px; }
  #sp :deep(button),
  #cl :deep(button),
  .cg:not(.easy) #sp :deep(button) { height: 32px; padding: 0 1px; font-size: 9.5px; letter-spacing: -.01em; }
  #stick { width: 100px; height: 100px; }
  .vp { gap: 4px; bottom: 5px; }
  .vp .stick { width: 86px; height: 86px; }
  .vp .mv { gap: 3px; }
  .vp .mv :deep(button),
  .cg:not(.easy) .vp .mv :deep(button) { height: 27px; }
  .vhit button { height: 38px; }
  .pads.fight.vs #bar { top: 3px; }
  .pads.fight.vs #bar button { height: 28px; padding: 5px 6px; }
}
@container (orientation: landscape) and (max-height: 300px) {
  .vp .stick { width: 72px; height: 72px; }
}
</style>
