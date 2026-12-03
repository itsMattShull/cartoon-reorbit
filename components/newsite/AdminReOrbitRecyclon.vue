<template>
  <div class="admin-reorbit-recyclon bg-gray-50 text-xs">
    <div class="px-2 py-2 space-y-4">
      <div class="flex items-center justify-between flex-wrap gap-2">
        <h1 class="text-base font-semibold">Manage Henry Orbit's Recyclon</h1>
      </div>
      <p class="text-gray-500">
        Players can "recycle" an owned copy of any cToon with more than 500 copies still in
        circulation to the ReOrbit Recyclon system account (recycling always stops once
        circulation would reach exactly 500 — not configurable). Recycled copies are displayed on
        the Recyclon's own cZone at a random position until a visitor clicks Empty, which clears
        the display (the copies stay owned by the Recyclon account either way).
      </p>

      <p v-if="loadError" class="text-red-600">{{ loadError }}</p>

      <!-- ── Settings ───────────────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Settings</h2>

        <div class="flex gap-2 flex-wrap items-end">
          <div class="w-40 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Per-donation reward</label>
            <select v-model="settings.perDonationRewardType" class="w-full border rounded px-2 py-1">
              <option value="NONE">None</option>
              <option value="POINTS">Points</option>
              <option value="CMOON_POINTS">cMoon points</option>
            </select>
          </div>
          <div v-if="settings.perDonationRewardType !== 'NONE'" class="w-28 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Amount</label>
            <input v-model.number="settings.perDonationRewardAmount" type="number" min="1" max="100000" class="w-full border rounded px-2 py-1" />
          </div>
          <div class="w-36 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Empty cooldown (sec)</label>
            <input v-model.number="settings.emptyCooldownSeconds" type="number" min="0" max="86400" class="w-full border rounded px-2 py-1" />
          </div>
        </div>
        <p class="text-[11px] text-gray-500">
          The per-donation reward grants every single time a player recycles a cToon (separate
          from the milestone rewards below). The empty cooldown limits how often any one player
          can clear the Recyclon's cZone display.
        </p>

        <p v-if="settingsError" class="text-red-600">{{ settingsError }}</p>
        <button
          type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          :disabled="savingSettings" @click="saveSettings"
        >{{ savingSettings ? 'Saving…' : 'Save settings' }}</button>
      </div>

      <!-- ── Recycle sound ──────────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Recycle sound effect</h2>
        <p class="text-[11px] text-gray-500">Plays for whichever player just recycled a cToon.</p>
        <div class="flex items-center gap-2 flex-wrap">
          <audio v-if="recycleSound.savedPath" :src="recycleSound.savedPath" controls class="h-8 flex-shrink-0" style="max-width: 220px;" />
          <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No sound set</span>
          <button
            v-if="recycleSound.savedPath" type="button" class="text-red-600 hover:underline text-[11px]"
            @click="removeRecycleSound"
          >Remove</button>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="text-[11px]" @change="onRecycleSoundFile" />
          <button
            type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="!recycleSound.pendingFile || recycleSound.uploading" @click="uploadRecycleSound"
          >{{ recycleSound.uploading ? 'Uploading…' : 'Upload' }}</button>
        </div>
        <p v-if="recycleSound.error" class="text-red-600">{{ recycleSound.error }}</p>
      </div>

      <!-- ── cZone background ──────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">cZone background</h2>
        <div class="flex gap-2 flex-wrap items-end">
          <div class="w-48 flex-shrink-0">
            <select v-model="selectedBackgroundId" class="w-full border rounded px-2 py-1">
              <option value="">Select a background…</option>
              <option v-for="b in backgroundsCatalog" :key="b.id" :value="b.id">{{ b.label || b.id }}</option>
            </select>
          </div>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="!selectedBackgroundId || savingBackground" @click="saveBackground"
          >{{ savingBackground ? 'Saving…' : 'Set background' }}</button>
        </div>
        <img v-if="currentBackground" :src="currentBackground" class="mt-1 border rounded max-w-[200px]" alt="Current Recyclon cZone background" />
        <p v-if="backgroundError" class="text-red-600">{{ backgroundError }}</p>

        <div class="border-t pt-2 mt-2 space-y-2">
          <p class="text-[11px] font-medium">Or upload a new background</p>
          <div class="flex gap-2 flex-wrap items-end">
            <input type="file" accept="image/png,image/jpeg,image/gif" class="text-[11px]" @change="onNewBackgroundFile" />
            <div class="w-40 flex-shrink-0">
              <label class="block text-[11px] font-medium mb-1">Label (optional)</label>
              <input v-model="newBackground.label" type="text" class="w-full border rounded px-2 py-1" />
            </div>
            <div class="w-32 flex-shrink-0">
              <label class="block text-[11px] font-medium mb-1">Visibility</label>
              <select v-model="newBackground.visibility" class="w-full border rounded px-2 py-1">
                <option value="public">Public</option>
                <option value="code-only">Code only</option>
              </select>
            </div>
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="!newBackground.pendingFile || newBackground.uploading" @click="uploadAndSetBackground"
            >{{ newBackground.uploading ? 'Uploading…' : 'Upload & set background' }}</button>
          </div>
          <p class="text-[10px] text-gray-500">Must be exactly 510×344, 512×346, or 800×600 PNG/JPEG/GIF — same requirement as every other game background.</p>
          <p v-if="newBackground.error" class="text-red-600">{{ newBackground.error }}</p>
        </div>
      </div>

      <!-- ── Account avatar ─────────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Account avatar</h2>
        <div class="flex gap-2 flex-wrap items-end">
          <div class="w-48 flex-shrink-0">
            <select v-model="selectedAvatar" class="w-full border rounded px-2 py-1">
              <option value="">Select an avatar…</option>
              <option v-for="a in avatarFileCatalog" :key="a" :value="a">{{ a }}</option>
            </select>
          </div>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="!selectedAvatar || savingAvatar" @click="saveAvatar"
          >{{ savingAvatar ? 'Saving…' : 'Set avatar' }}</button>
        </div>
        <img v-if="currentAvatar" :src="`/avatars/${currentAvatar}`" class="mt-1 border rounded max-w-[100px]" alt="Current Recyclon account avatar" />
        <p v-if="avatarError" class="text-red-600">{{ avatarError }}</p>
      </div>

      <!-- ── Donation milestone rewards ───────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Donation milestone rewards</h2>
        <p class="text-gray-500">
          Each configured threshold refires every multiple of itself — e.g. a threshold of 25
          grants at 25, 50, 75… lifetime donations, independently of every other threshold
          configured.
        </p>

        <div v-if="rewardsByThreshold.length" class="space-y-2">
          <div v-for="group in rewardsByThreshold" :key="group.threshold" class="border rounded p-2 space-y-1">
            <p class="font-semibold text-[11px]">Every {{ group.threshold }} donations</p>
            <div v-for="r in group.rewards" :key="r.id" class="flex items-center gap-2 text-[11px] bg-gray-50 rounded px-2 py-1">
              <span class="flex-1 min-w-0 break-words">{{ rewardLabel(r) }}</span>
              <button type="button" class="text-red-600 hover:underline flex-shrink-0" :disabled="deletingRewardId === r.id" @click="removeReward(r)">
                {{ deletingRewardId === r.id ? 'Removing…' : 'Remove' }}
              </button>
            </div>
          </div>
        </div>
        <p v-else class="text-gray-500">No milestones configured yet.</p>

        <p v-if="rewardFormError" class="text-red-600">{{ rewardFormError }}</p>
        <div class="flex gap-2 flex-wrap items-end">
          <div class="w-28 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Threshold</label>
            <input v-model.number="rewardForm.threshold" type="number" min="1" max="100000" class="w-full border rounded px-2 py-1" />
          </div>
          <div class="w-36 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Reward type</label>
            <select v-model="rewardForm.rewardType" class="w-full border rounded px-2 py-1">
              <option value="CTOON">cToon</option>
              <option value="PACK">Pack</option>
              <option value="POINTS">Points</option>
              <option value="CMOON_POINTS">cMoon points</option>
              <option value="BACKGROUND">Background</option>
              <option value="AVATAR">Avatar</option>
            </select>
          </div>
          <div v-if="rewardForm.rewardType === 'CTOON' || rewardForm.rewardType === 'PACK'" class="w-20 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Qty (1-20)</label>
            <input v-model.number="rewardForm.amount" type="number" min="1" max="20" class="w-full border rounded px-2 py-1" />
          </div>
          <div v-else-if="rewardForm.rewardType === 'POINTS' || rewardForm.rewardType === 'CMOON_POINTS'" class="w-28 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Amount</label>
            <input v-model.number="rewardForm.amount" type="number" min="1" max="100000" class="w-full border rounded px-2 py-1" />
          </div>
        </div>

        <div v-if="rewardForm.rewardType === 'CTOON'">
          <label class="block text-[11px] font-medium mb-1">cToon</label>
          <input
            v-model="rewardCtoonSearch" class="w-full border rounded px-2 py-1"
            :placeholder="rewardForm.ctoonId ? rewardCtoonSelectedName : 'Type 3+ characters of a cToon'"
            autocapitalize="none" autocorrect="off" spellcheck="false"
          />
          <div v-if="rewardCtoonSuggestions.length" class="mt-1 border rounded divide-y bg-white max-h-32 overflow-y-auto">
            <button
              v-for="c in rewardCtoonSuggestions" :key="c.id" type="button"
              class="w-full text-left px-2 py-1 text-[11px] hover:bg-gray-100" @click="selectRewardCtoon(c)"
            >{{ c.name }}</button>
          </div>
        </div>
        <div v-else-if="rewardForm.rewardType === 'PACK'">
          <label class="block text-[11px] font-medium mb-1">Pack</label>
          <select v-model="rewardForm.packId" class="w-full border rounded px-2 py-1">
            <option value="">Select a pack…</option>
            <option v-for="p in packsCatalog" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div v-else-if="rewardForm.rewardType === 'BACKGROUND'">
          <label class="block text-[11px] font-medium mb-1">Background</label>
          <select v-model="rewardForm.backgroundId" class="w-full border rounded px-2 py-1">
            <option value="">Select a background…</option>
            <option v-for="b in backgroundsCatalog" :key="b.id" :value="b.id">{{ b.label || b.id }}</option>
          </select>
        </div>
        <div v-else-if="rewardForm.rewardType === 'AVATAR'">
          <label class="block text-[11px] font-medium mb-1">Avatar</label>
          <select v-model="rewardForm.avatarId" class="w-full border rounded px-2 py-1">
            <option value="">Select an avatar…</option>
            <option v-for="a in avatarsCatalog" :key="a.id" :value="a.id">{{ a.label || a.id }}</option>
          </select>
        </div>

        <button
          type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          :disabled="rewardSaving" @click="addReward"
        >{{ rewardSaving ? 'Adding…' : 'Add reward' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref, computed, onMounted } from 'vue'

const loading = ref(false)
const loadError = ref('')

// ── Settings ──────────────────────────────────────────────────────────
const settings = reactive({ perDonationRewardType: 'NONE', perDonationRewardAmount: null, emptyCooldownSeconds: 60 })
const savingSettings = ref(false)
const settingsError = ref('')

async function saveSettings() {
  settingsError.value = ''
  savingSettings.value = true
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-settings', { method: 'POST', body: { ...settings } })
    Object.assign(settings, res)
    recycleSound.value.savedPath = res.recycleSoundPath || ''
  } catch (e) {
    settingsError.value = e?.data?.statusMessage || 'Failed to save settings'
  } finally {
    savingSettings.value = false
  }
}

