<template>
  <div class="admin-reorbit-recyclon bg-gray-50 text-xs">
    <div class="px-2 py-2 space-y-4">
      <div class="flex items-center justify-between flex-wrap gap-2">
        <h1 class="text-base font-semibold">Manage Henry Orbit's Recyclon</h1>
      </div>
      <p class="text-gray-500">
        Players can "recycle" an owned copy of any cToon with more than the circulation floor
        below still in circulation to the Official account (recycling always stops once
        circulation would reach exactly that floor; this feature does not use a separate
        dedicated account). The 40 most recently recycled, still-pending copies are shown on the
        Official account's own cZone (zone 1) until a visitor clicks Empty, which clears the
        display — the copies stay owned by the Official account either way.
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
          <div class="w-36 flex-shrink-0">
            <label class="block text-[11px] font-medium mb-1">Circulation floor</label>
            <input v-model.number="settings.circulationFloor" type="number" min="0" max="1000000" class="w-full border rounded px-2 py-1" />
          </div>
        </div>
        <p class="text-[11px] text-gray-500">
          The per-donation reward grants every single time a player recycles a cToon (separate
          from the milestone rewards below). The empty cooldown limits how often any one player
          can clear the Recyclon's cZone display. The circulation floor is how many copies of a
          cToon must remain in player hands before it stops being recycle-eligible — 400 by
          default, raise or lower it to any amount.
        </p>

        <label class="flex items-center gap-2 text-[11px]">
          <input type="checkbox" v-model="settings.recyclonCMoonPointsCountTowardPrestige" />
          Recyclon cMoon points count toward cMoon Prestige
        </label>
        <p class="text-[11px] text-gray-500">
          Recyclon cMoon points always count toward a player's normal cMoon rank/score. Uncheck
          this to also exclude them from cMoon Prestige eligibility, so recycling alone can never
          carry a player across a prestige threshold.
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

      <!-- ── Empty sound ──────────────────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Empty sound effect</h2>
        <p class="text-[11px] text-gray-500">Plays for whichever player just pressed Empty.</p>
        <div class="flex items-center gap-2 flex-wrap">
          <audio v-if="emptySound.savedPath" :src="emptySound.savedPath" controls class="h-8 flex-shrink-0" style="max-width: 220px;" />
          <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No sound set</span>
          <button
            v-if="emptySound.savedPath" type="button" class="text-red-600 hover:underline text-[11px]"
            @click="removeEmptySound"
          >Remove</button>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="text-[11px]" @change="onEmptySoundFile" />
          <button
            type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="!emptySound.pendingFile || emptySound.uploading" @click="uploadEmptySound"
          >{{ emptySound.uploading ? 'Uploading…' : 'Upload' }}</button>
        </div>
        <p v-if="emptySound.error" class="text-red-600">{{ emptySound.error }}</p>
      </div>

      <!-- ── Official account avatar ───────────────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Official account avatar</h2>
        <p class="text-[11px] text-gray-500">
          Shown on the Official account's own cZone header. Nobody ever logs in as Official, so
          this is the only way to change it — pick from an existing avatar it can already use, or
          upload a custom one reserved exclusively for this account.
        </p>
        <div class="flex items-center gap-2 flex-wrap">
          <img v-if="officialAvatar.current" :src="`/avatars/${officialAvatar.current}`" class="w-10 h-10 rounded-full object-cover border flex-shrink-0" />
          <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No avatar set</span>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <select v-model="officialAvatar.selected" class="border rounded px-2 py-1">
            <option value="">Choose an existing avatar…</option>
            <option v-for="a in officialAvatar.available" :key="a.filename" :value="a.filename">{{ a.label || a.filename }}</option>
          </select>
          <button
            type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="!officialAvatar.selected || officialAvatar.saving" @click="chooseOfficialAvatar"
          >{{ officialAvatar.saving ? 'Saving…' : 'Set' }}</button>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <input type="file" accept="image/png,image/jpeg,image/webp" class="text-[11px]" @change="onOfficialAvatarFile" />
          <input v-model="officialAvatar.uploadLabel" placeholder="Label (optional)" class="border rounded px-2 py-1 text-[11px]" />
          <button
            type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            :disabled="!officialAvatar.pendingFile || officialAvatar.uploading" @click="uploadOfficialAvatar"
          >{{ officialAvatar.uploading ? 'Uploading…' : 'Upload exclusive avatar' }}</button>
        </div>
        <p v-if="officialAvatar.error" class="text-red-600">{{ officialAvatar.error }}</p>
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

      <!-- ── Bulk recycle Official's inventory ─────────────────────────── -->
      <div class="bg-white border rounded p-3 space-y-3">
        <h2 class="font-semibold text-sm">Bulk recycle Official's inventory</h2>
        <p class="text-gray-500">
          Takes copies the Official account already owns (give-to-official grants, insta-bid wins,
          dissolve payouts, etc. — never a copy a player already recycled here) permanently out of
          circulation. A copy in an active auction or a pending trade is skipped and reported; a
          copy merely queued for a future featured auction (not yet started) has that queue entry
          cancelled so it can be recycled. This bypasses the circulation floor above — it's for
          clearing the Official account's own dead stock, not a player donation.
        </p>

        <div class="flex items-center gap-2">
          <input
            v-model="bulkSearch" type="text" placeholder="Filter by cToon name…"
            class="flex-1 border rounded px-2 py-1"
          />
          <button
            type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-gray-200 hover:bg-gray-300 disabled:opacity-50"
            :disabled="bulkLoading" @click="loadBulkSummary"
          >{{ bulkLoading ? 'Loading…' : 'Refresh' }}</button>
        </div>

        <p v-if="bulkLoadError" class="text-red-600">{{ bulkLoadError }}</p>
        <p v-else-if="!bulkLoading && !filteredBulkItems.length" class="text-gray-500">
          {{ bulkItems.length ? 'No cToons match that filter.' : "The Official account has nothing eligible to bulk-recycle right now." }}
        </p>

        <div v-else class="space-y-2 max-h-96 overflow-y-auto">
          <div v-for="item in filteredBulkItems" :key="item.ctoonId" class="border rounded p-2 space-y-1.5">
            <div class="flex items-center gap-2 flex-wrap">
              <img v-if="item.assetPath" :src="item.assetPath" class="w-8 h-8 object-cover rounded flex-shrink-0 bg-gray-100" />
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-[11px] break-words">{{ item.name }}</p>
                <p class="text-[10px] text-gray-500">
                  In circulation: {{ item.circulatingCount }} · Official holds {{ item.eligibleCount }} eligible
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2 flex-wrap">
              <label class="flex items-center gap-1 text-[11px]">
                <input type="radio" :name="`bulk-mode-${item.ctoonId}`" value="all" v-model="rowState(item).mode" />
                All ({{ item.eligibleCount }})
              </label>
              <label class="flex items-center gap-1 text-[11px]">
                <input type="radio" :name="`bulk-mode-${item.ctoonId}`" value="specific" v-model="rowState(item).mode" />
                Specific amount
              </label>
              <input
                v-if="rowState(item).mode === 'specific'"
                v-model.number="rowState(item).quantity" type="number" min="1" :max="item.eligibleCount"
                class="w-20 border rounded px-2 py-1 text-[11px]"
              />
              <button
                type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                :disabled="rowState(item).running" @click="recycleRow(item)"
              >{{ rowState(item).running ? 'Recycling…' : 'Recycle' }}</button>
            </div>

            <p v-if="breachesFloor(item)" class="text-[11px] text-amber-700 font-semibold">
              Warning: this bypasses the circulation floor — {{ item.name }} would drop to {{ projectedCirculatingCount(item) }} in circulation, at or below the floor of {{ settings.circulationFloor }}.
            </p>
            <p v-if="rowState(item).running" class="text-[11px] text-gray-500">
              {{ rowState(item).progressDone }}/{{ rowState(item).progressTotal }}…
            </p>
            <p v-if="rowState(item).result" class="text-[11px]" :class="rowState(item).result.hasErrors ? 'text-amber-700' : 'text-green-700'">
              Recycled {{ rowState(item).result.recycledCount }}/{{ rowState(item).result.totalAttempted }}
              <span v-if="rowState(item).result.removedFromQueueCount">· {{ rowState(item).result.removedFromQueueCount }} removed from a featured-auction queue</span>
              <span v-if="rowState(item).result.hasErrors">· {{ rowState(item).result.errors.length }} skipped (conflict)</span>
            </p>
            <p v-if="rowState(item).error" class="text-[11px] text-red-600">{{ rowState(item).error }}</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref, computed, onMounted } from 'vue'

