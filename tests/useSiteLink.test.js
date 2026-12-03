// Source-text regression test for composables/useSiteLink.js. The original implementation
// resolved NuxtLink via `resolveComponent('NuxtLink')` inside the composable's own function body
// — that works inside a component's <script setup> (where Vue's template compiler wires up the
// local component map it reads from), but a plain composable has no such map, so the call
// silently returned the bare string "NuxtLink" instead of the component. Vue then rendered that
// as an inert, unstyled custom element with no click behavior at all: every admin-configured
// homepage/sidebar image link stopped navigating anywhere the moment this composable shipped.
// The fix imports NuxtLink directly from '#components', Nuxt's own virtual module for its
// auto-registered components, which works from any file. No live Nuxt app is needed to catch a
// regression back to resolveComponent — the import is the contract.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

test('useSiteLink imports NuxtLink from #components rather than resolveComponent', () => {
  const src = read('composables/useSiteLink.js')
  assert.match(src, /import\s*\{\s*NuxtLink\s*\}\s*from\s*['"]#components['"]/)
  assert.doesNotMatch(src, /resolveComponent\(['"]NuxtLink['"]\)/)
})

test('every consumer still routes through useSiteLink rather than a bare <a>', () => {
  for (const f of ['pages/home.vue', 'components/newsite/MiddleSidebarImages.vue', 'components/newsite/WinballPromo.vue']) {
    assert.match(read(f), /useSiteLink\(\)/, f)
  }
})
