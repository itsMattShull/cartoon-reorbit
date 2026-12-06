// Source-level guarantee that recycling a cToon (CtoonInfoCard.vue's Recycle button, POSTing to
// /api/czone/recyclon/recycle) actually removes it from view immediately, instead of visibly
// lingering in My Collection or a cZone placement until the next full page load.
//
// CtoonInfoCard.vue is a single globally-mounted modal (layouts/newsite-template.vue) driven by
// the useCtoonModal() singleton — it has no reference back to whichever list/grid opened it, so a
// successful recycle has to broadcast through that shared composable for any watcher to react.
// This mirrors the exact shape already used for the same class of problem: notifyHolidayRedeem()/
// holidaySignal (a holiday-item open also removes the copy from view) — see useCtoonModal.js's own
// comments. All three files call Nuxt auto-imported composables (useState) at invocation time,
// which only resolve inside a real Nuxt app context — calling them bare here would throw, so, same
// as tests/cmoonBattleSoundMute.test.js, this reads the files as plain text and asserts against the
// raw source instead.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const composable = read('composables/useCtoonModal.js')
const infoCard = read('components/newsite/CtoonInfoCard.vue')
const myCollection = read('components/newsite/MyCollection.vue')
const myCzone = read('components/newsite/MyCzone.vue')

test('useCtoonModal exposes a recycleSignal/recycledUserCtoonId pair and a notifyRecycle setter, mirroring notifyHolidayRedeem', () => {
  assert.match(composable, /const recycleSignal = useState\('ctoon-modal-recycle-signal', \(\) => 0\)/)
  assert.match(composable, /const recycledUserCtoonId = useState\('ctoon-modal-recycled-id', \(\) => null\)/)
  assert.match(composable, /function notifyRecycle\(userCtoonId\) \{\s*recycledUserCtoonId\.value = userCtoonId \|\| null\s*recycleSignal\.value \+= 1\s*\}/)
  for (const name of ['recycleSignal', 'recycledUserCtoonId', 'notifyRecycle']) {
    assert.match(composable, new RegExp(`return \\{[\\s\\S]*\\b${name}\\b[\\s\\S]*\\}`), `${name} must be returned from the composable`)
  }
})

test('CtoonInfoCard.vue calls notifyRecycle with the recycled copy\'s id right after a successful recycle', () => {
  const start = infoCard.indexOf('async function recycleCopy()')
  assert.ok(start !== -1, 'recycleCopy() must exist')
  const fn = infoCard.slice(start, infoCard.indexOf('\n}', start))
  assert.match(fn, /notifyRecycle\(uc\.userCtoonId\)/)
  // Must run on the success path (after the $fetch resolves), not in the catch/finally blocks.
  const fetchIdx = fn.indexOf('await $fetch(')
  const notifyIdx = fn.indexOf('notifyRecycle(')
  const catchIdx = fn.indexOf('} catch')
  assert.ok(fetchIdx !== -1 && notifyIdx > fetchIdx && notifyIdx < catchIdx)
})

test('MyCollection.vue removes a recycled copy from its own collection list the moment it is recycled', () => {
  assert.match(myCollection, /const \{ open: openCtoonModal, recycleSignal, recycledUserCtoonId \} = useCtoonModal\(\)/)
  assert.match(myCollection, /watch\(recycleSignal, \(\) => \{[\s\S]*allCtoons\.value = allCtoons\.value\.filter\(c => c\.id !== id\)[\s\S]*?\}\)/)
})

test('MyCzone.vue refetches the viewed cZone when a recycle happens, same as the existing holidaySignal watcher', () => {
  assert.match(myCzone, /holidaySignal, holidayRedeem, recycleSignal \} = useCtoonModal\(\)/)
  const idx = myCzone.indexOf('watch(recycleSignal,')
  assert.ok(idx !== -1, 'must watch recycleSignal')
  const block = myCzone.slice(idx, myCzone.indexOf('\n})', idx) + 3)
  assert.match(block, /await loadZone\(viewedUsername\.value, \{ keepActiveZone: true \}\)/)
})
