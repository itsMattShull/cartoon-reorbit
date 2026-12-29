<!--
  Dedicated modal, shown on a prestige cMoon's own page, for a member to pick their reward for
  each prestige-rank tier they've reached but not yet claimed (see CMoonPrestigeRankClaim's own
  schema comment — every tier threshold crossed gets its own row, so more than one can be pending
  at once). Mirrors CMoonPrestigeModal.vue's overlay/modal shell conventions (Teleport, fixed
  overlay, safe-area padding) and the claim-options radiogroup CMoonPage.vue's own universal-
  ladder claim cards already use, just scoped to this SECOND, prestige-exclusive ladder and its
  own claim endpoint (POST /api/cmoon/prestige-rank-claim).
-->
<template>
  <Teleport to="body">
    <div class="cprm-overlay" role="dialog" aria-modal="true" aria-labelledby="cprm-title">
      <div class="cprm-modal" role="document">
        <button type="button" class="cprm-close" aria-label="Close" @click="$emit('close')">✕</button>
        <div class="cprm-header">
          <h2 id="cprm-title" class="cprm-title">✦ Prestige Rank Rewards</h2>
          <p class="cprm-sub">Pick one reward for each prestige rank you've reached.</p>
        </div>

        <div class="cprm-body">
          <div v-if="!pending.length" class="cprm-empty">Nothing to claim right now.</div>
          <div v-for="claim in pending" :key="claim.tierId" class="cprm-claim">
            <h3 class="cprm-claim-title">You reached {{ claim.rankName }}! Choose your reward:</h3>
            <div class="cprm-options" role="radiogroup" :aria-label="`Reward options for ${claim.rankName}`">
              <button
                v-for="opt in claim.options" :key="opt.id"
                type="button"
                class="cprm-option"
                :class="{ 'cprm-option-selected': choices[claim.tierId] === opt.id }"
                role="radio"
                :aria-checked="choices[claim.tierId] === opt.id"
                @click="choices[claim.tierId] = opt.id"
              >
                <div class="cprm-option-body">
                  <div class="cprm-option-label">{{ opt.label }}</div>
                  <div v-if="optionHasThumbs(opt)" class="cprm-option-thumbs">
                    <img
                      v-for="(c, i) in opt.ctoons.filter(c => c.assetPath)" :key="'c' + i"
                      :src="c.assetPath" class="cprm-option-thumb" :alt="c.name" :title="`${c.name} × ${c.quantity}`"
                    />
                    <img
                      v-for="(a, i) in opt.avatars.filter(a => a.imagePath)" :key="'a' + i"
                      :src="a.imagePath" class="cprm-option-thumb" :alt="a.label" :title="a.label"
                    />
                    <img
                      v-for="(b, i) in opt.backgrounds.filter(b => b.imagePath)" :key="'b' + i"
                      :src="b.imagePath" class="cprm-option-thumb" :alt="b.label" :title="b.label"
                    />
                    <img
                      v-for="(p, i) in opt.packs.filter(p => p.imagePath)" :key="'p' + i"
                      :src="p.imagePath" class="cprm-option-thumb" :alt="p.name" :title="`${p.name} × ${p.quantity}`"
                    />
                  </div>
                  <div class="cprm-option-detail">{{ optionDetail(opt) }}</div>
                </div>
                <span class="cprm-option-check" aria-hidden="true">{{ choices[claim.tierId] === opt.id ? '●' : '○' }}</span>
              </button>
            </div>
            <button
              type="button"
              class="cprm-confirm-btn"
              :disabled="!choices[claim.tierId] || claiming[claim.tierId]"
              @click="confirmClaim(claim)"
            >{{ claiming[claim.tierId] ? 'Claiming…' : 'Confirm reward' }}</button>
            <p v-if="errors[claim.tierId]" class="cprm-error">{{ errors[claim.tierId] }}</p>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps({
  claims: { type: Array, required: true },
})
const emit = defineEmits(['close', 'claimed'])

