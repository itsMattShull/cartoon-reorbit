<template>
  <div class="bg-gray-50 text-xs">
   <div class="px-2 py-2 space-y-3">
    <!-- Header -->
    <div class="flex items-center justify-between flex-wrap gap-2 mb-3">
      <h1 class="text-base font-semibold">Upload Avatar</h1>
    </div>

    <p class="text-[11px] text-gray-600 -mt-2">
      Manages the whole avatar catalog, however a row was created (this page, the cMoon tool, or
      the Recyclon tool) — not just new uploads. <strong>Public</strong> avatars are selectable by
      any player with no ownership needed. <strong>Prize only</strong> avatars are listed in every
      existing reward picker (cMoon affinity/PvP/enemy, Recyclon donation rewards). <strong>Code
      only</strong> avatars are listed only in the Codes reward picker.
    </p>

    <!-- Upload card -->
    <section class="bg-white rounded-lg border shadow p-3 space-y-3">
      <h2 class="text-xs font-semibold">Add an Avatar</h2>
      <form @submit.prevent="submit" class="grid sm:grid-cols-2 gap-3 items-start">
        <div class="space-y-2">
          <div class="flex flex-col gap-1">
            <label class="text-xs font-medium">Label (optional)</label>
            <input v-model="label" type="text" placeholder="e.g. Golden Crown"
              class="border rounded-md px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600" />
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-xs font-medium">Visibility</label>
            <select v-model="visibility"
              class="border rounded-md px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600">
              <option value="public">Public — any player can pick it</option>
              <option value="prize-only">Prize only — assignable as a reward</option>
              <option value="code-only">Code only — assignable via redeem codes</option>
            </select>
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-xs font-medium">Image (PNG, JPEG, or WebP)</label>
            <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" @change="onFile"
              class="block w-full text-xs text-gray-700 file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-700" />
            <p class="text-[10px] text-gray-500">Any size, up to 5MB — it's auto-cropped to a 256×256 square.</p>
          </div>

          <button type="submit" :disabled="!imageFile || uploading" :title="!imageFile ? 'Choose an image' : ''"
            class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed">
            {{ uploading ? 'Uploading…' : 'Upload' }}
          </button>
          <p v-if="uploadError" class="text-[11px] text-red-700">{{ uploadError }}</p>
        </div>

        <!-- Preview -->
        <div class="flex items-center justify-center">
          <img v-if="imagePreview" :src="imagePreview" alt="Preview" class="w-32 h-32 object-cover rounded-md border" />
          <div v-else class="text-xs text-gray-500">No image selected.</div>
        </div>
      </form>
    </section>

    <!-- List -->
    <section>
      <div v-if="pending" class="text-gray-500 py-6 text-center">Loading…</div>
      <div v-else-if="error" class="text-red-600 py-6 text-center">{{ error.message || 'Failed to fetch avatars' }}</div>
      <template v-else>
        <div v-if="updateError" class="mb-3 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {{ updateError }}
        </div>

        <div v-if="!avatars?.length" class="text-gray-500 py-6 text-center">No avatars yet.</div>
        <div v-else class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          <div v-for="av in avatars" :key="av.id" class="bg-white border rounded-lg shadow overflow-hidden">
            <img :src="av.imagePath" :alt="av.label || 'Avatar'" class="w-full h-24 object-cover" />
            <div class="p-2 space-y-1">
              <div class="font-medium truncate" :title="av.label || av.filename">{{ av.label || '—' }}</div>
              <span :class="['inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold', visibilityBadgeClass(av.visibility)]">
                {{ visibilityLabel(av.visibility) }}
              </span>
              <div class="text-[10px] text-gray-500">{{ formatDate(av.createdAt) }}</div>
            </div>
            <div class="px-2 pb-2 flex gap-1.5">
              <button @click="openEdit(av)"
                class="flex-1 px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50">
                Edit
              </button>
              <button @click="openDelete(av)"
                class="flex-1 px-2 py-1 text-[11px] border rounded-md text-red-700 border-red-200 hover:bg-red-50">
                Delete
              </button>
            </div>
          </div>
        </div>
      </template>
    </section>
   </div>
  </div>

  <!-- ── Edit Modal ──────────────────────────────────────────────────── -->
  <div v-if="editModal.show" class="fixed inset-0 z-50 flex items-center justify-center p-2">
    <div class="absolute inset-0 bg-black/50" @click="closeEdit" />
    <div class="relative bg-white w-full max-w-md rounded-lg shadow-lg flex flex-col max-h-[92vh]">
      <div class="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
        <h3 class="text-sm font-semibold">Edit Avatar</h3>
        <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeEdit">&times;</button>
      </div>

      <div class="overflow-y-auto flex-1 px-4 py-3 space-y-3">
        <div class="flex items-center justify-center">
          <img :src="editModal.av?.imagePath" :alt="editModal.av?.label || 'Avatar'" class="w-24 h-24 object-cover rounded-md border" />
        </div>

        <div class="flex flex-col gap-1">
          <label class="text-xs font-medium">Label</label>
          <input v-model="editModal.label" type="text" placeholder="e.g. Golden Crown"
            class="border rounded-md px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600" />
        </div>

        <div class="flex flex-col gap-1">
          <label class="text-xs font-medium">Visibility</label>
          <select v-if="editModal.av?.visibility !== 'OFFICIAL_ONLY'" v-model="editModal.visibility"
            class="border rounded-md px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600">
            <option value="PUBLIC">Public — any player can pick it</option>
            <option value="NORMAL">Prize only — assignable as a reward</option>
            <option value="CODE_ONLY">Code only — assignable via redeem codes</option>
          </select>
          <p v-else class="text-[11px] text-gray-600">
            Official account only — reserved for the Recyclon "official avatar" upload flow;
            not editable here.
          </p>
        </div>

        <div v-if="editModal.error" class="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {{ editModal.error }}
        </div>
      </div>

      <div class="flex items-center justify-end gap-2 px-4 py-3 border-t flex-shrink-0">
        <button class="px-3 py-1 text-sm border rounded-md" @click="closeEdit">Cancel</button>
        <button
          class="px-3 py-1 text-sm rounded-md text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed"
          :disabled="editModal.saving"
          @click="saveEdit">
          <span v-if="!editModal.saving">Save</span>
          <span v-else>Saving…</span>
        </button>
      </div>
    </div>
  </div>

  <!-- ── Delete Confirmation Modal ───────────────────────────────────── -->
  <div v-if="deleteModal.show" class="fixed inset-0 z-50 flex items-center justify-center p-2">
    <div class="absolute inset-0 bg-black/50" @click="closeDelete" />
    <div class="relative bg-white w-full max-w-md rounded-lg shadow-lg flex flex-col">
      <div class="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
        <h3 class="text-sm font-semibold text-red-700">Delete Avatar</h3>
        <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeDelete">&times;</button>
      </div>

      <div class="px-4 py-3 space-y-3">
        <p class="text-xs text-gray-700">
          You are about to permanently delete
          <strong>{{ deleteModal.av?.label || deleteModal.av?.filename || 'this avatar' }}</strong>.
          This cannot be undone.
        </p>

        <div v-if="deleteModal.loading" class="text-xs text-gray-500 flex items-center gap-2">
          <span class="inline-block w-4 h-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
          Checking usage…
        </div>

        <div v-else-if="deleteModal.usage" class="rounded-md border divide-y text-xs">
          <div class="px-2 py-1.5 flex justify-between">
            <span class="text-gray-600">Player owners (will lose it)</span>
            <span :class="deleteModal.usage.ownerCount > 0 ? 'font-semibold text-red-700' : 'text-gray-500'">
              {{ deleteModal.usage.ownerCount }}
            </span>
          </div>
          <div class="px-2 py-1.5 flex justify-between">
            <span class="text-gray-600">Reward slots in use (blocks delete)</span>
            <span :class="deleteModal.usage.blocked ? 'font-semibold text-red-700' : 'text-gray-500'">
              {{ rewardSlotCount(deleteModal.usage) }}
            </span>
          </div>
        </div>

        <div v-if="deleteModal.usage?.blocked" class="rounded-md bg-red-50 border border-red-300 px-3 py-2 text-xs text-red-800">
          This avatar is still assigned as a reward somewhere. Remove it from those rewards first,
          then come back and delete it.
        </div>

        <div v-if="deleteModal.error" class="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {{ deleteModal.error }}
        </div>
      </div>

      <div class="flex items-center justify-end gap-2 px-4 py-3 border-t flex-shrink-0">
        <button class="px-3 py-1 text-sm border rounded-md" @click="closeDelete">Cancel</button>
        <button
          class="px-3 py-1 text-sm rounded-md text-white bg-red-600 hover:bg-red-700 disabled:bg-red-300 disabled:cursor-not-allowed"
          :disabled="deleteModal.loading || deleteModal.deleting || deleteModal.usage?.blocked"
          @click="confirmDelete">
          <span v-if="deleteModal.deleting">Deleting…</span>
          <span v-else>Delete permanently</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive } from 'vue'

