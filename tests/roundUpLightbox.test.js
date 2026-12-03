// Source-text wiring check for the Round-Up page click-to-enlarge lightbox, same "no live server
// needed" style as tests/roundUpContract.test.js. Pins: each page image is a real clickable
// control (not just a styled div), the lightbox is teleported to <body> so it isn't clipped by
// the page's own scroll container, clicking the backdrop or the close button clears it, and the
// enlarged view carries the same text-box overlays as the inline page (so the admin-positioned
// captions are still visible when zoomed in, not just the bare image).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

test('each Round-Up page image is a clickable control that opens the lightbox', () => {
  const src = read('pages/reorbit-round-up/[slug].vue')
  assert.match(src, /<button[^>]*class="round-up-page-image-wrap round-up-page-image-btn"[^>]*@click="openLightbox\(page\)"/)
})

test('the lightbox is teleported to body and closes on backdrop click or the close button', () => {
  const src = read('pages/reorbit-round-up/[slug].vue')
  assert.match(src, /<Teleport to="body">[\s\S]*?round-up-lightbox[\s\S]*?<\/Teleport>/)
  assert.match(src, /class="round-up-lightbox" @click\.self="closeLightbox"/)
  assert.match(src, /class="round-up-lightbox-close" @click="closeLightbox"/)
})

test('the enlarged view renders the same percentage-positioned text boxes as the inline page', () => {
  const src = read('pages/reorbit-round-up/[slug].vue')
  const lightboxBlock = src.slice(src.indexOf('round-up-lightbox-image-wrap'), src.indexOf('</Teleport>'))
  assert.match(lightboxBlock, /v-for="tb in lightboxPage\.textBoxes"/)
  assert.match(lightboxBlock, /left: tb\.xPercent \+ '%'/)
})

test('openLightbox/closeLightbox toggle a single lightboxPage ref', () => {
  const src = read('pages/reorbit-round-up/[slug].vue')
  assert.match(src, /const lightboxPage = ref\(null\)/)
  assert.match(src, /function openLightbox\(page\) \{ lightboxPage\.value = page \}/)
  assert.match(src, /function closeLightbox\(\) \{ lightboxPage\.value = null \}/)
})
