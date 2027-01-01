// Marble Race: the course and the physics, shared by the socket server (which runs the race) and
// pages/marbles.vue (which draws it). Both sides build the same course from the same seed, so what
// a marble bounces off is exactly what is on screen.
//
// Why not a general physics engine: the old version ran cannon-es with ~700 static boxes and
// cylinders. Marbles caught on the seams between boxes, overlapping boxes launched them off the
// track at 300+ units/s, and a step cost ~2.5 ms. Here the track is one smooth analytic surface
// (a curve, a width, a height and a bank angle), so there are no seams to hit and contacts are
// cheap to find.
//
// Units: the marble radius is 0.8. +Y is up. `s` is distance along the centre line and `d` is the
// sideways offset from it, positive to the left of the direction of travel.

export const MARBLE_RADIUS = 0.8
export const PEG_RADIUS = 0.45
export const COURSE_HALF_W = 5
export const TICK_HZ = 60
export const BROADCAST_EVERY_TICKS = 2 // 30 snapshots a second

// Small substeps keep fast marbles from sinking into pegs and make stacks settle.
const SUBSTEPS = 4
const DT = 1 / (TICK_HZ * SUBSTEPS)

// ─── Course shape ──────────────────────────────────────────────────────────
// Control points [x, z] of a uniform cubic B-spline. It has continuous curvature, which the bank
// angle depends on.
const SPINE = [
  [0, 90], [18, 72], [0, 54], [-18, 36], [0, 18], [18, 0], [0, -18],
  [-18, -36], [0, -54], [18, -72], [0, -90], [-7, -108], [0, -126]
]
const FUNNEL_LENGTH = 22
const FUNNEL_HALF_W = 14
const RUNOUT_LENGTH = 30 // past the finish line, where marbles roll to a stop
const RUNOUT_HALF_W = 10
const SAMPLE_DS = 0.5

const SLOPE = 0.15
const RUNOUT_SLOPE = 0.04 // still downhill, so marbles fill the runout from the far end
const BANK_PER_CURVATURE = 2
const MAX_BANK = 0.22

const PEG_SPACING = 6.8
const PEG_LANES = [-0.8, -0.3, 0.3, 0.8, 0, -0.6, 0.6]
// Keeps every gap beside a peg wide enough for a marble.
const PEG_MAX_OFFSET = COURSE_HALF_W - PEG_RADIUS - MARBLE_RADIUS * 2 - 1.2

// ─── Physics ───────────────────────────────────────────────────────────────
const GRAVITY = 30
const R = MARBLE_RADIUS
// Solid sphere: I = 2/5 m r². An impulse at the surface changes the contact speed by 7/2 per unit
// mass, which is where the 2/7 in the friction solver comes from.
const INV_INERTIA = 2.5 / (R * R)
const FLOOR = { friction: 0.45, restitution: 0.35 }
const WALL = { friction: 0.25, restitution: 0.5 }
const PEG = { friction: 0.08, restitution: 0.65 }
const BALL = { friction: 0.12, restitution: 0.75 }
const BOUNCE_MIN_SPEED = 0.8 // slower impacts do not bounce, so resting marbles stay at rest
const ROLLING_RESISTANCE = 0.012
const AIR_DRAG = 0.006

const STUCK_TICKS = 3 * TICK_HZ

export function hashSeed(text) {
  let h = 2166136261
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return h >>> 0
}