// ── Recycle sound ─────────────────────────────────────────────────────
const recycleSound = ref({ savedPath: '', pendingFile: null, uploading: false, error: '' })

function onRecycleSoundFile(ev) {
  const f = ev.target.files?.[0] || null
  recycleSound.value.error = ''
  if (f && !/audio\/(mpeg|ogg|wav)/.test(f.type) && !/\.(mp3|ogg|wav)$/i.test(f.name)) {
    recycleSound.value.error = 'Only MP3, OGG, or WAV audio is allowed.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    recycleSound.value.error = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  recycleSound.value.pendingFile = f
}

async function uploadRecycleSound() {
  if (!recycleSound.value.pendingFile) return
  recycleSound.value.uploading = true
  recycleSound.value.error = ''
  try {
    const fd = new FormData()
    fd.append('audio', recycleSound.value.pendingFile)
    const res = await $fetch('/api/admin/reorbit-recyclon-sound', { method: 'POST', body: fd })
    recycleSound.value.savedPath = res.recycleSoundPath || recycleSound.value.savedPath
    recycleSound.value.pendingFile = null
  } catch (e) {
    recycleSound.value.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    recycleSound.value.uploading = false
  }
}

async function removeRecycleSound() {
  recycleSound.value.error = ''
  try {
    await $fetch('/api/admin/reorbit-recyclon-sound', { method: 'DELETE' })
    recycleSound.value.savedPath = ''
  } catch (e) {
    recycleSound.value.error = e?.data?.statusMessage || 'Failed to remove sound.'
  }
}

// ── cZone background ──────────────────────────────────────────────────
const currentBackground = ref('')
const selectedBackgroundId = ref('')
const savingBackground = ref(false)
const backgroundError = ref('')

async function saveBackground() {
  if (!selectedBackgroundId.value) return
  backgroundError.value = ''
  savingBackground.value = true
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-background', { method: 'POST', body: { backgroundId: selectedBackgroundId.value } })
    currentBackground.value = res.background || ''
  } catch (e) {
    backgroundError.value = e?.data?.statusMessage || 'Failed to set background'
  } finally {
    savingBackground.value = false
  }
}

