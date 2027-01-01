import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TRACK, TICK_HZ, MARBLE_RADIUS, PEG_RADIUS, COURSE_HALF_W,
  MarbleRaceSim, FrameBuffer, buildPegs, createFrameLimiter, createRng, decodeFrame, encodeFrame,
  findOnTrack, hashSeed, locate, rankMarbles, startSlot, trackPoint
} from '../lib/marbleRaceSim.js'
import { runMarbleRace } from '../server/utils/marbleRaceRuntime.js'

const LIMIT = 120 * TICK_HZ

test('the track runs downhill in every lane, so gravity alone finishes the race', () => {
  for (const d of [-4, -2, 0, 2, 4]) {
    for (let s = 1; s < TRACK.finishS; s += 1) {
      assert.ok(trackPoint(s, d).y < trackPoint(s - 1, d).y, `uphill at s=${s}, d=${d}`)
    }
  }
})

test('turns are wide enough for the inside wall', () => {
  for (const k of TRACK.curvature) assert.ok(Math.abs(k) * (COURSE_HALF_W + 1) < 1)
})

test('locate is the inverse of trackPoint', () => {
  for (let s = 5; s < TRACK.length - 5; s += 3.7) {
    for (const d of [-4, 0, 3]) {
      const p = trackPoint(s, d)
      const at = findOnTrack(p.x, p.z)
      assert.ok(Math.abs(at.s - s) < 0.05 && Math.abs(at.d - d) < 0.05, `s=${s} d=${d} -> ${at.s} ${at.d}`)
    }
  }
})

test('the same session gives server and browser the same pegs, and another session different ones', () => {
  assert.deepEqual(buildPegs(hashSeed('abc')), buildPegs(hashSeed('abc')))
  assert.notDeepEqual(buildPegs(hashSeed('abc')), buildPegs(hashSeed('abd')))
  for (const { d } of buildPegs(1)) {
    assert.ok(COURSE_HALF_W - Math.abs(d) - PEG_RADIUS > MARBLE_RADIUS * 2, 'a marble fits past the peg')
  }
})

test('150 starting places never overlap', () => {
  const slots = Array.from({ length: 150 }, (_, i) => startSlot(i))
  for (let i = 0; i < slots.length; i++) {
    for (let j = 0; j < i; j++) {
      const gap = Math.hypot(slots[i].x - slots[j].x, slots[i].y - slots[j].y, slots[i].z - slots[j].z)
      assert.ok(gap >= MARBLE_RADIUS * 2 - 1e-6, `${j} and ${i} are ${gap} apart`)
    }
  }
})

for (const count of [1, 20, 60, 100]) {
  test(`${count} marbles all finish, on the track and at sane speeds`, () => {
    for (let seed = 1; seed <= 3; seed++) {
      const sim = new MarbleRaceSim({ count, seed, rng: createRng(seed * 31) })
      while (!sim.allFinished && sim.tick < LIMIT) {
        sim.step()
        for (let i = 0; i < count; i++) {
          const speed = Math.hypot(sim.vx[i], sim.vy[i], sim.vz[i])
          assert.ok(speed < 30, `marble ${i} at ${speed} on tick ${sim.tick}`)
          const at = locate(sim.px[i], sim.pz[i], sim.hint[i], {})
          const height = sim.py[i] - trackPoint(at.s, at.d).y
          assert.ok(height > MARBLE_RADIUS * 0.7 && height < 6, `marble ${i} is ${height} above the floor`)
          assert.ok(Math.abs(at.d) < TRACK.halfW[at.i] + 0.1, `marble ${i} is outside the walls`)
        }
      }
      assert.equal(new Set(sim.finished).size, count)
    }
  })
}

test('a free marble rolls: spin matches speed, and energy is only lost', () => {
  const sim = new MarbleRaceSim({ count: 1, seed: 1, rng: () => 0.5 })
  sim.pegs = []
  const energy = () => 0.5 * (sim.vx[0] ** 2 + sim.vy[0] ** 2 + sim.vz[0] ** 2) +
    0.2 * MARBLE_RADIUS ** 2 * (sim.wx[0] ** 2 + sim.wy[0] ** 2 + sim.wz[0] ** 2) + 30 * sim.py[0]
  let before = energy()
  for (let i = 0; i < 4 * TICK_HZ; i++) {
    sim.step()
    const after = energy()
    assert.ok(after < before + 0.05, `gained ${after - before} on tick ${sim.tick}`)
    before = after
  }
  const speed = Math.hypot(sim.vx[0], sim.vy[0], sim.vz[0])
  const spin = Math.hypot(sim.wx[0], sim.wy[0], sim.wz[0])
  assert.ok(speed > 3)
  assert.ok(Math.abs(spin * MARBLE_RADIUS - speed) < speed * 0.1, `speed ${speed}, rim ${spin * MARBLE_RADIUS}`)
})

