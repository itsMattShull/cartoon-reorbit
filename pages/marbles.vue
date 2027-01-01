<template>
  <NuxtLayout name="newsite-template">
    <div class="marbles-root">

      <!-- ── Admin controls (top-left) ── -->
      <div v-if="isAdmin" class="admin-controls">
        <button
          class="mbl-btn allow-btn"
          :disabled="raceState.isOpen || raceState.phase !== 'waiting'"
          @click="doAllow"
        >Allow</button>
        <button
          class="mbl-btn clear-btn"
          :disabled="raceState.phase === 'waiting' && !raceState.isOpen && raceState.marbles.length === 0"
          @click="doClear"
        >Clear</button>
        <button
          class="mbl-btn start-btn"
          :disabled="raceState.phase !== 'waiting' || raceState.marbles.length === 0"
          @click="doStart"
        >Start</button>
        <button
          class="mbl-btn focus-btn"
          :disabled="raceState.phase !== 'racing'"
          @click="focusLeader"
        >1st</button>
      </div>

      <div class="right-panel">
        <!-- ── Non-admin Join button (top-right) ── -->
        <div v-if="!isAdmin" class="player-controls">
          <button
            class="mbl-btn join-btn"
            :disabled="!raceState.isOpen || raceState.phase !== 'waiting' || hasJoined"
            @click="doJoin"
          >{{ hasJoined ? 'Joined!' : 'Join' }}</button>
          <span class="status-text">
            <template v-if="raceState.phase === 'racing'">Race in progress!</template>
            <template v-else-if="raceState.phase === 'finished'">Race finished!</template>
            <template v-else-if="hasJoined">You're on the starting line!</template>
            <template v-else-if="!raceState.isOpen">Waiting for host to open joining…</template>
            <template v-else>Click Join to enter the race!</template>
          </span>
        </div>

        <!-- ── Top 10 ── -->
        <div v-if="standings.length" class="top-ten">
          <div class="top-ten-title">Top 10</div>
          <!-- Every racer has a row, in a fixed order, and only its offset changes. Reordering the
               elements themselves would cut the slide animation short. -->
          <ol class="top-ten-rows" :style="{ '--rows': Math.min(TOP_COUNT, standings.length) }">
            <li
              v-for="row in standings"
              :key="row.id"
              class="top-ten-row"
              :class="{ out: row.place >= TOP_COUNT, mine: row.username === user?.username }"
              :aria-hidden="row.place >= TOP_COUNT"
              :style="{ '--place': Math.min(row.place, TOP_COUNT) }"
            >
              <span class="top-ten-place">{{ Math.min(row.place, TOP_COUNT) + 1 }}</span>
              <span class="top-ten-dot" :style="{ background: row.color }" />
              <span class="top-ten-name">{{ row.username }}</span>
            </li>
          </ol>
        </div>
      </div>

      <!-- ── Marble count ── -->
      <div class="marble-count">
        {{ raceState.marbles.length }} marble{{ raceState.marbles.length !== 1 ? 's' : '' }}
      </div>

      <!-- ── Three.js canvas ── -->
      <canvas ref="threeCanvas" class="race-canvas" />

      <!-- ── Camera hint ── -->
      <div v-if="raceState.phase === 'racing'" class="cam-hint">
        <template v-if="isAdmin">Drag to look &nbsp;·&nbsp; "1st" focuses leader</template>
        <template v-else-if="hasJoined">Following your marble…</template>
        <template v-else>Following the leader…</template>
      </div>

      <!-- ── Winner modal ── -->
      <Teleport to="body">
        <div v-if="winnerModal" class="mbl-modal-backdrop" @click.self="winnerModal = null">
          <div class="mbl-modal">
            <div class="mbl-trophy">🏆</div>
            <div class="mbl-modal-title">Winner!</div>
            <div class="mbl-modal-name">{{ winnerModal }}</div>
            <button class="mbl-btn dismiss-btn" @click="winnerModal = null">Dismiss</button>
          </div>
        </div>
      </Teleport>
    </div>
  </NuxtLayout>
</template>

