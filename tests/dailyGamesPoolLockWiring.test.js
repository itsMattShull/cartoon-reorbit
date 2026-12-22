// Every game draws from ONE daily games pool (server/utils/gamePoints.js), so every code path that
// reads "points used today" and then pays must hold the same per-user advisory lock while it does.
// A path without it can finish at the same moment as another game, read the same total, and pay
// past the cap. This reads the source: the race itself cannot be reproduced reliably in a test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : jsFiles(p)
    return /\.(js|mjs|ts)$/.test(e.name) ? [p] : []
  })
}

test('every transaction that sums GamePointLog to enforce the cap takes the per-user lock', () => {
  const paying = jsFiles(join(root, 'server'))
    .map(p => ({ file: relative(root, p).replace(/\\/g, '/'), src: readFileSync(p, 'utf8') }))
    .filter(f => /tx\.gamePointLog\.aggregate\(/.test(f.src))

  // Winball, ReOrbit Match, ReOrbit Memory, Tower Stack, Asteroid, Guess the cToon, and the shared helper.
  assert.ok(paying.length >= 7, `expected the arcade award paths, found ${paying.map(f => f.file).join(', ')}`)
  for (const { file, src } of paying) {
    const lock = src.indexOf('pg_advisory_xact_lock(hashtext(${userId}))')
    const read = src.search(/tx\.gamePointLog\.aggregate\(/)
    assert.ok(lock !== -1, `${file} sums GamePointLog without the per-user advisory lock`)
    assert.ok(lock < read, `${file} must take the lock BEFORE reading the day's total`)
  }
})

test('no award path filters GamePointLog by game name when checking the cap', () => {
  for (const p of jsFiles(join(root, 'server'))) {
    const src = readFileSync(p, 'utf8')
    const m = /tx\.gamePointLog\.aggregate\(\{[\s\S]{0,300}?\}\)/.exec(src)
    if (m) assert.ok(!/gameName/.test(m[0]), `${relative(root, p)} gives some games their own private budget`)
  }
})
