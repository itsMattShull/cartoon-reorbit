<template>
  <div class="gameshome-wrap">
    <div class="gh-nav">
      <GreenButton :active="true">Games Home</GreenButton>
      <NuxtLink to="/leaderboards" class="gh-nav-link">
        <GreenButton>Leaderboards</GreenButton>
      </NuxtLink>
    </div>
    <div class="gameshome" :style="gridStyle">
      <NuxtLink v-if="!isHidden('gtoonsclassic')" to="/gtoons-classic" class="quadrant quadrant--gtoonsclassic">
        <img v-if="tiles.gtoonsclassic" :src="tiles.gtoonsclassic" alt="gToons" class="tile-img" />
        <span v-else>gToons</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('winball')" to="/newwinball" class="quadrant quadrant--shop">
        <img v-if="tiles.winball" :src="tiles.winball" alt="Winball" class="tile-img" />
        <span v-else>Winball</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('lotto')" to="/lottery" class="quadrant quadrant--collection">
        <img v-if="tiles.lotto" :src="tiles.lotto" alt="Lotto" class="tile-img" />
        <span v-else>Lotto</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('winwheel')" to="/winwheel" class="quadrant quadrant--games">
        <img v-if="tiles.winwheel" :src="tiles.winwheel" alt="Win Wheel" class="tile-img" />
        <span v-else>Win Wheel</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('clash')" to="/gtoons" class="quadrant quadrant--profile">
        <img v-if="tiles.clash" :src="tiles.clash" alt="gToons Clash" class="tile-img" />
        <span v-else>gToons Clash</span>
      </NuxtLink>
      <a
        v-if="!isHidden('tko')"
        href="https://playtko.win"
        target="_blank"
        rel="noopener noreferrer"
        class="quadrant quadrant--tko"
      >
        <img v-if="tiles.tko" :src="tiles.tko" alt="TKO" class="tile-img" />
        <span v-else>TKO</span>
      </a>
      <NuxtLink v-if="!isHidden('reorbitmatch')" to="/reorbitmatch" class="quadrant quadrant--reorbit">
        <img v-if="tiles.reorbitmatch" :src="tiles.reorbitmatch" alt="ReOrbit Match" class="tile-img" />
        <span v-else>ReOrbit Match</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('tower')" to="/tower" class="quadrant quadrant--tower">
        <img v-if="tiles.tower" :src="tiles.tower" alt="Tower Stack" class="tile-img" />
        <span v-else>Tower Stack</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('reorbitmemory')" to="/reorbitmemory" class="quadrant quadrant--reorbitmemory">
        <img v-if="tiles.reorbitmemory" :src="tiles.reorbitmemory" alt="ReOrbit Memory" class="tile-img" />
        <span v-else>ReOrbit Memory</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('guessctoon')" to="/guessctoon" class="quadrant quadrant--guessctoon">
        <img v-if="tiles.guessctoon" :src="tiles.guessctoon" alt="Guess that cToon!" class="tile-img" />
        <span v-else>Guess that cToon!</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('asteroid')" to="/asteroid" class="quadrant quadrant--asteroid">
        <img v-if="tiles.asteroid" :src="tiles.asteroid" alt="Operation A.S.T.E.R.O.I.D." class="tile-img" />
        <span v-else>Operation A.S.T.E.R.O.I.D.</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('flappy')" to="/flappypowerpuff" class="quadrant quadrant--flappy">
        <img v-if="tiles.flappy" :src="tiles.flappy" alt="Flappy Powerpuff!" class="tile-img" />
        <span v-else>Flappy Powerpuff!</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('blackjack')" to="/blackjack" class="quadrant quadrant--blackjack">
        <img v-if="tiles.blackjack" :src="tiles.blackjack" alt="ReOrbit Blackjack" class="tile-img" />
        <span v-else>ReOrbit Blackjack</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('edrps')" to="/edrps" class="quadrant quadrant--edrps">
        <img v-if="tiles.edrps" :src="tiles.edrps" alt="Ed, Edd n Eddy RPS" class="tile-img" />
        <span v-else>Ed, Edd n Eddy RPS</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('fruitsamurai')" to="/fruitsamurai" class="quadrant quadrant--fruitsamurai">
        <img v-if="tiles.fruitsamurai" :src="tiles.fruitsamurai" alt="Fruit Samurai" class="tile-img" />
        <span v-else>Fruit Samurai</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('pokemonbattle')" to="/pokemonbattle" class="quadrant quadrant--pokemonbattle">
        <img v-if="tiles.pokemonbattle" :src="tiles.pokemonbattle" alt="Pokemon: Fire, Water, Grass!" class="tile-img" />
        <span v-else>Pokemon: Fire, Water, Grass!</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('foodbash')" to="/classic/food-bash" class="quadrant quadrant--foodbash">
        <img v-if="tiles.foodbash" :src="tiles.foodbash" alt="Food Bash" class="tile-img" />
        <span v-else>Food Bash</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('operationstartup')" to="/classic/operation-startup" class="quadrant quadrant--operationstartup">
        <img v-if="tiles.operationstartup" :src="tiles.operationstartup" alt="Operation S.T.A.R.T.U.P." class="tile-img" />
        <span v-else>Operation S.T.A.R.T.U.P.</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('cloneadoodledoo')" to="/classic/clone-a-doodle-doo" class="quadrant quadrant--cloneadoodledoo">
        <img v-if="tiles.cloneadoodledoo" :src="tiles.cloneadoodledoo" alt="Clone-A-Doodle-Doo" class="tile-img" />
        <span v-else>Clone-A-Doodle-Doo</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('ghostchaser')" to="/classic/ghost-chaser" class="quadrant quadrant--ghostchaser">
        <img v-if="tiles.ghostchaser" :src="tiles.ghostchaser" alt="Ghost Chaser" class="tile-img" />
        <span v-else>Ghost Chaser</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('minigolf')" to="/classic/mini-golf" class="quadrant quadrant--minigolf">
        <img v-if="tiles.minigolf" :src="tiles.minigolf" alt="Cartoon Cove Mini Golf" class="tile-img" />
        <span v-else>Cartoon Cove Mini Golf</span>
      </NuxtLink>
      <NuxtLink v-if="!isHidden('battleblitz')" to="/classic/teen-titans-battle-blitz" class="quadrant quadrant--battleblitz">
        <img v-if="tiles.battleblitz" :src="tiles.battleblitz" alt="Teen Titans Battle Blitz" class="tile-img" />
        <span v-else>Teen Titans Battle Blitz</span>
      </NuxtLink>
    </div>
  </div>