<script setup>
import { ref, shallowRef, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { io as ioClient } from 'socket.io-client'
import * as THREE from 'three'
import { useRuntimeConfig } from '#imports'
import {
  TRACK, MARBLE_RADIUS, PEG_RADIUS,
  FrameBuffer, buildPegs, createFrameLimiter, decodeFrame, hashSeed, locate, rankMarbles, startSlot, trackPoint
} from '~/lib/marbleRaceSim.js'

// fitHeight keeps the whole board on screen; see the flag's note in the layout.
definePageMeta({ layout: false, middleware: 'newsite', showAdbar: true, showNav: true, fitHeight: true })

// This page opts out of the newsite layout, so it sets its own SEO tags.
useSeoMeta({
  title: 'Marble Race | Cartoon ReOrbit',
  description: 'Join the live multiplayer marble race on Cartoon ReOrbit and cheer your marble to the finish line.',
  ogTitle: 'Marble Race | Cartoon ReOrbit',
  ogDescription: 'Join the live multiplayer marble race on Cartoon ReOrbit and cheer your marble to the finish line.',
  ogSiteName: 'Cartoon ReOrbit',
  ogType: 'website',
  twitterCard: 'summary'
})

// Admin controls here are full-admin only (the socket handlers refuse sub-admins)
const { user, fetchSelf, isFullAdmin: isAdmin } = useAuth()
const runtime = useRuntimeConfig()

// ─── Socket state ──────────────────────────────────────────────────────────
const raceState = shallowRef({
  marbles: [], isOpen: false, phase: 'waiting', sessionId: '', winner: null,
})
const winnerModal = ref(null)

const hasJoined = computed(() =>
  !!user.value?.username && raceState.value.marbles.some(m => m.username === user.value.username)
)

// ─── Top 10 ────────────────────────────────────────────────────────────────
const TOP_COUNT = 10
const STANDINGS_EVERY_MS = 300 // slow enough that two marbles side by side do not flicker
const standings = shallowRef([]) // every racer in race order: { id, username, color, place }
let finishOrder = []
let lastStandings = 0

function updateStandings(now) {
  if (now - lastStandings < STANDINGS_EVERY_MS) return
  lastStandings = now
  const places = []
  rankMarbles(marbles.map(m => m.s), finishOrder).forEach((index, place) => { places[index] = place })
  const shownPlace = (place) => Math.min(place, TOP_COUNT)
  const old = standings.value
  if (old.length === marbles.length && old.every((row, i) => shownPlace(row.place) === shownPlace(places[i]))) return
  standings.value = raceState.value.marbles.map((m, i) => ({
    id: m.id, username: m.username, color: m.color, place: places[i]
  }))
}

const threeCanvas = ref(null)

// The server runs the physics and sends ~30 snapshots a second. Everything below is display:
// it plays those snapshots back smoothly and never decides where a marble goes.
const MAX_FPS = 60
const WALL_HEIGHT = 2.4
const WALL_THICKNESS = 0.6

// ─── Three.js internals (kept out of Vue's reactivity on purpose) ──────────
let renderer, scene, camera, sun, animId, resizeObserver
let marbleMesh = null           // one InstancedMesh for every marble
let pegMesh = null
let marbleGeo, marbleMat
let marbles = []                // display state, in race order
let labelContainer = null
let viewW = 1, viewH = 1
let needsRender = true
let unmounted = false

const buffer = new FrameBuffer()
let shownClock = null           // race time drawn last frame
let glideIntoRace = false

// Camera control state
let isDragging = false, lastMouseX = 0, lastMouseY = 0
let camTheta = Math.PI, camPhi = Math.PI / 4
let camDist = 60
const camTarget = new THREE.Vector3(0, 0, 75)
let userOverride = false, userOverrideTimer = null
let cameraMode = 'static'  // 'static' | 'follow'

let socket = null

// ─── Socket setup ──────────────────────────────────────────────────────────
function connectSocket() {
  const url = runtime.public.socketUrl || window.location.origin.replace(/:\d+$/, ':3001')
  socket = ioClient(url, { withCredentials: true })

  socket.on('connect', () => {
    socket.emit('marbles:subscribe')
  })

  socket.on('marbles:state', (state) => {
    const prev = raceState.value
    raceState.value = state

    if (state.sessionId !== prev.sessionId) {
      clearMarbles()
      buildPegMesh(hashSeed(state.sessionId))
      cameraMode = 'static'
      userOverride = false
      snapCameraToStart()
    }
    syncMarbles(state.marbles)
    if (state.phase !== 'waiting') {
      // Covers both the start of a race and people arriving while one is under way.
      if (cameraMode !== 'follow') {
        glideIntoRace = prev.phase === 'waiting' && prev.sessionId === state.sessionId
      }
      cameraMode = 'follow'
    }
  })

  socket.on('marbles:frame', (data) => {
    const frame = decodeFrame(data)
    if (frame.count === marbles.length) buffer.push(frame)
  })

  socket.on('marbles:finishers', (order) => { finishOrder = order })

  socket.on('marbles:winner', ({ username }) => {
    // Shown when the marble is seen to cross the line, which is slightly after it happened.
    setTimeout(() => { if (!unmounted) winnerModal.value = username }, buffer.delaySec * 1000)
  })

  socket.on('marbles:error', ({ message }) => {
    console.warn('[marbles]', message)
  })
}

// ─── Admin / player actions ────────────────────────────────────────────────
function doAllow() { socket?.emit('marbles:allow') }
function doClear()  { socket?.emit('marbles:clear') }
function doStart()  { socket?.emit('marbles:start') }
function doJoin()   { socket?.emit('marbles:join') }

// ─── Three.js setup ────────────────────────────────────────────────────────
function initThree() {
  const canvas = threeCanvas.value

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x1a1a2e)
  scene.fog = new THREE.Fog(0x1a1a2e, 80, 280)

  camera = new THREE.PerspectiveCamera(55, 1, 0.5, 400)
  snapCameraToStart()

  scene.add(new THREE.AmbientLight(0xffffff, 0.9))

  // The shadow area travels with the camera (see aimSun), so a small map stays sharp.
  sun = new THREE.DirectionalLight(0xffffff, 2)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = sun.shadow.camera.bottom = -SHADOW_HALF
  sun.shadow.camera.right = sun.shadow.camera.top = SHADOW_HALF
  sun.shadow.camera.near = 10
  sun.shadow.camera.far = 160
  sun.shadow.normalBias = 0.05
  scene.add(sun, sun.target)

  const fill = new THREE.DirectionalLight(0x6699ff, 0.6)
  fill.position.set(-20, 30, -60)
  scene.add(fill)

  buildTrackMeshes()
  buildFinishLine()
  marbleGeo = new THREE.SphereGeometry(MARBLE_RADIUS, 24, 16)
  marbleMat = new THREE.MeshStandardMaterial({ map: makeMarbleTexture(), roughness: 0.18, metalness: 0.1 })
  buildLabelContainer()

  // Camera controls – admin only
  if (isAdmin.value) {
    canvas.addEventListener('mousedown',  onMouseDown)
    canvas.addEventListener('mousemove',  onMouseMove)
    canvas.addEventListener('mouseup',    onMouseUp)
    canvas.addEventListener('mouseleave', onMouseUp)
    canvas.addEventListener('wheel',      onWheel, { passive: true })
    canvas.addEventListener('touchstart', onTouchStart, { passive: true })
    canvas.addEventListener('touchmove',  onTouchMove,  { passive: false })
    canvas.addEventListener('touchend',   onMouseUp)
  }

  onResize()
  resizeObserver = new ResizeObserver(onResize)
  resizeObserver.observe(canvas)
  animId = requestAnimationFrame(animate)
}

