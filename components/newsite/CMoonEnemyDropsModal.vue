<template>
  <div class="cedm-overlay" @click.self="$emit('close')">
    <div class="cedm-modal" role="dialog" aria-modal="true" aria-labelledby="cedm-title">
      <button type="button" class="cedm-close" aria-label="Close" @click="$emit('close')">✕</button>

      <div v-if="loading" class="cedm-loading">Loading…</div>
      <p v-else-if="error" class="cedm-error">{{ error }}</p>

      <template v-else-if="data">
        <div class="cedm-header">
          <div class="cedm-portrait">
            <img v-if="data.imagePath" :src="data.imagePath" alt="" />
          </div>
          <h3 id="cedm-title" class="cedm-name">{{ data.name }}</h3>
        </div>

        <p class="cedm-points">+{{ data.cMoonPointsReward }} cMoon points on every win</p>

        <h4 class="cedm-section-title">Possible Win Drops</h4>
        <ul v-if="data.winRewards.length" class="cedm-list">
          <li v-for="r in data.winRewards" :key="r.id" class="cedm-row">
            <img v-if="r.imagePath" :src="r.imagePath" alt="" class="cedm-row-art" />
            <span class="cedm-row-label">{{ rewardLabel(r) }}</span>
            <span class="cedm-row-chance">{{ r.dropChancePercent }}%</span>
          </li>
        </ul>
        <p v-else class="cedm-empty">No win drops configured yet — a win still awards the cMoon points above.</p>

        <h4 class="cedm-section-title">Possible Capture Drops</h4>
        <p class="cedm-capture-note">Rolled instead of win drops when you catch this enemy with a "Throw Pokeball" special attack.</p>
        <ul v-if="data.captureRewards.length" class="cedm-list">
          <li v-for="r in data.captureRewards" :key="r.id" class="cedm-row">
            <img v-if="r.imagePath" :src="r.imagePath" alt="" class="cedm-row-art" />
            <span class="cedm-row-label">{{ rewardLabel(r) }}</span>
            <span class="cedm-row-chance">{{ r.dropChancePercent }}%</span>
          </li>
        </ul>
        <p v-else class="cedm-empty">No capture drops configured yet.</p>
      </template>
    </div>
  </div>
</template>

<script setup>
// Read-only "what can this enemy drop" modal for the player-facing roster page
// (pages/cmoon-enemies.vue) — fetches server/api/cmoon/enemies/[id]/drops.get.js itself (given
// just the member id) so the page doesn't need to know anything about reward rows at all.
import { ref, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps({
  memberId: { type: String, required: true },
})
const emit = defineEmits(['close'])

const loading = ref(true)
const error = ref('')
const data = ref(null)

function onKeydown(e) {
  if (e.key === 'Escape') emit('close')
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  try {
    data.value = await $fetch(`/api/cmoon/enemies/${props.memberId}/drops`)
  } catch (e) {
    error.value = e?.data?.statusMessage || 'Could not load drop info right now.'
  } finally {
    loading.value = false
  }
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

// Same label convention as the admin reward editor (components/newsite/CMoonEnemyRewardEditor.vue's
// own rewardLabel) — kept independent since this reads a differently-shaped (name/imagePath
// already resolved server-side) response, not the admin include's raw ctoon/avatar/background/pack
// objects.
function rewardLabel(r) {
  if (r.rewardType === 'POINTS') return `${r.quantity} points`
  const base = r.name || 'Unknown prize'
  return (r.rewardType === 'CTOON' || r.rewardType === 'PACK') ? `${base} ×${r.quantity}` : base
}
</script>

<style scoped>
.cedm-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: rgba(0, 20, 50, 0.75);
}
.cedm-modal {
  position: relative;
  width: 100%;
  max-width: 380px;
  max-height: 86vh;
  overflow-y: auto;
  background: #0d2a4d;
  color: #fff;
  border: 2px solid var(--OrbitDarkBlue);
  border-radius: 8px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4);
  padding: 16px;
  box-sizing: border-box;
}
.cedm-close {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  border: none;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.cedm-loading, .cedm-error { text-align: center; font-size: 0.85rem; padding: 20px 0; }
.cedm-error { color: #fca5a5; }

.cedm-header { display: flex; align-items: center; gap: 10px; margin: 4px 36px 10px 0; }
.cedm-portrait {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.3);
  flex-shrink: 0;
}
.cedm-portrait img { width: 100%; height: 100%; object-fit: contain; }
.cedm-name { font-size: 1.05rem; font-weight: 800; margin: 0; }

.cedm-points { font-size: 0.78rem; color: #4ade80; font-weight: 600; margin: 0 0 14px; }

.cedm-section-title { font-size: 0.8rem; font-weight: 700; margin: 14px 0 4px; }
.cedm-capture-note { font-size: 0.68rem; color: rgba(255, 255, 255, 0.5); font-style: italic; margin: 0 0 6px; }
.cedm-empty { font-size: 0.75rem; color: rgba(255, 255, 255, 0.55); margin: 0; }

.cedm-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.cedm-row {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 6px;
  padding: 5px 8px;
  font-size: 0.75rem;
}
.cedm-row-art { width: 24px; height: 24px; object-fit: contain; border-radius: 4px; flex-shrink: 0; background: rgba(0, 0, 0, 0.25); }
.cedm-row-label { flex: 1; min-width: 0; word-break: break-word; }
.cedm-row-chance { font-weight: 700; color: #fbbf24; flex-shrink: 0; }
</style>
