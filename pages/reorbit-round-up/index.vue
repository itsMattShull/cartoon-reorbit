<template>
  <div class="round-up">
    <h1 class="round-up-title">ReOrbit Round-Up</h1>
    <p class="round-up-subtitle">The monthly Cartoon ReOrbit newsletter.</p>

    <p v-if="loadError" class="round-up-error">{{ loadError }}</p>

    <div v-else-if="issues.length" class="round-up-grid">
      <NuxtLink v-for="i in issues" :key="i.slug" :to="`/reorbit-round-up/${i.slug}`" class="round-up-card">
        <div class="round-up-card-thumb">
          <img v-if="i.coverImagePath" :src="i.coverImagePath" alt="" loading="lazy" />
        </div>
        <span class="round-up-card-date">{{ formatIssueDate(i.issueDate) }}</span>
        <span class="round-up-card-title">{{ i.title }}</span>
      </NuxtLink>
    </div>

    <p v-else-if="!loading" class="round-up-empty">No issues yet — check back soon.</p>
  </div>
</template>

<script setup>
definePageMeta({
  layout: 'newsite-template',
  middleware: 'newsite',
  showAdbar: true,
  showNav: true,
  title: 'ReOrbit Round-Up',
  description: 'The monthly Cartoon ReOrbit newsletter — ReOrbit Round-Up.',
  // Same reasoning as pages/encyclopedia/index.vue — a growing issue grid can exceed the fixed-
  // chrome .main-content box's default height.
  mainContentScrollY: true,
})

const { clearSidebarMiddle } = useNewsiteLayout()
clearSidebarMiddle()
useHead({ htmlAttrs: { class: 'newsite-round-up' } })

const issues = ref([])
const loading = ref(true)
const loadError = ref('')

function formatIssueDate(d) {
  return new Date(d).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

const { data, error } = await useFetch('/api/reorbit-round-up/issues')
if (error.value) {
  loadError.value = 'Could not load the Round-Up right now.'
} else {
  issues.value = data.value?.issues || []
}
loading.value = false
</script>

<style>
/* Deliberately distinct from html.newsite-encyclopedia's navy gradient (Lore/Tutorial) — a warm
   amber-to-dark-purple "newsletter" palette, per this feature's own "designed slightly
   differently" brief, while staying dark enough that the same light-text content styling below
   still reads clearly against it. */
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
.round-up {
  width: 100%;
  max-width: var(--main-content-width, 800px);
  min-width: 0;
  margin: 0 auto;
  padding: 16px;
  box-sizing: border-box;
  color: #fff;
}

.round-up-title {
  font-size: 1.6rem;
  font-weight: 800;
  margin: 0 0 4px;
}

.round-up-subtitle {
  font-size: 0.9rem;
  color: rgba(255, 255, 255, 0.65);
  margin: 0 0 20px;
}

.round-up-error,
.round-up-empty {
  color: rgba(255, 255, 255, 0.65);
  font-size: 0.9rem;
}

.round-up-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
}

.round-up-card {
  display: flex;
  flex-direction: column;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 10px;
  overflow: hidden;
  text-decoration: none;
  color: #fff;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.round-up-card:hover,
.round-up-card:focus {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.3);
}
.round-up-card-thumb {
  width: 100%;
  aspect-ratio: 4 / 3;
  background: rgba(0, 0, 0, 0.25);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.round-up-card-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.round-up-card-date {
  padding: 8px 10px 0;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #f0b94d;
}
.round-up-card-title {
  padding: 2px 10px 8px;
  font-size: 0.85rem;
  font-weight: 600;
}
</style>
