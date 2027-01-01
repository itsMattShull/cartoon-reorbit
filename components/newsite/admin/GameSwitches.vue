<template>
  <div class="bg-white border rounded-lg p-3">
    <h3 class="text-xs font-semibold mb-1">{{ slotName ? 'Game on/off' : 'Games on/off' }}</h3>
    <p class="text-xs text-gray-500 mb-3">
      Changes save right away. Off removes the game from the Games page and blocks new plays. Games
      already in progress can finish.
    </p>

    <p v-if="loadError" class="text-xs text-red-600">{{ loadError }}</p>
    <p v-else-if="!games.length" class="text-xs text-gray-500">Loading…</p>

    <ul v-else :class="slotName ? '' : 'grid grid-cols-1 sm:grid-cols-2 gap-2'">
      <li v-for="g in shown" :key="g.slot" class="flex items-start justify-between gap-3 border rounded-md p-2">
        <div>
          <span :id="`game-switch-${g.slot}`" class="text-xs font-semibold text-gray-800">{{ g.label }}</span>
          <span v-if="g.note" class="block text-[11px] text-gray-500">{{ g.note }}</span>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="g.on"
          :aria-labelledby="`game-switch-${g.slot}`"
          :disabled="saving === g.slot"
          class="shrink-0 flex items-center gap-1.5 text-xs font-semibold disabled:opacity-50"
          :class="g.on ? 'text-green-700' : 'text-gray-500'"
          @click="toggle(g)"
        >
          <span class="w-6 text-right">{{ g.on ? 'On' : 'Off' }}</span>
          <span class="relative w-9 h-5 rounded-full transition-colors" :class="g.on ? 'bg-green-600' : 'bg-gray-300'">
            <span class="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform" :class="g.on ? 'translate-x-4' : ''" />
          </span>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'

// slotName: show one game's switch; leave it out to show all of them.
const props = defineProps({ slotName: { type: String, default: null } })
const emit = defineEmits(['toast'])

const games = ref([])
const loadError = ref('')
const saving = ref(null)
const shown = computed(() => (props.slotName ? games.value.filter(g => g.slot === props.slotName) : games.value))

onMounted(async () => {
  try {
    games.value = (await $fetch('/api/admin/game-switches')).games
  } catch (err) {
    loadError.value = err?.data?.statusMessage || 'Could not load the on/off switches.'
  }
})

async function toggle(game) {
  saving.value = game.slot
  try {
    const { on } = await $fetch('/api/admin/game-switches', { method: 'POST', body: { slot: game.slot, on: !game.on } })
    game.on = on
    emit('toast', `${game.label} is now ${on ? 'on' : 'off'}.`, 'success')
  } catch (err) {
    emit('toast', err?.data?.statusMessage || `Could not change ${game.label}.`, 'error')
  } finally {
    saving.value = null
  }
}
</script>