const loading = ref(false)
const loadError = ref('')

// ── Settings ──────────────────────────────────────────────────────────
const settings = reactive({ perDonationRewardType: 'NONE', perDonationRewardAmount: null, emptyCooldownSeconds: 60, circulationFloor: 400, recyclonCMoonPointsCountTowardPrestige: true })
const savingSettings = ref(false)
const settingsError = ref('')

async function saveSettings() {
  settingsError.value = ''
  savingSettings.value = true
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-settings', { method: 'POST', body: { ...settings } })
    Object.assign(settings, res)
    recycleSound.value.savedPath = res.recycleSoundPath || ''
    emptySound.value.savedPath = res.emptySoundPath || ''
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

// ── Empty sound ──────────────────────────────────────────────────────
const emptySound = ref({ savedPath: '', pendingFile: null, uploading: false, error: '' })

function onEmptySoundFile(ev) {
  const f = ev.target.files?.[0] || null
  emptySound.value.error = ''
  if (f && !/audio\/(mpeg|ogg|wav)/.test(f.type) && !/\.(mp3|ogg|wav)$/i.test(f.name)) {
    emptySound.value.error = 'Only MP3, OGG, or WAV audio is allowed.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    emptySound.value.error = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  emptySound.value.pendingFile = f
}

async function uploadEmptySound() {
  if (!emptySound.value.pendingFile) return
  emptySound.value.uploading = true
  emptySound.value.error = ''
  try {
    const fd = new FormData()
    fd.append('audio', emptySound.value.pendingFile)
    const res = await $fetch('/api/admin/reorbit-recyclon-empty-sound', { method: 'POST', body: fd })
    emptySound.value.savedPath = res.emptySoundPath || emptySound.value.savedPath
    emptySound.value.pendingFile = null
  } catch (e) {
    emptySound.value.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    emptySound.value.uploading = false
  }
}

async function removeEmptySound() {
  emptySound.value.error = ''
  try {
    await $fetch('/api/admin/reorbit-recyclon-empty-sound', { method: 'DELETE' })
    emptySound.value.savedPath = ''
  } catch (e) {
    emptySound.value.error = e?.data?.statusMessage || 'Failed to remove sound.'
  }
}

// ── Official account avatar ──────────────────────────────────────────────
const officialAvatar = ref({ current: '', available: [], selected: '', uploadLabel: '', pendingFile: null, saving: false, uploading: false, error: '' })

async function loadOfficialAvatar() {
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-official-avatar')
    officialAvatar.value.current = res?.current || ''
    officialAvatar.value.available = res?.available || []
  } catch (e) {
    officialAvatar.value.error = e?.data?.statusMessage || 'Failed to load the Official account avatar.'
  }
}

async function chooseOfficialAvatar() {
  if (!officialAvatar.value.selected) return
  officialAvatar.value.saving = true
  officialAvatar.value.error = ''
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-official-avatar', { method: 'POST', body: { avatar: officialAvatar.value.selected } })
    officialAvatar.value.current = res.avatar || officialAvatar.value.selected
    officialAvatar.value.selected = ''
  } catch (e) {
    officialAvatar.value.error = e?.data?.statusMessage || 'Failed to set the avatar.'
  } finally {
    officialAvatar.value.saving = false
  }
}

