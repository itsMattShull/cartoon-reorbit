<template>
  <div class="round-up-issue">
    <template v-if="issue">
      <NuxtLink to="/reorbit-round-up" class="round-up-back">← ReOrbit Round-Up</NuxtLink>
      <h1 class="round-up-issue-title">{{ issue.title }}</h1>
      <p class="round-up-issue-date">{{ formatIssueDate(issue.issueDate) }}</p>

      <div v-for="page in issue.pages" :key="page.id" class="round-up-page">
        <button
          type="button" class="round-up-page-image-wrap round-up-page-image-btn"
          @click="openLightbox(page)" :aria-label="`Enlarge page ${page.caption || ''}`.trim()"
        >
          <img :src="page.imagePath" alt="" class="round-up-page-image" loading="lazy" />
          <div
            v-for="tb in page.textBoxes" :key="tb.id"
            class="round-up-text-box"
            :style="{
              left: tb.xPercent + '%',
              top: tb.yPercent + '%',
              width: tb.widthPercent + '%',
              height: tb.heightPercent + '%',
              fontSize: tb.fontSizePx + 'px',
              color: tb.color,
            }"
          >{{ tb.text }}</div>
        </button>
        <p v-if="page.caption" class="round-up-page-caption">{{ page.caption }}</p>
      </div>
    </template>

    <template v-else>
      <NuxtLink to="/reorbit-round-up" class="round-up-back">← ReOrbit Round-Up</NuxtLink>
      <h1 class="round-up-issue-title">Issue not found</h1>
      <p class="round-up-error">This issue doesn't exist, or is no longer available.</p>
    </template>

    <!-- ── Enlarged page lightbox — same pattern as CzoneContest.vue's image lightbox ── -->
    <Teleport to="body">
      <div v-if="lightboxPage" class="round-up-lightbox" @click.self="closeLightbox">
        <button class="round-up-lightbox-close" @click="closeLightbox" aria-label="Close">✕</button>
        <div class="round-up-lightbox-image-wrap" @click.stop>
          <img :src="lightboxPage.imagePath" alt="" class="round-up-lightbox-image" />
          <div
            v-for="tb in lightboxPage.textBoxes" :key="tb.id"
            class="round-up-text-box"
            :style="{
              left: tb.xPercent + '%',
              top: tb.yPercent + '%',
              width: tb.widthPercent + '%',
              height: tb.heightPercent + '%',
              fontSize: tb.fontSizePx + 'px',
              color: tb.color,
            }"
          >{{ tb.text }}</div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
const route = useRoute()

definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  showAdbar: true,
  showNav: true,
  title: 'ReOrbit Round-Up',
  mainContentScrollY: true,
})

const { clearSidebarMiddle } = useNewsiteLayout()
clearSidebarMiddle()
useHead({ htmlAttrs: { class: 'newsite-round-up' } })

const slug = computed(() => {
  const raw = route.params.slug
  return typeof raw === 'string' ? raw : (Array.isArray(raw) ? raw[0] : '')
})

const { data } = await useFetch(() => `/api/reorbit-round-up/${slug.value}`, {
  watch: [slug],
  // A missing/inactive issue is an expected 404, not an error to surface in the console — handled
  // below by falling back to the "not found" template branch, same as pages/encyclopedia/[slug].vue.
  onResponseError: () => {},
})
const issue = computed(() => data.value || null)

useHead({ title: computed(() => issue.value ? `${issue.value.title} | ReOrbit Round-Up | Cartoon ReOrbit` : 'ReOrbit Round-Up | Cartoon ReOrbit') })

function formatIssueDate(d) {
  return new Date(d).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

// ── Enlarged page lightbox — same pattern as CzoneContest.vue's image lightbox ──
const lightboxPage = ref(null)
function openLightbox(page) { lightboxPage.value = page }
function closeLightbox() { lightboxPage.value = null }
</script>

<style>
html.newsite-round-up {
  min-height: 100vh;
  background: linear-gradient(
    to bottom,
    #1a0f2e 0px,
    #1a0f2e 65px,
    #3b2250 115px,
    #2a1b3d 100%
  ) no-repeat fixed !important;
}

html.newsite-round-up body {
  background: transparent !important;
  min-height: 100vh;
}
</style>

<style scoped>
.round-up-issue {
  width: 100%;
  max-width: var(--main-content-width, 800px);
  min-width: 0;
  margin: 0 auto;
  padding: 16px;
  box-sizing: border-box;
  color: #fff;
}

.round-up-back {
  display: inline-block;
  font-size: 0.8rem;
  color: #f0b94d;
  text-decoration: none;
  margin-bottom: 8px;
}
.round-up-back:hover { text-decoration: underline; }

.round-up-issue-title {
  font-size: 1.6rem;
  font-weight: 800;
  margin: 0 0 4px;
}

.round-up-issue-date {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.55);
  margin: 0 0 16px;
}

.round-up-error {
  color: rgba(255, 255, 255, 0.65);
  font-size: 0.9rem;
}

.round-up-page {
  margin-bottom: 20px;
}
.round-up-page:last-child {
  margin-bottom: 0;
}

/* Free-form, not a banner: any image, any aspect ratio, shown at full page width — "take up the
   entire page" per this feature's own brief, unlike Lore's hero (capped at max-height: 480px). The
   wrapper's box exactly matches the rendered image (no object-fit, no letterboxing), so the text
   boxes' percentage coordinates always land in the same place the admin editor positioned them. */
.round-up-page-image-wrap {
  position: relative;
  width: 100%;
}
/* A <button> rather than a <div> so the page is clickable-to-enlarge, with every default button
   chrome (border, background, padding, text alignment) stripped back to how the plain div
   rendered before. */
.round-up-page-image-btn {
  display: block;
  border: 0;
  background: none;
  padding: 0;
  margin: 0;
  text-align: left;
  font: inherit;
  cursor: zoom-in;
}
.round-up-page-image {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 6px;
}

.round-up-text-box {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-weight: 700;
  line-height: 1.15;
  word-break: break-word;
  overflow: hidden;
  pointer-events: none;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
}

/* ── Enlarged page lightbox ── */
.round-up-lightbox {
  position: fixed; inset: 0;
  background: rgba(0, 0, 0, 0.85);
  z-index: 1100;
  display: flex; align-items: center; justify-content: center;
  padding: 24px;
}
/* inline-block so this box shrinks to exactly the rendered image's size (same reasoning as
   .round-up-page-image-wrap's own comment) — the text boxes' percentage coordinates only land
   in the right place when the wrap's box is the image's actual box, not the full viewport. */
.round-up-lightbox-image-wrap {
  position: relative;
  display: inline-block;
  max-width: 100%;
  max-height: 100%;
}
.round-up-lightbox-image {
  display: block;
  max-width: 100%;
  max-height: calc(100vh - 48px);
  width: auto;
  height: auto;
  border-radius: 6px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
}
.round-up-lightbox-close {
  position: fixed;
  top: 12px; right: 16px;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.25);
  color: #fff;
  font-size: 1.1rem;
  width: 36px; height: 36px;
  border-radius: 50%;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  line-height: 1;
}
.round-up-lightbox-close:hover { background: rgba(255, 255, 255, 0.22); }
@media (max-width: 600px) {
  .round-up-lightbox { padding: 12px; }
  .round-up-lightbox-close { top: 8px; right: 8px; width: 32px; height: 32px; font-size: 1rem; }
}

.round-up-page-caption {
  margin: 8px 0 0;
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.75);
  text-align: center;
}
</style>