test('snapshots survive the trip, from an ArrayBuffer or a Buffer', () => {
  const sim = new MarbleRaceSim({ count: 60, seed: 4, rng: createRng(4) })
  for (let i = 0; i < 600; i++) sim.step()
  const bytes = encodeFrame(sim)
  assert.equal(bytes.length, 4 + 60 * 12)
  for (const data of [bytes.buffer, Buffer.concat([Buffer.from([0]), bytes]).subarray(1)]) {
    const frame = decodeFrame(data)
    assert.equal(frame.tick, 600)
    assert.equal(frame.count, 60)
    for (let i = 0; i < 60; i++) {
      assert.ok(Math.abs(frame.values[i * 6] - sim.px[i]) < 0.003)
      assert.ok(Math.abs(frame.values[i * 6 + 2] - sim.pz[i]) < 0.003)
      assert.ok(Math.abs(frame.values[i * 6 + 5] - sim.wz[i]) < 0.003)
    }
  }
})

test('the frame limiter never goes over 60 fps and does not starve slower screens', () => {
  const drawn = (hz) => {
    const shouldDraw = createFrameLimiter(60)
    let n = 0
    for (let i = 0; i < hz * 10; i++) if (shouldDraw(1000 + i * 1000 / hz)) n++
    return n / 10
  }
  for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
    assert.ok(Math.abs(drawn(hz) - 60) < 0.6, `${hz} Hz screen draws ${drawn(hz)} fps`)
  }
  assert.equal(drawn(30), 30)
  assert.equal(drawn(50), 50)
})

test('playback stays even when snapshots arrive unevenly or go missing', () => {
  const rng = createRng(9)
  const buffer = new FrameBuffer()
  const arrivals = []
  for (let tick = 0; tick < 1200; tick += 2) if (rng() > 0.05) arrivals.push({ tick, at: tick / 60 * 1000 + rng() * 40 })
  arrivals.sort((a, b) => a.at - b.at)
  let prev = null
  for (let now = 500; now < 19000; now += 1000 / 60) {
    while (arrivals.length && arrivals[0].at <= now) {
      const { tick } = arrivals.shift()
      if (!buffer.frames.length || tick > buffer.frames.at(-1).tick) buffer.push({ tick })
    }
    const { a, b, t } = buffer.sample(now)
    const shown = a.tick + (b.tick - a.tick) * t
    // A perfect player advances exactly one tick per drawn frame.
    if (prev !== null && now > 1500) assert.ok(shown - prev > 0.8 && shown - prev < 1.2, `advanced ${shown - prev} at ${now}`)
    prev = shown
  }
})

test('the runtime keeps real time, reports one winner, and stops cleanly', async () => {
  let frames = 0
  const winners = []
  const race = runMarbleRace({
    count: 60, seed: 1,
    onFrame: () => { frames++ },
    onWinner: (i) => winners.push(i),
    onCrossed: () => {},
    onFinished: () => {}
  })
  await new Promise(resolve => setTimeout(resolve, 1000))
  race.stop()
  const atStop = frames
  assert.ok(frames >= 24 && frames <= 33, `${frames} snapshots in a second`)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(frames, atStop)
  assert.deepEqual(winners, [])
})

test('the runtime, on a fast clock, runs a whole 60-marble race', async () => {
  let clock = 0
  const log = []
  let order = []
  await new Promise((resolve) => {
    runMarbleRace({
      count: 60, seed: 2, now: () => (clock += 101),
      onFrame: (_, { final }) => { if (final) { log.push('final'); resolve() } },
      onWinner: () => log.push('winner'),
      onCrossed: (next) => {
        assert.deepEqual(next.slice(0, order.length), order, 'places never change once taken')
        order = next
      },
      onFinished: () => log.push('finished')
    })
  })
  assert.deepEqual(log, ['winner', 'finished', 'final'])
  assert.equal(new Set(order).size, 60)
})

test('ranking: finishers keep their order, the rest go by distance', () => {
  assert.deepEqual(rankMarbles([50, 300, 120, 290, 120], []), [1, 3, 2, 4, 0])
  assert.deepEqual(rankMarbles([50, 300, 120, 290, 120], [3, 1]), [3, 1, 2, 4, 0])
  assert.deepEqual(rankMarbles([], []), [])
})