function onOfficialAvatarFile(ev) {
  const f = ev.target.files?.[0] || null
  officialAvatar.value.error = ''
  if (f && !/image\/(png|jpeg|webp)/.test(f.type)) {
    officialAvatar.value.error = 'Only PNG, JPEG, or WebP images are allowed.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 5 * 1024 * 1024) {
    officialAvatar.value.error = 'Image must be 5MB or smaller.'
    ev.target.value = ''
    return
  }
  officialAvatar.value.pendingFile = f
}

async function uploadOfficialAvatar() {
  if (!officialAvatar.value.pendingFile) return
  officialAvatar.value.uploading = true
  officialAvatar.value.error = ''
  try {
    const fd = new FormData()
    fd.append('image', officialAvatar.value.pendingFile)
    if (officialAvatar.value.uploadLabel.trim()) fd.append('label', officialAvatar.value.uploadLabel.trim())
    const res = await $fetch('/api/admin/reorbit-recyclon-official-avatar-upload', { method: 'POST', body: fd })
    officialAvatar.value.current = res.avatar || officialAvatar.value.current
    officialAvatar.value.pendingFile = null
    officialAvatar.value.uploadLabel = ''
    // The new row is OFFICIAL_ONLY and already granted to Official — refresh so it shows up as
    // an "existing avatar" choice too (e.g. after picking a different one and wanting it back).
    await loadOfficialAvatar()
  } catch (e) {
    officialAvatar.value.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    officialAvatar.value.uploading = false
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

// ── Bulk recycle Official's inventory ──────────────────────────────────
const bulkItems = ref([])
const bulkLoading = ref(false)
const bulkLoadError = ref('')
const bulkSearch = ref('')
const bulkRowStates = reactive({})

function rowState(item) {
  if (!bulkRowStates[item.ctoonId]) {
    bulkRowStates[item.ctoonId] = { mode: 'all', quantity: item.eligibleCount, running: false, progressDone: 0, progressTotal: 0, result: null, error: '' }
  }
  return bulkRowStates[item.ctoonId]
}

const filteredBulkItems = computed(() => {
  const v = bulkSearch.value.trim().toLowerCase()
  if (!v) return bulkItems.value
  return bulkItems.value.filter(i => i.name?.toLowerCase().includes(v))
})

async function loadBulkSummary() {
  bulkLoading.value = true
  bulkLoadError.value = ''
  try {
    const res = await $fetch('/api/admin/reorbit-recyclon-bulk/summary')
    bulkItems.value = res?.items || []
  } catch (e) {
    bulkLoadError.value = e?.data?.statusMessage || "Failed to load the Official account's inventory"
  } finally {
    bulkLoading.value = false
  }
}

// How many would still be in circulation after this row's currently-selected quantity is
// bulk-recycled — this path deliberately bypasses ReOrbitRecyclonConfig.circulationFloor (see
// recycle-stream.post.js's own header comment), so unlike a player's own recycle there's nothing
// stopping an admin from pushing a cToon into real scarcity by accident. Purely informational.
function projectedCirculatingCount(item) {
  const state = rowState(item)
  const qty = state.mode === 'all' ? item.eligibleCount : Math.trunc(Number(state.quantity))
  return item.circulatingCount - (Number.isInteger(qty) && qty > 0 ? qty : 0)
}
function breachesFloor(item) {
  return projectedCirculatingCount(item) <= (settings.circulationFloor ?? 0)
}

async function recycleRow(item) {
  const state = rowState(item)
  const quantity = state.mode === 'all' ? 'all' : Math.trunc(Number(state.quantity))
  if (state.mode === 'specific' && (!Number.isInteger(quantity) || quantity < 1)) {
    state.error = 'Enter a quantity of at least 1.'
    return
  }
  const label = state.mode === 'all' ? `all ${item.eligibleCount}` : quantity
  const floorWarning = breachesFloor(item)
    ? `\n\nWarning: this bypasses the circulation floor — "${item.name}" would drop to ${projectedCirculatingCount(item)} in circulation, at or below the floor of ${settings.circulationFloor}.`
    : ''
  if (!confirm(`Recycle ${label} copies of "${item.name}" from the Official account? This cannot be undone.${floorWarning}`)) return

  state.running = true
  state.error = ''
  state.result = null
  state.progressDone = 0
  state.progressTotal = 0

  try {
    const res = await fetch('/api/admin/reorbit-recyclon-bulk/recycle-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ctoonId: item.ctoonId, quantity })
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      state.error = j?.statusMessage || `HTTP ${res.status}`
      state.running = false
      return
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop()
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data: ')) continue
          try { handleBulkStreamEvent(state, JSON.parse(line.slice(6))) } catch {}
        }
      }
    }
    for (const line of buffer.split('\n')) {
      if (!line.startsWith('data: ')) continue
      try { handleBulkStreamEvent(state, JSON.parse(line.slice(6))) } catch {}
    }
  } catch (e) {
    state.error = e.message
  } finally {
    state.running = false
    await loadBulkSummary()
  }
}

