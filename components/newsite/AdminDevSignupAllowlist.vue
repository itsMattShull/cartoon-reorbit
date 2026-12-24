<template>
  <div class="bg-gray-50 text-xs">
    <div class="px-2 py-2 space-y-4">
      <h1 class="text-base font-semibold">Dev Sign-up Allowlist</h1>
      <p class="text-gray-500">
        On dev.cartoonreorbit.com, only these Discord usernames can create an account. Anyone else is
        sent back to the homepage. Removing a name does not affect an account that already exists.
      </p>
      <p v-if="loaded" :class="enforced ? 'text-green-700' : 'text-amber-700'">
        {{ enforced
          ? 'The list is being enforced on this site.'
          : 'This site is not dev.cartoonreorbit.com, so anyone can sign up here and the list has no effect.' }}
      </p>

      <p v-if="error" class="text-red-600">{{ error }}</p>

      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Add a username</h2>
        <div class="flex gap-2 flex-wrap items-end">
          <div class="w-64">
            <label class="block text-[11px] font-medium mb-1" for="dev-signup-username">Discord username (not display name)</label>
            <input
              id="dev-signup-username" v-model="newUsername" maxlength="33" autocomplete="off"
              autocapitalize="off" spellcheck="false" class="w-full border rounded px-2 py-1"
              @keyup.enter="add"
            />
          </div>
          <button
            type="button" :disabled="saving || !newUsername.trim()"
            class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            @click="add"
          >Add</button>
        </div>
      </div>

      <div class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Allowed usernames ({{ entries.length }})</h2>
        <p v-if="loaded && !entries.length" class="text-gray-500">No usernames yet.</p>
        <ul v-else class="divide-y">
          <li v-for="e in entries" :key="e.id" class="flex items-center justify-between gap-2 py-1">
            <span class="font-medium break-all">{{ e.discordUsername }}</span>
            <span class="flex items-center gap-3 flex-shrink-0">
              <span v-if="e.addedBy" class="text-gray-400">added by {{ e.addedBy }}</span>
              <button type="button" class="text-red-600 hover:underline" @click="remove(e)">Remove</button>
            </span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'

const entries = ref([])
const enforced = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
const newUsername = ref('')

async function load() {
  try {
    const res = await $fetch('/api/admin/dev-signup-allowlist')
    entries.value = res?.entries || []
    enforced.value = Boolean(res?.enforced)
    loaded.value = true
  } catch (e) {
    error.value = e?.data?.statusMessage || 'Failed to load the list'
  }
}

async function add() {
  if (saving.value || !newUsername.value.trim()) return
  saving.value = true
  error.value = ''
  try {
    await $fetch('/api/admin/dev-signup-allowlist', { method: 'POST', body: { discordUsername: newUsername.value } })
    newUsername.value = ''
    await load()
  } catch (e) {
    error.value = e?.data?.statusMessage || 'Failed to add username'
  } finally {
    saving.value = false
  }
}

async function remove(entry) {
  if (!window.confirm(`Remove ${entry.discordUsername} from the sign-up allowlist?`)) return
  error.value = ''
  try {
    await $fetch(`/api/admin/dev-signup-allowlist/${entry.id}`, { method: 'DELETE' })
    await load()
  } catch (e) {
    error.value = e?.data?.statusMessage || 'Failed to remove username'
  }
}

// Client-only so the request carries the browser's session cookie.
if (import.meta.client) load()
</script>