/** Small seeded generator (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const smoothstep = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c) }

function splinePoints() {
  const n = SPINE.length
  const mirror = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]]
  const pts = [mirror(SPINE[0], SPINE[1]), ...SPINE, mirror(SPINE[n - 1], SPINE[n - 2])]
  const out = []
  const STEPS = 200
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < STEPS; k++) out.push(evaluate(i, k / STEPS))
  }
  out.push(evaluate(n - 2, 1))
  return out

  function evaluate(i, t) {
    const w0 = (1 - t) ** 3 / 6
    const w1 = (3 * t ** 3 - 6 * t ** 2 + 4) / 6
    const w2 = (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6
    const w3 = t ** 3 / 6
    return [0, 1].map(a => w0 * pts[i][a] + w1 * pts[i + 1][a] + w2 * pts[i + 2][a] + w3 * pts[i + 3][a])
  }
}

/** Evenly spaced samples of the whole course: funnel, track, runout. */
function buildTrack() {
  const fine = splinePoints()
  const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
  const first = fine[0], last = fine[fine.length - 1]
  const inDir = dir(fine[0], fine[1]), outDir = dir(fine[fine.length - 2], last)
  const line = [
    [first[0] - inDir[0] * FUNNEL_LENGTH, first[1] - inDir[1] * FUNNEL_LENGTH],
    ...fine,
    [last[0] + outDir[0] * RUNOUT_LENGTH, last[1] + outDir[1] * RUNOUT_LENGTH]
  ]
  const cum = [0]
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
  const length = cum[cum.length - 1]
  const count = Math.round(length / SAMPLE_DS) + 1
  const ds = length / (count - 1)
  const arr = () => new Float64Array(count)
  const t = {
    count, ds, length, startS: FUNNEL_LENGTH, finishS: length - RUNOUT_LENGTH,
    x: arr(), z: arr(), tx: arr(), tz: arr(), curvature: arr(), halfW: arr(), halfWd: arr(), h: arr(), hd: arr(), bank: arr(), bankd: arr()
  }

  for (let i = 0, j = 0; i < count; i++) {
    const s = Math.min(i * ds, length)
    while (j < line.length - 2 && cum[j + 1] < s) j++
    const u = (s - cum[j]) / (cum[j + 1] - cum[j])
    t.x[i] = line[j][0] + (line[j + 1][0] - line[j][0]) * u
    t.z[i] = line[j][1] + (line[j + 1][1] - line[j][1]) * u
  }
  const derive = (src, dst) => {
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 1), b = Math.min(count - 1, i + 1)
      dst[i] = (src[b] - src[a]) / ((b - a) * ds)
    }
  }
  derive(t.x, t.tx)
  derive(t.z, t.tz)
  for (let i = 0; i < count; i++) {
    const l = Math.hypot(t.tx[i], t.tz[i])
    t.tx[i] /= l; t.tz[i] /= l
  }
  // Left normal is (tz, -tx). Positive curvature turns left.
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, i - 1), b = Math.min(count - 1, i + 1)
    t.curvature[i] = ((t.tx[b] - t.tx[a]) * t.tz[i] - (t.tz[b] - t.tz[a]) * t.tx[i]) / ((b - a) * ds)
  }
  let height = 0
  for (let i = 0; i < count; i++) {
    const s = i * ds
    const funnel = 1 - smoothstep(s / FUNNEL_LENGTH)
    const runout = smoothstep((s - t.finishS) / 10)
    t.halfW[i] = COURSE_HALF_W + (FUNNEL_HALF_W - COURSE_HALF_W) * funnel + (RUNOUT_HALF_W - COURSE_HALF_W) * runout
    if (i > 0) height -= (SLOPE + (RUNOUT_SLOPE - SLOPE) * smoothstep((s - t.finishS) / 8)) * ds
    t.h[i] = height
    // Outside edge higher in turns: a left turn is higher on the right, where d is negative.
    t.bank[i] = -clamp(t.curvature[i] * BANK_PER_CURVATURE, -MAX_BANK, MAX_BANK)
  }
  derive(t.halfW, t.halfWd)
  derive(t.h, t.hd)
  derive(t.bank, t.bankd)
  return t
}

export const TRACK = buildTrack()

const lerpAt = (a, i, u) => a[i] + (a[i + 1] - a[i]) * u

/**
 * Finds where a point sits on the track and writes the local frame into `out`. `hint` is the
 * sample index from the last call for the same marble, which makes the search a step or two.
 */
export function locate(x, z, hint, out) {
  const t = TRACK
  const along = (i) => (x - t.x[i]) * t.tx[i] + (z - t.z[i]) * t.tz[i]
  let i = clamp(hint | 0, 0, t.count - 2)
  let f0 = along(i)
  while (f0 < 0 && i > 0) f0 = along(--i)
  let f1 = along(i + 1)
  while (f1 >= 0 && i < t.count - 2) { i++; f0 = f1; f1 = along(i + 1) }
  // Outside [0, 1] only beyond either end of the track, where the line is straight.
  const u = f0 - f1 > 1e-9 ? f0 / (f0 - f1) : 0
  let tx = lerpAt(t.tx, i, u), tz = lerpAt(t.tz, i, u)
  const l = Math.hypot(tx, tz)
  tx /= l; tz /= l
  out.i = i
  out.u = u
  out.s = (i + u) * t.ds
  out.tx = tx
  out.tz = tz
  out.d = (x - lerpAt(t.x, i, u)) * tz - (z - lerpAt(t.z, i, u)) * tx
  return out
}