function handleBulkStreamEvent(state, data) {
  if (data.type === 'start') {
    state.progressTotal = data.totalSteps
    return
  }
  if (data.type === 'step') {
    state.progressDone++
    return
  }
  if (data.type === 'complete') {
    state.result = data
    return
  }
  if (data.type === 'error') {
    state.error = data.message
  }
}

// ── Load ───────────────────────────────────────────────────────────────
async function load() {
  loading.value = true
  loadError.value = ''
  try {
    // backgroundsData/avatarsData here are only for the donation milestone reward form's own
    // BACKGROUND/AVATAR pickers below — the Official account's OWN avatar (loadOfficialAvatar,
    // below) is a separate, dedicated flow since it isn't just another reward catalog pick.
    const [settingsData, ctoonsData, packsData, backgroundsData, avatarsData] = await Promise.all([
      $fetch('/api/admin/reorbit-recyclon-settings'),
      $fetch('/api/admin/list-ctoons'),
      $fetch('/api/admin/packs', { query: { limit: 200 } }),
      $fetch('/api/admin/backgrounds'),
      $fetch('/api/admin/avatars'),
    ])
    Object.assign(settings, { perDonationRewardType: settingsData.perDonationRewardType, perDonationRewardAmount: settingsData.perDonationRewardAmount, emptyCooldownSeconds: settingsData.emptyCooldownSeconds, circulationFloor: settingsData.circulationFloor, recyclonCMoonPointsCountTowardPrestige: settingsData.recyclonCMoonPointsCountTowardPrestige })
    recycleSound.value.savedPath = settingsData.recycleSoundPath || ''
    emptySound.value.savedPath = settingsData.emptySoundPath || ''
    ctoonsCatalog.value = ctoonsData || []
    packsCatalog.value = packsData?.items || []
    backgroundsCatalog.value = Array.isArray(backgroundsData) ? backgroundsData : (backgroundsData?.items || [])
    avatarsCatalog.value = Array.isArray(avatarsData) ? avatarsData : (avatarsData?.items || [])
    await loadOfficialAvatar()
    await loadRewards()
    await loadBulkSummary()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || "Failed to load Henry Orbit's Recyclon settings"
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>