// Uploads straight into the shared backgrounds catalog (same validation as the general
// "Manage Backgrounds" admin page: PNG/JPEG/GIF at 510×344, 512×346, or 800×600), then
// immediately sets it as the Recyclon's cZone background — one action instead of
// upload-elsewhere-then-come-back-and-select.
const newBackground = ref({ pendingFile: null, label: '', visibility: 'public', uploading: false, error: '' })

function onNewBackgroundFile(ev) {
  const f = ev.target.files?.[0] || null
  newBackground.value.error = ''
  if (f && !/^image\/(png|jpeg|gif)$/.test(f.type)) {
    newBackground.value.error = 'Only PNG, JPEG, or GIF images are allowed.'
    ev.target.value = ''
    return
  }
  newBackground.value.pendingFile = f
}

async function uploadAndSetBackground() {
  if (!newBackground.value.pendingFile) return
  newBackground.value.uploading = true
  newBackground.value.error = ''
  backgroundError.value = ''
  try {
    const fd = new FormData()
    fd.append('image', newBackground.value.pendingFile)
    if (newBackground.value.label.trim()) fd.append('label', newBackground.value.label.trim())
    fd.append('visibility', newBackground.value.visibility)
    const uploaded = await $fetch('/api/admin/backgrounds', { method: 'POST', body: fd })

    const res = await $fetch('/api/admin/reorbit-recyclon-background', { method: 'POST', body: { backgroundId: uploaded.id } })
    currentBackground.value = res.background || ''

    const bgList = await $fetch('/api/admin/reorbit-recyclon-background')
    backgroundsCatalog.value = bgList?.backgrounds || []
    selectedBackgroundId.value = uploaded.id

    newBackground.value.pendingFile = null
    newBackground.value.label = ''
  } catch (e) {
    newBackground.value.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    newBackground.value.uploading = false
  }
}

