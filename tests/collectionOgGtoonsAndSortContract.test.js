// Source-text regression tests for the My Collection feature additions: an "OG gToons" tab
// (partitioned from "cToons" by Ctoon.isOgGtoon), a "Release Date" sort option on both My
// Collection and every Auction House tab, and two new collection filter toggles ("Hide locked
// cToons" / "Recycle-eligible only"). Behavior with real data is covered by
// tests/collectionsCanRecycleAndOgGtoon.db.test.js; this file is the "did every wiring point get
// touched" check — the kind of thing a partial refactor silently drops one of.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

test('MyCollection.vue: OG gToons tab partitions by isOgGtoon and cycles through all 3 tabs', () => {
  const src = read('components/newsite/MyCollection.vue')
  assert.match(src, /OG gToons</)
  assert.match(src, /TAB_ORDER\s*=\s*\[\s*'ctoons',\s*'og',\s*'packs'\s*\]/)
  assert.match(src, /tab\.value === 'og' \? c\.isOgGtoon : !c\.isOgGtoon/)
})

test('MyCollection.vue: hideLocked + recycleEligibleOnly filter branches and releaseDate sort', () => {
  const src = read('components/newsite/MyCollection.vue')
  assert.match(src, /f\.hideLocked[\s\S]{0,40}filter\(c => !c\.isLocked\)/)
  assert.match(src, /f\.recycleEligibleOnly[\s\S]{0,40}filter\(c => c\.canRecycle\)/)
  assert.match(src, /f\.sortField === 'releaseDate'/)
})

test('CtoonFilter.vue: new props + checkboxes for hide-locked and recycle-eligible-only exist and are gated', () => {
  const src = read('components/newsite/CtoonFilter.vue')
  assert.match(src, /showHideLocked:\s*\{\s*type:\s*Boolean/)
  assert.match(src, /showRecycleEligibleOnly:\s*\{\s*type:\s*Boolean/)
  assert.match(src, /v-if="showHideLocked"/)
  assert.match(src, /v-if="showRecycleEligibleOnly"/)
  assert.match(src, /filter\.hideLocked/)
  assert.match(src, /filter\.recycleEligibleOnly/)
})

test('useNewSiteCtoonFilter.js: new filter keys default to off', () => {
  const src = read('composables/useNewSiteCtoonFilter.js')
  assert.match(src, /hideLocked:\s*false/)
  assert.match(src, /recycleEligibleOnly:\s*false/)
})

test('MyCollectionSidebar.vue: wires the new toggles and the Release Date sort option', () => {
  const src = read('components/newsite/MyCollectionSidebar.vue')
  assert.match(src, /show-hide-locked="true"/)
  assert.match(src, /show-recycle-eligible-only="true"/)
  assert.match(src, /value:\s*'releaseDate'/)
})

test('server/api/collections.get.js: canRecycle uses the same composite definition as the info card', () => {
  const src = read('server/api/collections.get.js')
  assert.match(src, /isRecycleEligible/)
  assert.match(src, /circulationFloor/)
  assert.match(src, /canRecycle\s*=\s*!uc\.burnedAt && !isLocked && isRecycleEligible/)
})

test('Auction House: Release Date sort option exists in the shared sidebar', () => {
  const src = read('components/newsite/AuctionHouseSidebar.vue')
  assert.match(src, /value:\s*'releaseDateOldest'/)
  assert.match(src, /value:\s*'releaseDateNewest'/)
})

test('Auction House: every tab\'s data source carries releaseDate and sorts by it', () => {
  // "current" tab: fetched client-side, sorted client-side.
  const ah = read('components/newsite/AuctionHouse.vue')
  assert.match(ah, /case 'releaseDateOldest':/)
  assert.match(ah, /case 'releaseDateNewest':/)

  const current = read('server/api/auctions.get.js')
  assert.match(current, /releaseDate:\s*true/)
  assert.match(current, /releaseDate:\s*a\.userCtoon\?\.ctoon\?\.releaseDate/)

  // "mine", "mybids", "all" tabs: sorted server-side.
  for (const [file, expectCase] of [
    ['server/api/my-auctions.get.js', /case 'releaseDateOldest':/],
    ['server/api/auction/mybids.get.js', /case 'releaseDateOldest':/],
    ['server/api/auctions/all.get.js', /case 'releaseDateOldest':/],
  ]) {
    const src = read(file)
    assert.match(src, /releaseDate:\s*true|releaseDate:\s*a\.userCtoon\?\.ctoon\?\.releaseDate|releaseDate: true/, file)
    assert.match(src, expectCase, file)
    assert.match(src, /releaseDate:\s*a\.(userCtoon\?\.ctoon\?\.releaseDate|releaseDate)/, file)
  }

  // auction/mybids.get.js validates sort against an explicit allow-list — the two new values
  // must be on it or the shared dropdown's choice silently falls back to the default sort.
  const mybids = read('server/api/auction/mybids.get.js')
  assert.match(mybids, /validSorts\s*=\s*\[[^\]]*'releaseDateOldest'[^\]]*'releaseDateNewest'/)
})

test('Hide duplicates: filter key, checkbox, sidebar wiring and earliest-mint branch', () => {
  assert.match(read('composables/useNewSiteCtoonFilter.js'), /hideDuplicates:\s*false/)
  const cf = read('components/newsite/CtoonFilter.vue')
  assert.match(cf, /showHideDuplicates:\s*\{\s*type:\s*Boolean/)
  assert.match(cf, /v-model="filter\.hideDuplicates"/)
  assert.match(read('components/newsite/MyCollectionSidebar.vue'), /show-hide-duplicates="true"/)
  assert.match(read('components/newsite/MyCollection.vue'), /f\.hideDuplicates[\s\S]{0,60}earliestIds\.value\.has\(c\.id\)/)
})