// ── Upload form state ──────────────────────────────────────────────────
const label = ref('')
const visibility = ref('public')
const imageFile = ref(null)
const imagePreview = ref('')
const uploading = ref(false)
const uploadError = ref('')
const fileInput = ref(null)
const updateError = ref('')

// ── Edit modal state ───────────────────────────────────────────────────
const editModal = reactive({
  show: false,
  av: null,
  label: '',
  visibility: 'PUBLIC',
  saving: false,
  error: ''
})

// ── Delete modal state ─────────────────────────────────────────────────
const deleteModal = reactive({
  show: false,
  av: null,
  loading: false,
  usage: null,
  deleting: false,
  error: ''
})

// ── Helpers ────────────────────────────────────────────────────────────
function visibilityLabel(v) {
  return v === 'PUBLIC' ? 'Public'
    : v === 'CODE_ONLY' ? 'Code only'
    : v === 'OFFICIAL_ONLY' ? 'Official only'
    : 'Prize only'
}
function visibilityBadgeClass(v) {
  return v === 'PUBLIC' ? 'bg-green-100 text-green-800'
    : v === 'CODE_ONLY' ? 'bg-purple-100 text-purple-800'
    : v === 'OFFICIAL_ONLY' ? 'bg-gray-200 text-gray-700'
    : 'bg-blue-100 text-blue-800'
}
function formatDate(d) { return new Date(d).toLocaleString() }
function rewardSlotCount(u) {
  return (u.affinityLevelRewardCount || 0) + (u.cMoonEnemyRewardCount || 0) +
    (u.cMoonEnemyCaptureRewardCount || 0) + (u.cMoonPvpRewardCount || 0) +
    (u.cMoonPrestigeRankTierCount || 0) + (u.recyclonDonationRewardCount || 0) +
    (u.rewardAvatarCount || 0)
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
function validateImageFile(file, onValid, onError) {
  if (!file) return
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    onError('Only PNG, JPEG, or WebP images are allowed.')
    return
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    onError('Image must be 5MB or smaller.')
    return
  }
  onValid(file, URL.createObjectURL(file))
}