/**
 * Sweeps a cross-section along the track into a single mesh. `profile(s)` returns the points of
 * the cross-section; each pair of neighbours becomes one strip.
 */
function sweep(from, to, profile, material) {
  const steps = Math.ceil(to - from) // about one unit per step
  const rows = Array.from({ length: steps + 1 }, (_, i) => profile(from + (to - from) * i / steps))
  const strips = rows[0].length - 1
  const position = [], index = []
  for (let k = 0; k < strips; k++) {
    for (let i = 0; i <= steps; i++) {
      const a = rows[i][k], b = rows[i][k + 1]
      const v = position.length / 3
      position.push(a.x, a.y, a.z, b.x, b.y, b.z)
      if (i < steps) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, material)
  mesh.receiveShadow = true
  scene.add(mesh)
  return mesh
}

const halfWidthAt = (s) => TRACK.halfW[Math.min(TRACK.count - 1, Math.round(s / TRACK.ds))]
const raised = (p, dy) => ({ x: p.x, y: p.y + dy, z: p.z })

function buildTrackMeshes() {
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.8, metalness: 0.1, side: THREE.DoubleSide })
  const wallMat  = new THREE.MeshStandardMaterial({ color: 0x3a86ff, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })

  sweep(0, TRACK.length, (s) => {
    const w = halfWidthAt(s)
    return [trackPoint(s, w), trackPoint(s, -w)]
  }, floorMat)

  for (const side of [1, -1]) {
    sweep(0, TRACK.length, (s) => {
      const w = halfWidthAt(s)
      const inner = trackPoint(s, side * w)
      const outer = { ...trackPoint(s, side * (w + WALL_THICKNESS)), y: inner.y }
      const pts = [raised(inner, -1), raised(inner, WALL_HEIGHT), raised(outer, WALL_HEIGHT), raised(outer, -1)]
      return side > 0 ? pts : pts.reverse()
    }, wallMat)
  }

  // Walls across both ends
  for (const s of [0, TRACK.length]) {
    const p = trackPoint(s, 0)
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry((halfWidthAt(s) + WALL_THICKNESS) * 2, WALL_HEIGHT + 1, WALL_THICKNESS), wallMat
    )
    const i = s === 0 ? 0 : TRACK.count - 1
    const out = (s === 0 ? -1 : 1) * WALL_THICKNESS / 2
    cap.position.set(p.x + TRACK.tx[i] * out, p.y + (WALL_HEIGHT - 1) / 2, p.z + TRACK.tz[i] * out)
    cap.rotation.y = Math.atan2(TRACK.tx[i], TRACK.tz[i])
    cap.receiveShadow = true
    scene.add(cap)
  }
}