export function findOnTrack(x, z) {
  let best = 0, bestD = Infinity
  for (let i = 0; i < TRACK.count; i++) {
    const d = (x - TRACK.x[i]) ** 2 + (z - TRACK.z[i]) ** 2
    if (d < bestD) { bestD = d; best = i }
  }
  return locate(x, z, best, {})
}

/** World position of the floor at (s, d). */
export function trackPoint(s, d) {
  const t = TRACK
  const f = clamp(s / t.ds, 0, t.count - 1)
  const i = Math.min(Math.floor(f), t.count - 2), u = f - i
  const tx = lerpAt(t.tx, i, u), tz = lerpAt(t.tz, i, u), l = Math.hypot(tx, tz)
  return {
    x: lerpAt(t.x, i, u) + (tz / l) * d,
    y: lerpAt(t.h, i, u) + lerpAt(t.bank, i, u) * d,
    z: lerpAt(t.z, i, u) - (tx / l) * d
  }
}

export function buildPegs(seed) {
  const rng = createRng(seed)
  const pegs = []
  for (let s = TRACK.startS + PEG_SPACING, k = 0; s < TRACK.finishS - PEG_SPACING; s += PEG_SPACING, k++) {
    const side = PEG_LANES[k % PEG_LANES.length] + (rng() - 0.5) * 0.5
    const d = clamp(side * COURSE_HALF_W * 0.8, -PEG_MAX_OFFSET, PEG_MAX_OFFSET)
    pegs.push({ s, d, ...trackPoint(s, d) })
  }
  return pegs
}

/** Starting place `index`: rows fill the funnel from the front; further marbles stack on top. */
export function startSlot(index) {
  const gap = MARBLE_RADIUS * 2 + 0.3
  let left = index
  for (let layer = 0; ; layer++) {
    for (let s = TRACK.startS - 3, row = 0; s > MARBLE_RADIUS + 0.3; s -= gap, row++) {
      const halfW = TRACK.halfW[Math.round(s / TRACK.ds)] - MARBLE_RADIUS - 0.8
      const perRow = Math.floor((2 * halfW) / gap) + 1 - (row % 2)
      if (left < perRow) {
        // Middle first, then alternating outwards.
        const step = Math.ceil(left / 2) * (left % 2 ? 1 : -1)
        const p = trackPoint(s, (step + (perRow % 2 ? 0 : 0.5) * (perRow > 1 ? -1 : 0)) * gap)
        return { x: p.x, y: p.y + MARBLE_RADIUS * 1.02 + layer * gap, z: p.z }
      }
      left -= perRow
    }
  }
}