// ── Upload form ────────────────────────────────────────────────────────
function onFile(e) {
  const file = e.target.files[0]
  if (!file) return
  validateImageFile(
    file,
    (f, url) => { imageFile.value = f; imagePreview.value = url },
    (msg) => {
      uploadError.value = msg
      fileInput.value.value = ''
      imageFile.value = null
      imagePreview.value = ''
    }
  )
}

const { data: avatars, pending, error } = await useFetch('/api/admin/avatar-catalog', {
  key: 'avatar-catalog', credentials: 'include'
})

async function submit() {
  if (!imageFile.value) return
  uploading.value = true
  uploadError.value = ''
  const form = new FormData()
  form.append('label', label.value)
  form.append('visibility', visibility.value)
  form.append('image', imageFile.value)
  try {
    await $fetch('/api/admin/avatar-catalog', { method: 'POST', body: form })
    label.value = ''
    visibility.value = 'public'
    fileInput.value.value = ''
    imageFile.value = null
    imagePreview.value = ''
    await refreshNuxtData('avatar-catalog')
  } catch (err) {
    uploadError.value = err?.data?.statusMessage || 'Failed to upload avatar'
  } finally {
    uploading.value = false
  }
}

// ── Edit modal ─────────────────────────────────────────────────────────
function openEdit(av) {
  editModal.av = av
  editModal.label = av.label || ''
  editModal.visibility = av.visibility === 'OFFICIAL_ONLY' ? 'OFFICIAL_ONLY' : av.visibility
  editModal.error = ''
  editModal.saving = false
  editModal.show = true
}

function closeEdit() {
  if (editModal.saving) return
  editModal.show = false
}

async function saveEdit() {
  const av = editModal.av
  const labelChanged = editModal.label !== (av.label || '')
  const visibilityChanged = av.visibility !== 'OFFICIAL_ONLY' && editModal.visibility !== av.visibility

  if (!labelChanged && !visibilityChanged) {
    closeEdit()
    return
  }

  editModal.saving = true
  editModal.error = ''

  try {
    const body = {}
    if (labelChanged) body.label = editModal.label.trim() || null
    if (visibilityChanged) body.visibility = editModal.visibility
    const updated = await $fetch(`/api/admin/avatar-catalog/${av.id}`, { method: 'PATCH', body })
    av.label = updated.label
    av.visibility = updated.visibility
    editModal.saving = false
    closeEdit()
    return
  } catch (err) {
    editModal.error = err?.data?.statusMessage || 'Failed to save changes'
  }
  editModal.saving = false
}

// ── Delete modal ───────────────────────────────────────────────────────
async function openDelete(av) {
  deleteModal.av = av
  deleteModal.usage = null
  deleteModal.loading = true
  deleteModal.error = ''
  deleteModal.deleting = false
  deleteModal.show = true

  try {
    deleteModal.usage = await $fetch(`/api/admin/avatar-catalog/${av.id}/usage`)
  } catch (err) {
    deleteModal.error = 'Failed to load usage data'
  } finally {
    deleteModal.loading = false
  }
}

function closeDelete() {
  if (deleteModal.deleting) return
  deleteModal.show = false
}

async function confirmDelete() {
  deleteModal.deleting = true
  deleteModal.error = ''
  try {
    await $fetch(`/api/admin/avatar-catalog/${deleteModal.av.id}`, { method: 'DELETE' })
    deleteModal.deleting = false
    closeDelete()
    await refreshNuxtData('avatar-catalog')
  } catch (err) {
    deleteModal.error = err?.data?.statusMessage || 'Failed to delete avatar'
    deleteModal.deleting = false
  }
}
</script>