// ── Account avatar ──────────────────────────────────────────────────────
const currentAvatar = ref('')
const avatarFileCatalog = ref([])
const selectedAvatar = ref('')
const savingAvatar = ref(false)
const avatarError = ref('')

async function saveAvatar() {
  if (!selectedAvatar.value) return
  avatarError.value = ''
  savingAvatar.value = true
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-avatar', { method: 'POST', body: { avatar: selectedAvatar.value } })
    currentAvatar.value = res.avatar || ''
  } catch (e) {
    avatarError.value = e?.data?.statusMessage || 'Failed to set avatar'
  } finally {
    savingAvatar.value = false
  }
}

// ── Donation milestone rewards ─────────────────────────────────────────
const rewards = ref([])
const rewardsByThreshold = computed(() => {
  const byThreshold = new Map()
  for (const r of rewards.value) {
    if (!byThreshold.has(r.threshold)) byThreshold.set(r.threshold, [])
    byThreshold.get(r.threshold).push(r)
  }
  return [...byThreshold.entries()].sort((a, b) => a[0] - b[0]).map(([threshold, list]) => ({ threshold, rewards: list }))
})

const ctoonsCatalog = ref([])
const packsCatalog = ref([])
const backgroundsCatalog = ref([])
const avatarsCatalog = ref([])

const rewardSaving = ref(false)
const rewardFormError = ref('')
const deletingRewardId = ref('')
const rewardCtoonSearch = ref('')
const emptyRewardForm = () => ({ threshold: 25, rewardType: 'CTOON', ctoonId: '', packId: '', backgroundId: '', avatarId: '', amount: 1 })
const rewardForm = reactive(emptyRewardForm())

function resetRewardForm() {
  rewardFormError.value = ''
  rewardCtoonSearch.value = ''
  Object.assign(rewardForm, emptyRewardForm())
}

const rewardCtoonSelectedName = computed(() => ctoonsCatalog.value.find(c => c.id === rewardForm.ctoonId)?.name || '')
const rewardCtoonSuggestions = computed(() => {
  const v = rewardCtoonSearch.value.trim().toLowerCase()
  if (v.length < 3) return []
  return ctoonsCatalog.value.filter(c => c.name?.toLowerCase().includes(v)).slice(0, 20)
})
function selectRewardCtoon(c) {
  rewardForm.ctoonId = c.id
  rewardCtoonSearch.value = c.name
}