/** One race. `step()` advances 1/60 s. */
export class MarbleRaceSim {
  constructor({ count, seed, rng = Math.random }) {
    this.count = count
    this.rng = rng
    this.tick = 0
    this.pegs = buildPegs(seed)
    this.finished = [] // marble indices in finishing order
    this.hasFinished = new Uint8Array(count)

    const arr = () => new Float64Array(count)
    this.px = arr(); this.py = arr(); this.pz = arr()
    this.vx = arr(); this.vy = arr(); this.vz = arr()
    this.wx = arr(); this.wy = arr(); this.wz = arr()
    this.s = arr()
    this.hint = new Int32Array(count)
    this.bestS = arr()
    this.bestTick = new Int32Array(count)
    this.order = Array.from({ length: count }, (_, i) => i) // kept sorted by z for pair finding
    this._frame = { i: 0, u: 0, s: 0, d: 0, tx: 0, tz: 0 }

    // Shuffled, so joining early gives no advantage.
    const slots = Array.from({ length: count }, (_, i) => i)
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]]
    }
    for (let i = 0; i < count; i++) {
      const p = startSlot(slots[i])
      this.px[i] = p.x + (rng() - 0.5) * 0.1
      this.py[i] = p.y
      this.pz[i] = p.z + (rng() - 0.5) * 0.1
      const at = findOnTrack(p.x, p.z)
      const kick = (rng() - 0.5) * 3
      this.vx[i] = at.tz * kick
      this.vz[i] = -at.tx * kick
      this.hint[i] = at.i
      this.s[i] = this.bestS[i] = at.s
    }
  }

  get allFinished() { return this.finished.length >= this.count }

  /** Returns the marbles that crossed the line during this tick, in order. */
  step() {
    for (let k = 0; k < SUBSTEPS; k++) this._substep()
    this.tick++

    const crossed = []
    for (let i = 0; i < this.count; i++) {
      if (this.hasFinished[i]) continue
      if (this.s[i] >= TRACK.finishS) {
        crossed.push(i)
      } else if (this.s[i] > this.bestS[i] + 0.4) {
        this.bestS[i] = this.s[i]
        this.bestTick[i] = this.tick
      } else if (this.tick - this.bestTick[i] > STUCK_TICKS) {
        // Balanced or wedged: a light tap, as a marshal would give it.
        this.bestTick[i] = this.tick
        this.bestS[i] = this.s[i]
        const a = this.rng() * Math.PI * 2
        this.vx[i] += Math.cos(a) * 4
        this.vz[i] += Math.sin(a) * 4
      }
    }
    crossed.sort((a, b) => this.s[b] - this.s[a])
    for (const i of crossed) { this.hasFinished[i] = 1; this.finished.push(i) }
    return crossed
  }

  _substep() {
    const { count, px, py, pz, vx, vy, vz } = this
    for (let i = 0; i < count; i++) {
      const drag = 1 - AIR_DRAG * Math.hypot(vx[i], vy[i], vz[i]) * DT
      vx[i] *= drag
      vy[i] = (vy[i] - GRAVITY * DT) * drag
      vz[i] *= drag
      px[i] += vx[i] * DT
      py[i] += vy[i] * DT
      pz[i] += vz[i] * DT
    }
    this._collideMarbles()
    for (let i = 0; i < count; i++) this._collideTrack(i)
  }

  _collideMarbles() {
    const { count, px, py, pz, order } = this
    for (let a = 1; a < count; a++) { // insertion sort: nearly sorted already
      const id = order[a], z = pz[id]
      let b = a - 1
      for (; b >= 0 && pz[order[b]] > z; b--) order[b + 1] = order[b]
      order[b + 1] = id
    }
    const reach = R * 2
    for (let a = 0; a < count; a++) {
      const i = order[a]
      for (let b = a + 1; b < count; b++) {
        const j = order[b]
        const dz = pz[i] - pz[j]
        if (dz < -reach) break
        const dx = px[i] - px[j], dy = py[i] - py[j]
        const dist2 = dx * dx + dy * dy + dz * dz
        if (dist2 >= reach * reach || dist2 < 1e-12) continue
        const dist = Math.sqrt(dist2)
        this._hitPair(i, j, dx / dist, dy / dist, dz / dist, reach - dist)
      }
    }
  }

  _hitPair(i, j, nx, ny, nz, depth) {
    const { px, py, pz, vx, vy, vz, wx, wy, wz } = this
    // Push apart a little at a time, so a pile settles instead of bursting.
    const push = depth * 0.25
    px[i] += nx * push; py[i] += ny * push; pz[i] += nz * push
    px[j] -= nx * push; py[j] -= ny * push; pz[j] -= nz * push

    const rx = vx[i] - vx[j], ry = vy[i] - vy[j], rz = vz[i] - vz[j]
    const vn = rx * nx + ry * ny + rz * nz
    if (vn >= 0) return
    const jn = -vn * (vn < -BOUNCE_MIN_SPEED ? 1 + BALL.restitution : 1) * 0.5
    // Surface speed at the contact, spin included (contact arm is -R n on i, +R n on j).
    const ox = wx[i] + wx[j], oy = wy[i] + wy[j], oz = wz[i] + wz[j]
    let tx = rx - vn * nx - R * (oy * nz - oz * ny)
    let ty = ry - vn * ny - R * (oz * nx - ox * nz)
    let tz = rz - vn * nz - R * (ox * ny - oy * nx)
    const slip = Math.hypot(tx, ty, tz)
    let jt = 0
    if (slip > 1e-9) {
      tx /= slip; ty /= slip; tz /= slip
      jt = Math.min(BALL.friction * jn, slip / 7)
    }
    const ix = jn * nx - jt * tx, iy = jn * ny - jt * ty, iz = jn * nz - jt * tz
    vx[i] += ix; vy[i] += iy; vz[i] += iz
    vx[j] -= ix; vy[j] -= iy; vz[j] -= iz
    const k = jt * R * INV_INERTIA
    const cx = (ny * tz - nz * ty) * k, cy = (nz * tx - nx * tz) * k, cz = (nx * ty - ny * tx) * k
    wx[i] += cx; wy[i] += cy; wz[i] += cz
    wx[j] += cx; wy[j] += cy; wz[j] += cz
  }

  _collideTrack(i) {
    const t = TRACK
    const { px, py, pz } = this
    const f = locate(px[i], pz[i], this.hint[i], this._frame)
    this.hint[i] = f.i
    this.s[i] = f.s
    const { tx, tz, d } = f
    const u = clamp(f.u, 0, 1)

    // Floor. The gradient along the travel direction is steeper on the inside of a turn.
    const stretch = Math.max(0.3, 1 - lerpAt(t.curvature, f.i, u) * d)
    const bank = lerpAt(t.bank, f.i, u)
    const gs = (lerpAt(t.hd, f.i, u) + lerpAt(t.bankd, f.i, u) * d) / stretch
    const gx = gs * tx + bank * tz, gz = gs * tz - bank * tx
    const inv = 1 / Math.hypot(gx, 1, gz)
    const gap = (py[i] - lerpAt(t.h, f.i, u) - bank * d) * inv - R
    if (gap < 0) this._hitStatic(i, -gx * inv, inv, -gz * inv, -gap, FLOOR, true)

    // Side walls. They are endless upwards, so nobody leaves the track.
    const halfW = lerpAt(t.halfW, f.i, u)
    if (Math.abs(d) > halfW - R - 0.5) {
      const side = d > 0 ? 1 : -1
      const taper = lerpAt(t.halfWd, f.i, u) / stretch
      const wInv = 1 / Math.hypot(1, taper)
      const depth = R - (halfW - Math.abs(d)) * wInv
      if (depth > 0) {
        this._hitStatic(i, (-side * tz + taper * tx) * wInv, 0, (side * tx + taper * tz) * wInv, depth, WALL, false)
      }
    }
    // Back and end walls.
    if (f.s < R) this._hitStatic(i, tx, 0, tz, R - f.s, WALL, false)
    else if (f.s > t.length - R) this._hitStatic(i, -tx, 0, -tz, f.s - t.length + R, WALL, false)

    // Pegs are evenly spaced, so the candidates follow from `s`.
    const k = Math.round((f.s - t.startS) / PEG_SPACING) - 1
    for (let p = Math.max(0, k - 1); p <= k + 1 && p < this.pegs.length; p++) {
      const dx = px[i] - this.pegs[p].x, dz = pz[i] - this.pegs[p].z
      const dist = Math.hypot(dx, dz)
      if (dist < R + PEG_RADIUS && dist > 1e-9) this._hitStatic(i, dx / dist, 0, dz / dist, R + PEG_RADIUS - dist, PEG, false)
    }
  }

  _hitStatic(i, nx, ny, nz, depth, surface, rolls) {
    const { px, py, pz, vx, vy, vz, wx, wy, wz } = this
    px[i] += nx * depth; py[i] += ny * depth; pz[i] += nz * depth
    const vn = vx[i] * nx + vy[i] * ny + vz[i] * nz
    if (vn >= 0) return
    const jn = -vn * (vn < -BOUNCE_MIN_SPEED ? 1 + surface.restitution : 1)
    let tx = vx[i] - vn * nx - R * (wy[i] * nz - wz[i] * ny)
    let ty = vy[i] - vn * ny - R * (wz[i] * nx - wx[i] * nz)
    let tz = vz[i] - vn * nz - R * (wx[i] * ny - wy[i] * nx)
    const slip = Math.hypot(tx, ty, tz)
    vx[i] += jn * nx; vy[i] += jn * ny; vz[i] += jn * nz
    if (slip > 1e-9) {
      tx /= slip; ty /= slip; tz /= slip
      // Grip up to the friction limit, then slide. This is what makes the marble roll.
      const jt = Math.min(surface.friction * jn, slip * (2 / 7))
      vx[i] -= jt * tx; vy[i] -= jt * ty; vz[i] -= jt * tz
      const k = jt * R * INV_INERTIA
      wx[i] += (ny * tz - nz * ty) * k
      wy[i] += (nz * tx - nx * tz) * k
      wz[i] += (nx * ty - ny * tx) * k
    }
    if (rolls) {
      const w = Math.hypot(wx[i], wy[i], wz[i])
      if (w > 1e-9) {
        const keep = Math.max(0, 1 - (ROLLING_RESISTANCE * jn * R * INV_INERTIA) / w)
        wx[i] *= keep; wy[i] *= keep; wz[i] *= keep
      }
    }
  }
}

