<!--
  Editor for one CMoonPrestigeRankTier's reward OPTIONS — each option is its own bundle (points +
  any number of cToons/avatars/backgrounds/packs, each with their own quantity where that
  applies). The member picks exactly one option once they reach the tier (see
  server/utils/cmoonPrestigeRankTiers.js's claimCMoonPrestigeRankReward). Mirrors the shape
  server/utils/cmoonPrestigeRankRewardBundle.js validates server-side — this editor only builds
  the payload, all real validation happens there.
-->
<template>
  <div class="prte-root space-y-2">
    <div v-for="(opt, i) in modelValue" :key="opt._key" class="prte-option border rounded p-2 bg-white space-y-1">
      <div class="flex items-center gap-2 flex-wrap">
        <label class="flex items-center gap-1 flex-1 min-w-[140px]">Label
          <input
            :value="opt.label" @input="updateOption(i, { label: $event.target.value })"
            type="text" maxlength="60" class="cm-field flex-1 border rounded px-1" style="font-size:16px"
          />
        </label>
        <label class="flex items-center gap-1">Points
          <input
            :value="opt.points ?? ''" @input="updateOption(i, { points: $event.target.value === '' ? null : Number($event.target.value) })"
            type="number" min="0" inputmode="numeric" placeholder="—" class="cm-field w-24 border rounded px-1" style="font-size:16px"
          />
        </label>
        <button
          type="button" class="cm-tap text-red-600 ml-auto" :disabled="modelValue.length <= 1"
          :title="modelValue.length <= 1 ? 'At least one option is required' : 'Remove option'"
          @click="removeOption(i)"
        >✕ Remove option</button>
      </div>

      <!-- cToons -->
      <div class="flex items-center gap-1 flex-wrap">
        <span class="text-gray-500 w-20 flex-shrink-0">cToons</span>
        <span v-for="(c, ci) in opt.ctoons" :key="c.ctoonId" class="prte-chip">
          {{ c.name || ctoonName(c.ctoonId) }} ×{{ c.quantity }}
          <button type="button" class="prte-chip-x" @click="removeItem(i, 'ctoons', ci)">✕</button>
        </span>
        <select v-model="draftCtoon[i]" class="cm-field border rounded px-1" style="font-size:16px">
          <option value="">Add cToon…</option>
          <option v-for="c in ctoons" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <input v-model.number="draftCtoonQty[i]" type="number" min="1" class="cm-field w-14 border rounded px-1" style="font-size:16px" />
        <button type="button" class="cm-tap text-indigo-600" @click="addCtoon(i)">Add</button>
      </div>

      <!-- Avatars -->
      <div class="flex items-center gap-1 flex-wrap">
        <span class="text-gray-500 w-20 flex-shrink-0">Avatars</span>
        <span v-for="(a, ai) in opt.avatars" :key="a.avatarId" class="prte-chip">
          {{ a.label || avatarLabel(a.avatarId) }}
          <button type="button" class="prte-chip-x" @click="removeItem(i, 'avatars', ai)">✕</button>
        </span>
        <select v-model="draftAvatar[i]" class="cm-field border rounded px-1" style="font-size:16px">
          <option value="">Add avatar…</option>
          <option v-for="av in avatarsCatalog" :key="av.id" :value="av.id">{{ av.label || av.filename }}</option>
        </select>
        <button type="button" class="cm-tap text-indigo-600" @click="addAvatar(i)">Add</button>
      </div>

      <!-- Backgrounds -->
      <div class="flex items-center gap-1 flex-wrap">
        <span class="text-gray-500 w-20 flex-shrink-0">Backgrounds</span>
        <span v-for="(b, bi) in opt.backgrounds" :key="b.backgroundId" class="prte-chip">
          {{ b.label || backgroundLabel(b.backgroundId) }}
          <button type="button" class="prte-chip-x" @click="removeItem(i, 'backgrounds', bi)">✕</button>
        </span>
        <select v-model="draftBackground[i]" class="cm-field border rounded px-1" style="font-size:16px">
          <option value="">Add background…</option>
          <option v-for="bg in backgrounds" :key="bg.id" :value="bg.id">{{ bg.label || bg.filename }}</option>
        </select>
        <button type="button" class="cm-tap text-indigo-600" @click="addBackground(i)">Add</button>
      </div>

      <!-- Packs -->
      <div class="flex items-center gap-1 flex-wrap">
        <span class="text-gray-500 w-20 flex-shrink-0">Packs</span>
        <span v-for="(p, pi) in opt.packs" :key="p.packId" class="prte-chip">
          {{ p.name || packName(p.packId) }} ×{{ p.quantity }}
          <button type="button" class="prte-chip-x" @click="removeItem(i, 'packs', pi)">✕</button>
        </span>
        <select v-model="draftPack[i]" class="cm-field border rounded px-1" style="font-size:16px">
          <option value="">Add pack…</option>
          <option v-for="p in packsCatalog" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <input v-model.number="draftPackQty[i]" type="number" min="1" class="cm-field w-14 border rounded px-1" style="font-size:16px" />
        <button type="button" class="cm-tap text-indigo-600" @click="addPack(i)">Add</button>
      </div>
      <p v-if="optionIsEmpty(opt)" class="text-[11px] text-red-600">This option grants nothing yet — add at least one reward.</p>
    </div>

    <button
      type="button" class="cm-tap px-3 text-[11px] font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
      :disabled="modelValue.length >= MAX_OPTIONS"
      @click="addOption"
    >+ Add option{{ modelValue.length >= MAX_OPTIONS ? ` (max ${MAX_OPTIONS})` : '' }}</button>
  </div>
</template>

<script setup>
import { reactive } from 'vue'

const MAX_OPTIONS = 6

const props = defineProps({
  modelValue: { type: Array, required: true },
  ctoons: { type: Array, default: () => [] },
  avatarsCatalog: { type: Array, default: () => [] },
  backgrounds: { type: Array, default: () => [] },
  packsCatalog: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:modelValue'])

// Keyed by index — only used as `:key` scratch state for the "add" pickers below, never sent to
// the server (the server only ever sees each option's ctoons/avatars/backgrounds/packs arrays).
const draftCtoon = reactive({})
const draftCtoonQty = reactive({})
const draftAvatar = reactive({})
const draftBackground = reactive({})
const draftPack = reactive({})
const draftPackQty = reactive({})

function ctoonName(id) { return props.ctoons.find(c => c.id === id)?.name || 'Unknown cToon' }
function avatarLabel(id) { return props.avatarsCatalog.find(a => a.id === id)?.label || 'Unknown avatar' }
function backgroundLabel(id) { return props.backgrounds.find(b => b.id === id)?.label || 'Unknown background' }
function packName(id) { return props.packsCatalog.find(p => p.id === id)?.name || 'Unknown pack' }

function optionIsEmpty(opt) {
  return opt.points == null && !opt.ctoons.length && !opt.avatars.length && !opt.backgrounds.length && !opt.packs.length
}

function emitUpdate(next) {
  emit('update:modelValue', next)
}

function updateOption(i, patch) {
  const next = props.modelValue.slice()
  next[i] = { ...next[i], ...patch }
  emitUpdate(next)
}

function addOption() {
  if (props.modelValue.length >= MAX_OPTIONS) return
  emitUpdate([
    ...props.modelValue,
    { _key: `new-${Date.now()}-${Math.random()}`, label: '', points: null, ctoons: [], avatars: [], backgrounds: [], packs: [] },
  ])
}
function removeOption(i) {
  if (props.modelValue.length <= 1) return
  const next = props.modelValue.slice()
  next.splice(i, 1)
  emitUpdate(next)
}
function removeItem(i, field, itemIndex) {
  const next = props.modelValue.slice()
  const list = next[i][field].slice()
  list.splice(itemIndex, 1)
  next[i] = { ...next[i], [field]: list }
  emitUpdate(next)
}

function addCtoon(i) {
  const ctoonId = draftCtoon[i]
  if (!ctoonId) return
  const qty = Math.max(1, Math.trunc(Number(draftCtoonQty[i] || 1)))
  const next = props.modelValue.slice()
  const existing = next[i].ctoons.filter(c => c.ctoonId !== ctoonId)
  next[i] = { ...next[i], ctoons: [...existing, { ctoonId, quantity: qty, name: ctoonName(ctoonId) }] }
  emitUpdate(next)
  draftCtoon[i] = ''
  draftCtoonQty[i] = 1
}
function addAvatar(i) {
  const avatarId = draftAvatar[i]
  if (!avatarId) return
  const next = props.modelValue.slice()
  if (next[i].avatars.some(a => a.avatarId === avatarId)) { draftAvatar[i] = ''; return }
  next[i] = { ...next[i], avatars: [...next[i].avatars, { avatarId, label: avatarLabel(avatarId) }] }
  emitUpdate(next)
  draftAvatar[i] = ''
}
function addBackground(i) {
  const backgroundId = draftBackground[i]
  if (!backgroundId) return
  const next = props.modelValue.slice()
  if (next[i].backgrounds.some(b => b.backgroundId === backgroundId)) { draftBackground[i] = ''; return }
  next[i] = { ...next[i], backgrounds: [...next[i].backgrounds, { backgroundId, label: backgroundLabel(backgroundId) }] }
  emitUpdate(next)
  draftBackground[i] = ''
}
function addPack(i) {
  const packId = draftPack[i]
  if (!packId) return
  const qty = Math.max(1, Math.trunc(Number(draftPackQty[i] || 1)))
  const next = props.modelValue.slice()
  const existing = next[i].packs.filter(p => p.packId !== packId)
  next[i] = { ...next[i], packs: [...existing, { packId, quantity: qty, name: packName(packId) }] }
  emitUpdate(next)
  draftPack[i] = ''
  draftPackQty[i] = 1
}
</script>

<style scoped>
.prte-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: #eef2ff;
  color: #3730a3;
  border-radius: 9999px;
  padding: 1px 8px;
  font-size: 11px;
}
.prte-chip-x {
  color: #b91c1c;
  font-size: 10px;
  line-height: 1;
}
</style>
