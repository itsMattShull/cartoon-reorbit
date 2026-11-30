<template>
  <div class="round-up-issue">
    <template v-if="issue">
      <NuxtLink to="/reorbit-round-up" class="round-up-back">← ReOrbit Round-Up</NuxtLink>
      <h1 class="round-up-issue-title">{{ issue.title }}</h1>
      <p class="round-up-issue-date">{{ formatIssueDate(issue.issueDate) }}</p>

      <div v-for="page in issue.pages" :key="page.id" class="round-up-page">
        <div class="round-up-page-image-wrap">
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
        </div>
        <p v-if="page.caption" class="round-up-page-caption">{{ page.caption }}</p>
      </div>
    </template>

    <template v-else>
      <NuxtLink to="/reorbit-round-up" class="round-up-back">← ReOrbit Round-Up</NuxtLink>
      <h1 class="round-up-issue-title">Issue not found</h1>
      <p class="round-up-error">This issue doesn't exist, or is no longer available.</p>
    </template>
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

.round-up-page-caption {
  margin: 8px 0 0;
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.75);
  text-align: center;
}
</style>