/**
 * Marble indices from first to last. Finished marbles keep their finishing order, because they
 * roll past each other in the runout; the rest rank by distance along the track.
 */
export function rankMarbles(distances, finishOrder) {
  const finished = new Set(finishOrder)
  const racing = Array.from(distances, (_, i) => i).filter(i => !finished.has(i))
  racing.sort((a, b) => distances[b] - distances[a] || a - b)
  return [...finished, ...racing]
}

// ─── Wire format ───────────────────────────────────────────────────────────
// Header: uint32 tick. Then six int16 per marble, in race order: position x y z, spin x y z.
const POS_SCALE = 200
const SPIN_SCALE = 200
const HEADER = 4
const STRIDE = 12
const int16 = (v) => clamp(Math.round(v), -32768, 32767)

export function encodeFrame(sim) {
  const bytes = new Uint8Array(HEADER + sim.count * STRIDE)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, sim.tick, true)
  const fields = [[sim.px, POS_SCALE], [sim.py, POS_SCALE], [sim.pz, POS_SCALE], [sim.wx, SPIN_SCALE], [sim.wy, SPIN_SCALE], [sim.wz, SPIN_SCALE]]
  for (let i = 0; i < sim.count; i++) {
    fields.forEach(([src, scale], k) => view.setInt16(HEADER + i * STRIDE + k * 2, int16(src[i] * scale), true))
  }
  return bytes
}