function buildFinishLine() {
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x888888, roughness: 0.4, side: THREE.DoubleSide })
  sweep(TRACK.finishS, TRACK.finishS + 1.5, (s) => {
    const w = halfWidthAt(s)
    return [raised(trackPoint(s, w), 0.04), raised(trackPoint(s, -w), 0.04)]
  }, stripeMat)

  const i = Math.round(TRACK.finishS / TRACK.ds)
  const at = trackPoint(TRACK.finishS, 0)
  const group = new THREE.Group()
  group.position.set(at.x, at.y, at.z)
  group.rotation.y = Math.atan2(TRACK.tx[i], TRACK.tz[i])
  scene.add(group)

  const halfW = halfWidthAt(TRACK.finishS) + WALL_THICKNESS / 2
  const postGeo = new THREE.CylinderGeometry(0.3, 0.3, 7, 8)
  const postMat = new THREE.MeshStandardMaterial({ color: 0xff0044, emissive: 0x880022, roughness: 0.3 })
  for (const x of [-halfW, halfW]) {
    const post = new THREE.Mesh(postGeo, postMat)
    post.position.set(x, 3, 0)
    group.add(post)
  }
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(halfW * 2, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xff0044, emissive: 0x550011, side: THREE.DoubleSide })
  )
  banner.position.set(0, 6.4, 0)
  group.add(banner)
}

function buildPegMesh(seed) {
  const pegs = buildPegs(seed)
  if (!pegMesh) {
    const height = 3.5
    const geo = new THREE.CylinderGeometry(PEG_RADIUS, PEG_RADIUS, height, 16)
    geo.translate(0, height / 2 - 0.5, 0) // foot sunk below the floor, for banked sections
    const mat = new THREE.MeshStandardMaterial({ color: 0xffd60a, roughness: 0.3, metalness: 0.3, emissive: 0x554400 })
    pegMesh = new THREE.InstancedMesh(geo, mat, pegs.length)
    pegMesh.castShadow = true
    pegMesh.frustumCulled = false
    scene.add(pegMesh)
  }
  pegs.forEach((p, i) => pegMesh.setMatrixAt(i, _matrix.makeTranslation(p.x, p.y, p.z)))
  pegMesh.instanceMatrix.needsUpdate = true
  needsRender = true
}

/** Pale swirls, tinted by each marble's colour. Without a pattern you cannot see a marble roll. */
function makeMarbleTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  for (const [color, offset, width] of [['#6d6d78', 0, 20], ['#a9a9b4', 90, 12], ['#6d6d78', 160, 9]]) {
    g.strokeStyle = color
    g.lineWidth = width
    for (const wrap of [-256, 0, 256]) {
      g.beginPath()
      for (let y = -8; y <= 136; y += 8) g.lineTo(wrap + offset + 30 * Math.sin(y / 20) + y * 0.5, y)
      g.stroke()
    }
  }
  const texture = new THREE.CanvasTexture(c)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function buildLabelContainer() {
  labelContainer = document.createElement('div')
  labelContainer.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;overflow:hidden;contain:strict;'
  threeCanvas.value.parentElement.appendChild(labelContainer)
}

