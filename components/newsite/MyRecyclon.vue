<template>
  <div class="mr">

    <div class="mr-header">Henry Orbit's Recyclon</div>
    <p class="mr-intro">
      Recycle a cToon copy from its info card and it leaves your collection permanently, going to
      the Official account instead of disappearing. Here's what recycling earns you, and your
      full history.
    </p>

    <div v-if="loading" class="mr-status">Loading…</div>
    <div v-else-if="error" class="mr-status mr-status-error">{{ error }}</div>

    <template v-else>
      <div class="mr-stat">
        <span class="mr-stat-value">{{ donationCount }}</span>
        <span class="mr-stat-label">Lifetime recycle{{ donationCount === 1 ? '' : 's' }}</span>
      </div>

      <!-- ── What you get ───────────────────────────────────────── -->
      <div class="mr-section-title">What you get</div>

      <div v-if="perDonationReward" class="mr-flat-reward">
        <span class="mr-reward-swatch" aria-hidden="true">{{ perDonationReward.type === 'CMOON_POINTS' ? '🌙' : '✦' }}</span>
        <span>Every recycle grants <strong>{{ flatRewardLabel }}</strong></span>
      </div>

      <div v-if="milestones.length" class="mr-list">
        <div v-for="m in milestones" :key="m.threshold" class="mr-tier">
          <div class="mr-tier-head">
            <span class="mr-tier-name">Every {{ ordinal(m.threshold) }} recycle</span>
            <span class="mr-tier-status">Earned {{ m.timesReached }} time{{ m.timesReached === 1 ? '' : 's' }}</span>
          </div>
          <div class="mr-tier-rewards">
            <div v-for="(r, i) in m.rewards" :key="i" class="mr-reward-chip">
              <CtoonImage
                v-if="r.rewardType === 'CTOON' && r.ctoon?.assetPath" :ctoon="r.ctoon" :src="r.ctoon.assetPath" :alt="r.ctoon.name"
                class="mr-reward-img" width="32" height="32" loading="lazy" decoding="async"
              />
              <img
                v-else-if="r.rewardType === 'PACK' && r.pack?.imagePath" :src="r.pack.imagePath" :alt="r.pack.name"
                class="mr-reward-img"
              />
              <img
                v-else-if="r.rewardType === 'BACKGROUND' && r.background?.imagePath" :src="r.background.imagePath" :alt="r.background.label"
                class="mr-reward-img"
              />
              <img
                v-else-if="r.rewardType === 'AVATAR' && r.avatar?.imagePath" :src="r.avatar.imagePath" :alt="r.avatar.label"
                class="mr-reward-img"
              />
              <span v-else class="mr-reward-swatch" aria-hidden="true">{{ r.rewardType === 'CMOON_POINTS' ? '🌙' : '✦' }}</span>
              <span class="mr-reward-label">{{ rewardLabel(r) }}</span>
            </div>
          </div>
          <div class="mr-tier-progress">{{ m.progress }}/{{ m.threshold }} toward your next one</div>
        </div>
      </div>
      <p v-else-if="!perDonationReward" class="mr-empty">No Recyclon rewards are configured yet.</p>

      <!-- ── History ─────────────────────────────────────────────── -->
      <div class="mr-section-title">Your recycle history</div>
      <div v-if="!history.length" class="mr-empty">You haven't recycled anything yet.</div>
      <div v-else class="mr-history">
        <div v-for="h in history" :key="h.id" class="mr-history-row">
          <CtoonImage
            v-if="h.ctoon?.assetPath" :ctoon="h.ctoon" :src="h.ctoon.assetPath" :alt="h.ctoon.name"
            class="mr-history-img" width="36" height="36" loading="lazy" decoding="async"
          />
          <div class="mr-history-info">
            <span class="mr-history-name">{{ h.ctoon?.name || 'Unknown cToon' }}</span>
            <span class="mr-history-sub">Mint #{{ h.mintNumber ?? 'N/A' }} · {{ formatDate(h.recycledAt) }}</span>
          </div>
        </div>
      </div>
    </template>

  </div>