</template>

<script setup>
const { data: tileData } = useFetch('/api/game-tile-images', { default: () => ({}) })
const tiles = computed(() => tileData.value ?? {})

// Games an admin has switched off. Distinct from "no tile image uploaded", which still renders
// a text tile.
const hidden = computed(() => new Set(tileData.value?.hidden ?? []))
const isHidden = (slot) => hidden.value.has(slot)

// Rows are derived from the tiles that actually render, not hard-coded.
//
// The count was a literal that a comment asked people to remember to bump, and the row track is
// load-bearing: .tile-img is absolutely positioned, so a tile that lands in an implicit row
// collapses to nothing and is present but invisible. Now that a tile can be hidden at runtime
// the literal cannot be right in both states anyway -- too few rows hides a real tile, too many
// leaves a 1fr gap at the bottom of the grid.
//
// Exposed as a custom property, not a `grid-template-rows` value on the element itself: an
// inline style always outranks a stylesheet rule, media query or not, so a direct binding here
// would have permanently pinned the desktop 2-column row count and defeated the mobile
// breakpoint's own `grid-template-rows: none`. On mobile the container's height is `auto`, so
// those pinned `1fr` rows had no space to divide and collapsed toward 0px -- tiles were still in
// the DOM, just rendered at ~0 height, which looked identical to a game "not showing up". Reading
// the var back inside the stylesheet keeps the cascade -- and the mobile override -- intact.
const TOTAL_TILES = 22
const gridStyle = computed(() => ({
  '--total-rows': Math.ceil((TOTAL_TILES - hidden.value.size) / 2)
}))
</script>

<style scoped>
.gameshome-wrap {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
}