// ─── Marbles ───────────────────────────────────────────────────────────────
function syncMarbles(list) {
  if (list.length === marbles.length && list.every((m, i) => m.id === marbles[i].id)) return

  const existing = new Map(marbles.map(m => [m.id, m]))
  marbles = list.map((m, i) => {
    const kept = existing.get(m.id)
    existing.delete(m.id)
    return kept || createMarble(m, i)
  })
  for (const gone of existing.values()) gone.label.remove()

  if (!marbleMesh || marbleMesh.instanceMatrix.count < marbles.length) {
    if (marbleMesh) { scene.remove(marbleMesh); marbleMesh.dispose() }
    marbleMesh = new THREE.InstancedMesh(marbleGeo, marbleMat, Math.max(32, marbles.length * 2))
    marbleMesh.castShadow = true
    marbleMesh.receiveShadow = true
    marbleMesh.frustumCulled = false
    marbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    scene.add(marbleMesh)
  }
  marbleMesh.count = marbles.length
  marbles.forEach((m, i) => marbleMesh.setColorAt(i, m.color))
  if (marbleMesh.instanceColor) marbleMesh.instanceColor.needsUpdate = true
  needsRender = true
}

function createMarble({ id, username, color }, index) {
  const label = document.createElement('div')
  label.textContent = username
  label.style.cssText = `
    position:absolute;
    left:0;
    top:0;
    background:rgba(0,0,0,0.65);
    color:#fff;
    padding:1px 5px;
    border-radius:4px;
    font-size:10px;
    font-family:Nunito,sans-serif;
    white-space:nowrap;
    visibility:hidden;
    will-change:transform;
  `
  labelContainer.appendChild(label)
  const slot = startSlot(index)
  return {
    id, username, label,
    color: new THREE.Color(color),
    position: new THREE.Vector3(slot.x, slot.y, slot.z),
    rotation: new THREE.Quaternion(),
    glide: new THREE.Vector3(),
    hint: 0, s: 0,
    labelX: NaN, labelY: NaN, labelShown: false
  }
}

function clearMarbles() {
  syncMarbles([])
  buffer.reset()
  shownClock = null
  glideIntoRace = false
  finishOrder = []
  standings.value = []
}

/** Moves the marbles to where the race was `buffer.delaySec` ago. */
function playFrames(now, dt) {
  const shot = buffer.sample(now)
  if (!shot || shot.a.count !== marbles.length) return
  const a = shot.a.values, b = shot.b.values, t = shot.t
  const firstFrame = shownClock === null
  const raceDt = firstFrame ? 0 : Math.min(0.1, Math.max(0, buffer.clock - shownClock))
  shownClock = buffer.clock
  const glideKeep = Math.exp(-5 * dt)

  for (let i = 0; i < marbles.length; i++) {
    const m = marbles[i], k = i * 6
    _vec.set(a[k] + (b[k] - a[k]) * t, a[k + 1] + (b[k + 1] - a[k + 1]) * t, a[k + 2] + (b[k + 2] - a[k + 2]) * t)
    if (firstFrame) {
      // The server shuffles the grid at the start; slide to the new place instead of jumping.
      if (glideIntoRace) m.glide.subVectors(m.position, _vec)
    } else {
      m.glide.multiplyScalar(glideKeep)
    }
    m.position.addVectors(_vec, m.glide)

    _axis.set(a[k + 3] + (b[k + 3] - a[k + 3]) * t, a[k + 4] + (b[k + 4] - a[k + 4]) * t, a[k + 5] + (b[k + 5] - a[k + 5]) * t)
    const spin = _axis.length()
    if (spin > 1e-4) {
      _quat.setFromAxisAngle(_axis.divideScalar(spin), spin * raceDt)
      m.rotation.premultiply(_quat).normalize()
    }
    locate(_vec.x, _vec.z, m.hint, _place)
    m.hint = _place.i
    m.s = _place.s
  }
  updateStandings(now)
}