</template>

<script setup>
import CtoonImage from '@/components/CtoonImage.vue'
import { ref, computed, onMounted } from 'vue'

const loading = ref(true)
const error = ref('')
const donationCount = ref(0)
const perDonationReward = ref(null)
const milestones = ref([])
const history = ref([])

const flatRewardLabel = computed(() => {
  const r = perDonationReward.value
  if (!r) return ''
  return r.type === 'CMOON_POINTS' ? `${r.amount} cMoon points` : `${r.amount} points`
})

function rewardLabel(r) {
  if (r.rewardType === 'CTOON') return `${r.ctoon?.name || 'Unknown cToon'} x${r.amount || 1}`
  if (r.rewardType === 'PACK') return `${r.pack?.name || 'Unknown pack'} x${r.amount || 1}`
  if (r.rewardType === 'BACKGROUND') return r.background?.label || 'Background'
  if (r.rewardType === 'AVATAR') return r.avatar?.label || 'Avatar'
  if (r.rewardType === 'CMOON_POINTS') return `${r.amount} cMoon points`
  return `${r.amount} points`
}

function ordinal(n) {
  const v = Number(n) || 0
  const mod100 = v % 100
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`
  switch (v % 10) {
    case 1: return `${v}st`
    case 2: return `${v}nd`
    case 3: return `${v}rd`
    default: return `${v}th`
  }
}

function formatDate(value) {
  if (!value) return 'N/A'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return 'N/A'
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

onMounted(async () => {
  try {
    const data = await $fetch('/api/czone/recyclon/status')
    donationCount.value = data?.donationCount || 0
    perDonationReward.value = data?.perDonationReward || null
    milestones.value = data?.milestones || []
    history.value = data?.history || []
  } catch (err) {
    error.value = err?.data?.statusMessage || 'Failed to load your Recyclon status.'
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.mr {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  overflow-y: auto;
  padding: 4px 2px;
  box-sizing: border-box;
  color: #fff;
  font-family: 'Nunito', sans-serif;
}

.mr-header {
  font-size: 1.1rem;
  font-weight: 800;
}

.mr-intro {
  margin: 0;
  font-size: 0.78rem;
  line-height: 1.4;
  color: rgba(255, 255, 255, 0.75);
}

.mr-status {
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.7);
}
.mr-status-error { color: #fca5a5; }

.mr-stat {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
  align-self: flex-start;
}
.mr-stat-value {
  font-size: 1.6rem;
  font-weight: 800;
  line-height: 1;
}
.mr-stat-label {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.6);
  margin-top: 2px;
}

.mr-section-title {
  font-size: 0.85rem;
  font-weight: 800;
  margin-top: 6px;
}

.mr-flat-reward {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
  font-size: 0.8rem;
}

.mr-empty {
  font-size: 0.8rem;
  color: rgba(255, 255, 255, 0.55);
}

.mr-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mr-tier {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.mr-tier-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  row-gap: 2px;
}

.mr-tier-name {
  font-weight: 800;
  font-size: 0.85rem;
  min-width: 0;
  word-break: break-word;
}

.mr-tier-status {
  margin-left: auto;
  font-size: 0.7rem;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.5);
}

.mr-tier-rewards {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

.mr-reward-chip {
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 8px 3px 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
}

.mr-reward-img {
  width: 32px;
  height: 32px;
  object-fit: cover;
  border-radius: 6px;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.1);
}

.mr-reward-swatch {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.1);
  font-size: 1rem;
}

.mr-reward-label {
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.85);
  min-width: 0;
  word-break: break-word;
}

.mr-tier-progress {
  margin-top: 6px;
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.55);
}

.mr-history {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mr-history-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
}

.mr-history-img {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: 6px;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.1);
}

.mr-history-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.mr-history-name {
  font-size: 0.82rem;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mr-history-sub {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.6);
}
</style>