const pending = ref(props.claims.slice())
const choices = reactive({})
const claiming = reactive({})
const errors = reactive({})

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

async function confirmClaim(claim) {
  const optionId = choices[claim.tierId]
  if (!optionId || claiming[claim.tierId]) return
  claiming[claim.tierId] = true
  errors[claim.tierId] = ''
  try {
    const result = await $fetch('/api/cmoon/prestige-rank-claim', { method: 'POST', body: { tierId: claim.tierId, optionId } })
    pending.value = pending.value.filter(c => c.tierId !== claim.tierId)
    emit('claimed', { tierId: claim.tierId, result })
    if (!pending.value.length) emit('close')
  } catch (e) {
    errors[claim.tierId] = e?.data?.statusMessage || 'Unable to claim this reward right now.'
  } finally {
    claiming[claim.tierId] = false
  }
}

onMounted(() => { if (typeof document !== 'undefined') document.documentElement.style.overflow = 'hidden' })
onBeforeUnmount(() => { if (typeof document !== 'undefined') document.documentElement.style.overflow = '' })
</script>

<style scoped>
.cprm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  z-index: 2100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  overscroll-behavior: contain;
}

.cprm-modal {
  width: 100%;
  max-width: 480px;
  max-height: 85vh;
  max-height: 85dvh;
  background: linear-gradient(160deg, #140a2e 0%, #0a1830 100%);
  border: 2px solid #8a5cf6;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-bottom: env(safe-area-inset-bottom);
  color: #fff;
  font-family: 'Nunito', sans-serif;
  position: relative;
}

.cprm-close {
  position: absolute;
  top: 0;
  right: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.7);
  font-size: 1.1rem;
  cursor: pointer;
  z-index: 1;
}
.cprm-close:hover,
.cprm-close:focus-visible {
  color: #fff;
}

.cprm-header {
  padding: 16px 40px 8px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.cprm-title {
  margin: 0 0 4px;
  font-size: 1.05rem;
  font-weight: 800;
}

.cprm-sub {
  margin: 0;
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.65);
}

.cprm-body {
  padding: 12px 16px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.cprm-empty {
  padding: 20px 0;
  font-size: 0.8rem;
  color: rgba(255, 255, 255, 0.6);
  text-align: center;
}

.cprm-claim + .cprm-claim {
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.cprm-claim-title {
  margin: 0 0 8px;
  font-size: 0.9rem;
  font-weight: 700;
}

.cprm-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cprm-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border: 2px solid rgba(255, 255, 255, 0.15);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  color: #fff;
  text-align: left;
  cursor: pointer;
  min-height: 44px;
}

.cprm-option-selected {
  border-color: #c9a9ff;
  background: rgba(138, 92, 246, 0.18);
}

@media (hover: hover) and (pointer: fine) {
  .cprm-option:hover {
    border-color: rgba(201, 169, 255, 0.5);
  }
}

.cprm-option-body {
  flex: 1;
  min-width: 0;
}

.cprm-option-label {
  font-weight: 700;
  font-size: 0.85rem;
}

.cprm-option-thumbs {
  display: flex;
  gap: 4px;
  margin: 6px 0;
  flex-wrap: wrap;
}

.cprm-option-thumb {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
}

.cprm-option-detail {
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.65);
}

.cprm-option-check {
  flex-shrink: 0;
  font-size: 1rem;
}

.cprm-confirm-btn {
  width: 100%;
  min-height: 46px;
  margin-top: 10px;
  border: none;
  border-radius: 8px;
  background: #6c3ce0;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}
.cprm-confirm-btn:disabled {
  background: rgba(255, 255, 255, 0.10);
  color: rgba(255, 255, 255, 0.62);
  cursor: not-allowed;
}

.cprm-error {
  margin: 6px 0 0;
  font-size: 0.72rem;
  color: #ff8a8a;
}
</style>