function drawLabels() {
  for (const m of marbles) {
    _vec.copy(m.position)
    _vec.y += MARBLE_RADIUS + 0.5
    _vec.project(camera)
    const shown = _vec.z < 1 && Math.abs(_vec.x) < 1.1 && Math.abs(_vec.y) < 1.1
    if (shown !== m.labelShown) {
      m.labelShown = shown
      m.label.style.visibility = shown ? 'visible' : 'hidden'
    }
    if (!shown) continue
    const x = (_vec.x * 0.5 + 0.5) * viewW, y = (-_vec.y * 0.5 + 0.5) * viewH
    if (Math.abs(x - m.labelX) < 0.1 && Math.abs(y - m.labelY) < 0.1) continue
    m.labelX = x
    m.labelY = y
    m.label.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%)`
  }
}

// ─── Camera helpers ────────────────────────────────────────────────────────
function snapCameraToStart() {
  camTarget.copy(trackPoint(TRACK.startS, 0))
  camTheta = Math.PI
  camPhi   = Math.PI / 4.5
  camDist  = 75
  applyCameraOrbit()
}

function applyCameraOrbit() {
  const x = camTarget.x + camDist * Math.sin(camPhi) * Math.sin(camTheta)
  const y = camTarget.y + camDist * Math.cos(camPhi)
  const z = camTarget.z + camDist * Math.sin(camPhi) * Math.cos(camTheta)
  camera.position.set(x, y, z)
  camera.lookAt(camTarget)
  needsRender = true
}

function getLeaderPosition() {
  let leader = null
  for (const m of marbles) if (!leader || m.s > leader.s) leader = m
  if (!leader) return null
  // Once the race is won, hold on the line and watch the others come in.
  return leader.s >= TRACK.finishS ? FINISH_POINT : leader.position
}

function getFollowPosition() {
  if (isAdmin.value) return getLeaderPosition()
  const mine = marbles.find(m => m.username === user.value?.username)
  return mine ? mine.position : getLeaderPosition()
}

function focusLeader() {
  const leader = getLeaderPosition()
  if (!leader) return
  camTarget.copy(leader)
  camDist = 55
  applyCameraOrbit()
}

const SHADOW_HALF = 34
const SUN_OFFSET = new THREE.Vector3(20, 60, 30)
/** Centres the shadow area on the camera target, in whole steps so shadow edges do not shimmer. */
function aimSun() {
  const step = 4
  sun.target.position.copy(camTarget).divideScalar(step).round().multiplyScalar(step)
  sun.position.copy(sun.target.position).add(SUN_OFFSET)
}

// ─── Animation loop ────────────────────────────────────────────────────────
const FINISH_POINT = trackPoint(TRACK.finishS, 0)
const ONE = new THREE.Vector3(1, 1, 1)
const _vec = new THREE.Vector3()
const _axis = new THREE.Vector3()
const _quat = new THREE.Quaternion()
const _matrix = new THREE.Matrix4()
const _place = {}

const shouldDraw = createFrameLimiter(MAX_FPS)
let lastDraw = 0

function animate(now) {
  animId = requestAnimationFrame(animate)
  if (!shouldDraw(now)) return
  const dt = Math.min(0.1, (now - lastDraw) / 1000)
  lastDraw = now

  const moving = raceState.value.phase !== 'waiting'
  if (!moving && !needsRender) return
  needsRender = false

  if (moving) playFrames(now, dt)
  for (let i = 0; i < marbles.length; i++) {
    marbleMesh.setMatrixAt(i, _matrix.compose(marbles[i].position, marbles[i].rotation, ONE))
  }
  if (marbleMesh) marbleMesh.instanceMatrix.needsUpdate = true

  if (cameraMode === 'follow' && !userOverride) {
    const followPos = getFollowPosition()
    if (followPos) {
      // Exponential easing by elapsed time, so the camera moves the same at any frame rate.
      camTarget.lerp(followPos, 1 - Math.exp(-2.5 * dt))
      camDist += (55 - camDist) * (1 - Math.exp(-1.2 * dt))
      applyCameraOrbit()
    }
  }
  aimSun()
  camera.updateMatrixWorld()
  drawLabels()
  if (moving) watchFrameRate(now) // before drawing: changing the resolution blanks the canvas
  renderer.render(scene, camera)
}

// ─── Automatic quality ─────────────────────────────────────────────────────
// Sharpness first, then shadows: whenever a second of racing averages under ~50 fps, drop a level.
const QUALITY = [
  { maxPixelRatio: 2, shadows: true },
  { maxPixelRatio: 1.5, shadows: true },
  { maxPixelRatio: 1, shadows: true },
  { maxPixelRatio: 1, shadows: false },
]
let quality = 0
let windowStart = 0, windowFrames = 0, lastWatched = 0

function watchFrameRate(now) {
  const gap = now - lastWatched
  lastWatched = now
  if (gap > 250) { // first frame, or back from a background tab
    windowStart = now
    windowFrames = 0
    return
  }
  windowFrames++
  if (now - windowStart < 1000) return
  const fps = windowFrames * 1000 / (now - windowStart)
  windowStart = now
  windowFrames = 0
  if (fps < 48 && quality < QUALITY.length - 1) {
    quality++
    applyQuality()
  }
}

function applyQuality() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[quality].maxPixelRatio))
  sun.castShadow = QUALITY[quality].shadows
}

// ─── Mouse / touch controls (admin only) ──────────────────────────────────
function onMouseDown(e) {
  isDragging = true
  lastMouseX = e.clientX
  lastMouseY = e.clientY
}
function onMouseMove(e) {
  if (!isDragging) return
  const dx = e.clientX - lastMouseX
  const dy = e.clientY - lastMouseY
  lastMouseX = e.clientX
  lastMouseY = e.clientY
  camTheta -= dx * 0.008
  camPhi    = Math.max(0.15, Math.min(Math.PI * 0.48, camPhi + dy * 0.006))
  applyCameraOrbit()
  setUserOverride()
}
function onMouseUp() { isDragging = false }
function onWheel(e) {
  camDist = Math.max(10, Math.min(200, camDist + e.deltaY * 0.1))
  applyCameraOrbit()
  setUserOverride()
}

let touchStartX = 0, touchStartY = 0
function onTouchStart(e) {
  if (e.touches.length === 1) {
    touchStartX = e.touches[0].clientX
    touchStartY = e.touches[0].clientY
    isDragging = true
  }
}
function onTouchMove(e) {
  if (!isDragging || e.touches.length !== 1) return
  e.preventDefault()
  const dx = e.touches[0].clientX - touchStartX
  const dy = e.touches[0].clientY - touchStartY
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
  camTheta -= dx * 0.008
  camPhi    = Math.max(0.15, Math.min(Math.PI * 0.48, camPhi + dy * 0.006))
  applyCameraOrbit()
  setUserOverride()
}

function setUserOverride() {
  if (cameraMode !== 'follow') return
  userOverride = true
  if (userOverrideTimer) clearTimeout(userOverrideTimer)
  userOverrideTimer = setTimeout(() => { userOverride = false }, 4000)
}

// ─── Resize handler ────────────────────────────────────────────────────────
function onResize() {
  const canvas = threeCanvas.value
  if (!canvas || !renderer || !canvas.clientWidth || !canvas.clientHeight) return
  viewW = canvas.clientWidth
  viewH = canvas.clientHeight
  applyQuality()
  renderer.setSize(viewW, viewH, false)
  camera.aspect = viewW / viewH
  camera.updateProjectionMatrix()
  needsRender = true
}

// ─── Lifecycle ────────────────────────────────────────────────────────────
onMounted(async () => {
  await fetchSelf()
  await nextTick()
  if (unmounted) return
  initThree()
  connectSocket()
})

onUnmounted(() => {
  unmounted = true
  socket?.disconnect()
  if (animId) cancelAnimationFrame(animId)
  resizeObserver?.disconnect()
  if (userOverrideTimer) clearTimeout(userOverrideTimer)
  labelContainer?.remove()
  scene?.traverse((obj) => {
    obj.geometry?.dispose()
    obj.material?.map?.dispose()
    obj.material?.dispose()
    if (obj.isInstancedMesh) obj.dispose()
  })
  sun?.dispose()
  renderer?.dispose()
})
</script>

<style scoped>
.marbles-root {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #1a1a2e;
}

@media (max-width: 768px) {
  .marbles-root {
    height: calc(100dvh - 120px);
    min-height: 320px;
  }
}

.race-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* Admin has cursor: grab since they can drag; non-admin gets default */
.race-canvas:active { cursor: grabbing; }

/* ── Admin controls – stacked vertically in top-left ── */
.admin-controls {
  position: absolute;
  top: 10px;
  left: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  z-index: 10;
}

/* ── Top-right column: player controls, then the top 10 ── */
.right-panel {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  z-index: 10;
  pointer-events: none; /* admins drag the camera through the list */
}

.player-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: auto;
}

/* ── Top 10 ── */
.top-ten {
  --row-h: 21px;
  width: 158px;
  padding: 6px;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 8px;
  color: #fff;
  font-family: 'Nunito', sans-serif;
  font-size: 12px;
}

.top-ten-title {
  margin-bottom: 4px;
  color: #ffd60a;
  font-weight: 800;
  text-align: center;
}

.top-ten-rows {
  position: relative;
  height: calc(var(--rows) * var(--row-h));
  margin: 0;
  padding: 0;
  list-style: none;
  overflow: hidden;
}

/* Transform and opacity only, so the slides never cause a page layout. */
.top-ten-row {
  position: absolute;
  inset: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 5px;
  height: var(--row-h);
  padding: 0 4px;
  border-radius: 4px;
  transform: translateY(calc(var(--place) * var(--row-h)));
  transition: transform 0.45s cubic-bezier(0.3, 0.9, 0.3, 1), opacity 0.3s, visibility 0.3s;
}
.top-ten-row.out { opacity: 0; visibility: hidden; }
.top-ten-row.mine { background: rgba(255, 214, 10, 0.3); font-weight: 800; }

.top-ten-place { width: 16px; color: #adf; text-align: right; font-weight: 700; }
.top-ten-dot { flex: none; width: 9px; height: 9px; border-radius: 50%; }
.top-ten-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 768px) {
  .top-ten { --row-h: 17px; width: 118px; padding: 4px; font-size: 10px; }
}

@media (prefers-reduced-motion: reduce) {
  .top-ten-row { transition: none; }
}

.status-text {
  color: #cce;
  font-size: 12px;
  font-family: 'Nunito', sans-serif;
  text-shadow: 0 1px 3px #000;
}

/* ── Marble count ── */
.marble-count {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  color: #adf;
  font-size: 13px;
  font-family: 'Nunito', sans-serif;
  background: rgba(0,0,0,0.5);
  padding: 2px 10px;
  border-radius: 6px;
  z-index: 10;
}

/* ── Camera hint ── */
.cam-hint {
  position: absolute;
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%);
  color: rgba(200,220,255,0.7);
  font-size: 11px;
  font-family: 'Nunito', sans-serif;
  pointer-events: none;
  z-index: 10;
}

/* ── Shared button styles ── */
.mbl-btn {
  padding: 6px 16px;
  border: none;
  border-radius: 6px;
  font-family: 'Nunito', sans-serif;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: opacity 0.15s, filter 0.15s;
  white-space: nowrap;
}
.mbl-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.mbl-btn:not(:disabled):hover { filter: brightness(1.15); }

.allow-btn   { background: #3a86ff; color: #fff; }
.clear-btn   { background: #ef476f; color: #fff; }
.start-btn   { background: #06d6a0; color: #000; }
.join-btn    { background: #ffd60a; color: #000; }
.focus-btn   { background: #ff9500; color: #000; }
.dismiss-btn { background: #3a86ff; color: #fff; margin-top: 8px; }

/* ── Winner modal ── */
.mbl-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.mbl-modal {
  background: linear-gradient(135deg, #1b2a4a 0%, #0d1b2a 100%);
  border: 2px solid #3a86ff;
  border-radius: 16px;
  padding: 40px 56px;
  text-align: center;
  animation: pop-in 0.3s cubic-bezier(0.34,1.56,0.64,1);
  box-shadow: 0 0 60px rgba(58,134,255,0.4);
}

.mbl-trophy {
  font-size: 56px;
  line-height: 1;
  margin-bottom: 8px;
}

.mbl-modal-title {
  font-family: 'Nunito', sans-serif;
  font-size: 22px;
  font-weight: 700;
  color: #ffd60a;
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 12px;
}

.mbl-modal-name {
  font-family: 'Nunito', sans-serif;
  font-size: 34px;
  font-weight: 800;
  color: #fff;
  margin-bottom: 20px;
  text-shadow: 0 0 20px #ffd60a;
}

@keyframes pop-in {
  from { transform: scale(0.6); opacity: 0; }
  to   { transform: scale(1);   opacity: 1; }
}
</style>