function rewardLabel(r) {
  if (r.rewardType === 'CTOON') return `${r.ctoon?.name || 'Unknown cToon'} x${r.amount}`
  if (r.rewardType === 'PACK') return `${r.pack?.name || 'Unknown pack'} x${r.amount}`
  if (r.rewardType === 'CMOON_POINTS') return `${r.amount} cMoon points`
  if (r.rewardType === 'BACKGROUND') return `Background: ${r.background?.label || 'Unknown'}`
  if (r.rewardType === 'AVATAR') return `Avatar: ${r.avatar?.label || 'Unknown'}`
  return `${r.amount} points`
}

async function loadRewards() {
  const res = await $fetch('/api/admin/recyclon-donation-rewards')
  rewards.value = res?.rewards || []
}

async function addReward() {
  rewardFormError.value = ''
  const threshold = Math.trunc(Number(rewardForm.threshold))
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100000) {
    rewardFormError.value = 'Threshold must be between 1 and 100000.'
    return
  }
  const body = { threshold, rewardType: rewardForm.rewardType }
  if (rewardForm.rewardType === 'CTOON' || rewardForm.rewardType === 'PACK' || rewardForm.rewardType === 'POINTS' || rewardForm.rewardType === 'CMOON_POINTS') {
    const isCopyType = rewardForm.rewardType === 'CTOON' || rewardForm.rewardType === 'PACK'
    const amountMax = isCopyType ? 20 : 100000
    const amount = Math.trunc(Number(rewardForm.amount))
    if (!Number.isInteger(amount) || amount < 1 || amount > amountMax) {
      rewardFormError.value = `Amount must be between 1 and ${amountMax}.`
      return
    }
    body.amount = amount
  }
  if (rewardForm.rewardType === 'CTOON') {
    if (!rewardForm.ctoonId) { rewardFormError.value = 'Pick a cToon.'; return }
    body.ctoonId = rewardForm.ctoonId
  } else if (rewardForm.rewardType === 'PACK') {
    if (!rewardForm.packId) { rewardFormError.value = 'Pick a pack.'; return }
    body.packId = rewardForm.packId
  } else if (rewardForm.rewardType === 'BACKGROUND') {
    if (!rewardForm.backgroundId) { rewardFormError.value = 'Pick a background.'; return }
    body.backgroundId = rewardForm.backgroundId
  } else if (rewardForm.rewardType === 'AVATAR') {
    if (!rewardForm.avatarId) { rewardFormError.value = 'Pick an avatar.'; return }
    body.avatarId = rewardForm.avatarId
  }

  rewardSaving.value = true
  try {
    await $fetch('/api/admin/recyclon-donation-rewards', { method: 'POST', body })
    resetRewardForm()
    await loadRewards()
  } catch (e) {
    rewardFormError.value = e?.data?.statusMessage || 'Failed to add reward'
  } finally {
    rewardSaving.value = false
  }
}

async function removeReward(r) {
  if (!confirm('Remove this reward row?')) return
  deletingRewardId.value = r.id
  try {
    await $fetch(`/api/admin/recyclon-donation-rewards/${r.id}`, { method: 'DELETE' })
    await loadRewards()
  } catch (e) {
    rewardFormError.value = e?.data?.statusMessage || 'Failed to remove reward'
  } finally {
    deletingRewardId.value = ''
  }
}

// ── Load ───────────────────────────────────────────────────────────────
async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [settingsData, ctoonsData, packsData, backgroundData, avatarsData, recyclonAvatarData] = await Promise.all([
      $fetch('/api/admin/reorbit-recyclon-settings'),
      $fetch('/api/admin/list-ctoons'),
      $fetch('/api/admin/packs', { query: { limit: 200 } }),
      $fetch('/api/admin/reorbit-recyclon-background'),
      $fetch('/api/admin/avatars'),
      $fetch('/api/admin/reorbit-recyclon-avatar'),
    ])
    Object.assign(settings, { perDonationRewardType: settingsData.perDonationRewardType, perDonationRewardAmount: settingsData.perDonationRewardAmount, emptyCooldownSeconds: settingsData.emptyCooldownSeconds })
    recycleSound.value.savedPath = settingsData.recycleSoundPath || ''
    ctoonsCatalog.value = ctoonsData || []
    packsCatalog.value = packsData?.items || []
    backgroundsCatalog.value = backgroundData?.backgrounds || []
    currentBackground.value = backgroundData?.background || ''
    avatarsCatalog.value = Array.isArray(avatarsData) ? avatarsData : (avatarsData?.items || [])
    avatarFileCatalog.value = recyclonAvatarData?.avatars || []
    currentAvatar.value = recyclonAvatarData?.avatar || ''
    await loadRewards()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || "Failed to load Henry Orbit's Recyclon settings"
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>