.gh-nav {
  display: flex;
  flex-direction: row;
  gap: 6px;
  padding: 6px 6px 0;
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
}
.gh-nav::-webkit-scrollbar { display: none; }

.gh-nav-link {
  text-decoration: none;
}

/* 3x3 rather than 2 columns: there are 9 tiles, and 9 in a 2-column grid leaves an orphan in
   an implicit auto-height row. Because .tile-img is absolutely positioned it has no intrinsic
   height, so that row would collapse to nothing whenever the tile has an image configured.
   3x3 also fits the 800x669 desktop main-content box far better than 2x5 would. */
.gameshome {
  display: grid;
  grid-template-columns: 1fr 1fr;
  /* Row count comes from the script via --total-rows (see gridStyle above), not a literal here. */
  grid-template-rows: repeat(var(--total-rows, 8), 1fr);
  /* Belt and braces: a 15th tile would otherwise land in an implicit auto-height row and
     collapse to nothing, because .tile-img is absolutely positioned and has no intrinsic
     height. */
  grid-auto-rows: 1fr;
  width: 100%;
  flex: 1;
  /* With many games switched on the rows stop shrinking (see .quadrant's min-height) and the
     grid scrolls instead. */
  min-height: 0;
  overflow-y: auto;
  gap: 6px;
  padding: 6px;
  box-sizing: border-box;
}

.quadrant {
  position: relative;
  min-height: 64px;
  overflow: hidden;
  border: none;
  border-radius: 10px;
  font-size: 1rem;
  font-weight: bold;
  color: #fff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
  cursor: pointer;
  transition: filter 0.15s ease, transform 0.1s ease;
  user-select: none;
  display: flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
}

.tile-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.quadrant:hover {
  filter: brightness(1.15);
  transform: scale(1.02);
}

.quadrant:active {
  filter: brightness(0.9);
  transform: scale(0.98);
}

.quadrant--shop       { background: #1a6e3c; }
.quadrant--collection { background: #1a3e8a; }
.quadrant--games      { background: #7c2d8a; }
.quadrant--profile    { background: #8a4a1a; }
.quadrant--tko        { background: #8a1a32; }
.quadrant--reorbit    { background: #1a6a8a; }
.quadrant--tower      { background: #5a2a8a; }
.quadrant--reorbitmemory { background: #2a7a5a; }
.quadrant--guessctoon    { background: #8a2a5a; }
.quadrant--asteroid      { background: #2b2062; }
.quadrant--flappy        { background: #2f6f9e; }
.quadrant--blackjack     { background: #17171a; }
.quadrant--edrps         { background: #b8321f; }
.quadrant--pokemonbattle { background: #2a75bb; }
.quadrant--fruitsamurai  { background: #6d1f4a; }
.quadrant--gtoonsclassic { background: #3a7d44; }
.quadrant--foodbash         { background: #b06a00; }
.quadrant--operationstartup { background: #7a1f1f; }
.quadrant--cloneadoodledoo  { background: #4a6b12; }
.quadrant--ghostchaser      { background: #3b2a6b; }
.quadrant--minigolf         { background: #0f6b5c; }
.quadrant--battleblitz      { background: #44531a; }

/* Hover is emulated on touch devices and sticks after a tap, leaving a tile permanently
   scaled and brightened. */
@media (hover: none) {
  .quadrant:hover { filter: none; transform: none; }
}

@media (max-width: 768px) {
  /* Two columns and auto rows rather than one column at a fixed height: 9 single-column rows
     need ~690px of minimum content inside a box capped near 576px on a modern phone, which
     overflows into a nested scroller inside an already-scrolling page. The tiles are images,
     so 2-up at ~190px is still a comfortable tap target. */
  .gameshome {
    grid-template-columns: 1fr;
    /* Eleven 70px-minimum rows can't fit in a fixed 100dvh-based height, so the grid used to
       overflow into a nested scroller inside the page's own scroller — on iOS the outer
       page then refuses to scroll until the inner one bottoms out. Let the page scroll
       instead. svh, not dvh, so the URL bar collapsing doesn't resize the tiles. */
    grid-template-rows: none;
    grid-auto-rows: minmax(84px, auto);
    height: auto;
    min-height: calc(100svh - 276px);
  }
}
</style>