/** Accepts an ArrayBuffer (browser) or a Uint8Array/Buffer (node). Values are [x y z wx wy wz]*. */
export function decodeFrame(data) {
  const view = ArrayBuffer.isView(data) ? new DataView(data.buffer, data.byteOffset, data.byteLength) : new DataView(data)
  const count = Math.floor((view.byteLength - HEADER) / STRIDE)
  const values = new Float32Array(count * 6)
  for (let i = 0; i < values.length; i++) {
    values[i] = view.getInt16(HEADER + i * 2, true) / (i % 6 < 3 ? POS_SCALE : SPIN_SCALE)
  }
  return { tick: view.getUint32(0, true), count, values }
}

// ─── Playback helpers (browser) ────────────────────────────────────────────
/**
 * Buffers snapshots and plays them back slightly in the past, so uneven network timing does not
 * show. `sample(nowMs)` returns the two frames to blend and how far between them we are.
 */
export class FrameBuffer {
  constructor({ delaySec = 0.1, maxFrames = 60 } = {}) {
    this.delaySec = delaySec
    this.maxFrames = maxFrames
    this.reset()
  }

  reset() {
    this.frames = []
    this.clock = null // race time being shown, in seconds
    this.lastNow = 0
  }

  push(frame) {
    const last = this.frames[this.frames.length - 1]
    if (last && frame.tick < last.tick) this.reset() // a new race
    else if (last && frame.tick === last.tick) return
    this.frames.push(frame)
    if (this.frames.length > this.maxFrames) this.frames.shift()
  }

  sample(nowMs) {
    const { frames } = this
    if (!frames.length) return null
    const newest = frames[frames.length - 1].tick / TICK_HZ
    const target = newest - this.delaySec
    if (this.clock === null || Math.abs(target - this.clock) > 0.5) {
      this.clock = target // first frame, or back from a background tab
    } else {
      // Run at real time and lean gently towards the target. Never backwards.
      const dt = Math.max(0, (nowMs - this.lastNow) / 1000)
      this.clock = Math.min(newest, this.clock + dt * clamp(1 + (target - this.clock) * 1.5, 0.5, 1.5))
    }
    this.lastNow = nowMs
    const tick = this.clock * TICK_HZ
    while (frames.length > 2 && frames[1].tick <= tick) frames.shift()
    const a = frames[0], b = frames[1] || a
    return { a, b, t: a === b ? 0 : clamp((tick - a.tick) / (b.tick - a.tick), 0, 1) }
  }
}

/** Returns `shouldDraw(nowMs)`, true at most `fps` times a second whatever the display rate. */
export function createFrameLimiter(fps) {
  const interval = 1000 / fps
  let next = -Infinity
  return (now) => {
    if (now < next - 1) return false // 1 ms of slack for timer rounding on 60 Hz screens
    next = now - next > interval ? now + interval : next + interval
    return true
  }
}
