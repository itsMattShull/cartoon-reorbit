<!--
  Lets a member of a prestige cMoon preview the FULL prestige-exclusive rank ladder (the SECOND
  ladder — see CMoonPrestigeRankTier's own schema comment) and each rank's reward options, not
  just the tier(s) currently claimable. Mirrors CMoonRankLadderModal.vue's own "purely a read-only
  view, no request of its own" shape for the universal ladder, fed instead by
  GET /api/cmoon/[id]/prestige-rank-progress. Claiming itself stays in CMoonPrestigeRankClaimModal
  (opened from the "✦ Prestige Rank Rewards" button on CMoonPage.vue) — this modal never lets you
  pick an option, only look at them.
-->
<template>
  <Teleport to="body">
    <div class="cprl-overlay" role="dialog" aria-modal="true" aria-labelledby="cprl-title" @click.self="$emit('close')">
      <div class="cprl-card">
        <div class="cprl-header">
          <h2 id="cprl-title" class="cprl-title">✦ {{ cmoonName }} Prestige Rank Rewards</h2>
          <button ref="closeBtn" type="button" class="cprl-close" aria-label="Close" @click="$emit('close')">✕</button>
        </div>

        <p class="cprl-disclaimer">
          Ranks on this ladder are earned from the same cMoon points as the regular ladder, just
          with its own (typically harsher) thresholds. When you reach a rank, pick <strong>one</strong>
          of its reward options from the "✦ Prestige Rank Rewards" button on this page.
        </p>

        <div v-if="tiers.length" class="cprl-list">
          <div
            v-for="tier in tiers" :key="tier.id"
            class="cprl-tier" :class="{ 'cprl-tier--reached': tier.reached }"
          >
            <div class="cprl-tier-head">
              <span class="cprl-tier-name">{{ tier.name }}</span>
              <span class="cprl-tier-threshold">{{ tier.pointThreshold.toLocaleString() }} pts</span>
              <span class="cprl-tier-status">{{ tierStatusLabel(tier) }}</span>
            </div>
            <template v-if="tier.options.length">
              <p class="cprl-tier-note">Choose 1 of {{ tier.options.length }}:</p>
              <div class="cprl-tier-options">
                <div v-for="opt in tier.options" :key="opt.id" class="cprl-option">
                  <div class="cprl-option-label">{{ opt.label }}</div>
                  <div v-if="optionHasThumbs(opt)" class="cprl-option-thumbs">
                    <img
                      v-for="(c, i) in opt.ctoons.filter(c => c.assetPath)" :key="'c' + i"
                      :src="c.assetPath" class="cprl-option-thumb" :alt="c.name" :title="`${c.name} × ${c.quantity}`"
                    />
                    <img
                      v-for="(a, i) in opt.avatars.filter(a => a.imagePath)" :key="'a' + i"
                      :src="a.imagePath" class="cprl-option-thumb" :alt="a.label" :title="a.label"
                    />
                    <img
                      v-for="(b, i) in opt.backgrounds.filter(b => b.imagePath)" :key="'b' + i"
                      :src="b.imagePath" class="cprl-option-thumb" :alt="b.label" :title="b.label"
                    />
                    <img
                      v-for="(p, i) in opt.packs.filter(p => p.imagePath)" :key="'p' + i"
                      :src="p.imagePath" class="cprl-option-thumb" :alt="p.name" :title="`${p.name} × ${p.quantity}`"
                    />
                  </div>
                  <div class="cprl-option-detail">{{ optionDetail(opt) }}</div>
                </div>
              </div>
            </template>
            <p v-else class="cprl-tier-empty">Milestone — no reward configured yet.</p>
          </div>
        </div>
        <p v-else class="cprl-empty">No prestige ranks are configured for this cMoon yet.</p>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'

const props = defineProps({
  cmoonName: { type: String, default: 'this cMoon' },
  tiers: { type: Array, default: () => [] },
})
const emit = defineEmits(['close'])

const closeBtn = ref(null)

function tierStatusLabel(tier) {
  if (tier.claimed) return '✓ Claimed'
  if (tier.reached) return 'Reached'
  return 'Locked'
}

function optionHasThumbs(opt) {
  return opt.ctoons?.length || opt.avatars?.length || opt.backgrounds?.length || opt.packs?.length
}
function optionDetail(opt) {
  const parts = []
  if (opt.ctoons?.length) parts.push(opt.ctoons.map(c => `${c.name} × ${c.quantity}`).join(', '))
  if (opt.avatars?.length) parts.push(opt.avatars.map(a => a.label).join(', '))
  if (opt.backgrounds?.length) parts.push(`${opt.backgrounds.length} background${opt.backgrounds.length !== 1 ? 's' : ''}`)
  if (opt.packs?.length) parts.push(opt.packs.map(p => `${p.name} pack × ${p.quantity}`).join(', '))
  if (opt.points) parts.push(`${opt.points.toLocaleString()} pts`)
  return parts.join(' + ')
}

function onKeydown(e) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  closeBtn.value?.focus()
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.cprl-overlay {
  position: fixed;
  inset: 0;
  z-index: 9500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  background: rgba(10, 14, 22, 0.82);
  backdrop-filter: blur(2px);
  box-sizing: border-box;
}

.cprl-card {
  width: 100%;
  max-width: 440px;
  max-height: 85vh;
  max-height: 85dvh;
  overflow-y: auto;
  box-sizing: border-box;
  background: linear-gradient(160deg, #140a2e 0%, #0a1830 100%);
  border: 1px solid #8a5cf6;
  border-radius: 14px;
  padding: 16px;
  padding-bottom: max(16px, env(safe-area-inset-bottom));
  color: #fff;
  font-family: 'Nunito', sans-serif;
}

.cprl-header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 8px;
}

.cprl-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 1.15rem;
  font-weight: 800;
  word-break: break-word;
}

.cprl-close {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.85);
  font-size: 1rem;
  cursor: pointer;
}
.cprl-close:hover,
.cprl-close:focus-visible {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
  outline: none;
}

.cprl-disclaimer {
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  font-size: 0.8rem;
  line-height: 1.4;
  color: rgba(255, 255, 255, 0.85);
}
.cprl-disclaimer strong {
  color: #fff;
}

.cprl-empty {
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.65);
}

.cprl-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cprl-tier {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.cprl-tier--reached {
  border-color: #c9a9ff;
  background: rgba(138, 92, 246, 0.14);
}

.cprl-tier-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  row-gap: 2px;
}

.cprl-tier-name {
  font-weight: 800;
  font-size: 0.9rem;
  min-width: 0;
  word-break: break-word;
}

.cprl-tier-threshold {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.65);
}

.cprl-tier-status {
  margin-left: auto;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: rgba(255, 255, 255, 0.5);
}
.cprl-tier--reached .cprl-tier-status {
  color: #c9a9ff;
}

.cprl-tier-note {
  margin: 6px 0 0;
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.55);
}

.cprl-tier-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 6px;
}

.cprl-option {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
}

.cprl-option-label {
  font-weight: 700;
  font-size: 0.8rem;
}

.cprl-option-thumbs {
  display: flex;
  gap: 4px;
  margin: 6px 0;
  flex-wrap: wrap;
}

.cprl-option-thumb {
  width: 32px;
  height: 32px;
  object-fit: contain;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
}

.cprl-option-detail {
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.65);
}

.cprl-tier-empty {
  margin: 8px 0 0;
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.55);
}

@media (min-width: 640px) {
  .cprl-card {
    padding: 24px;
  }
}
</style>
