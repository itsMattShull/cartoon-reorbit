<template>
  <div>
    <h2 class="text-sm font-semibold mb-1">{{ label }} Settings</h2>
    <p class="text-xs text-gray-500 mb-3">
      Each reward pays once per player per day (resets 8 PM CT) and counts toward the Daily Point Cap
      on the Global Settings tab. A reward worth 0 points is switched off.
    </p>

    <p v-if="loadError" class="text-xs text-red-600">{{ loadError }}</p>
    <p v-else-if="!rewards" class="text-xs text-gray-500">Loading…</p>

    <template v-else>
      <label class="flex items-center gap-2 mb-4 text-xs font-medium text-gray-700">
        <input type="checkbox" v-model="enabled" />
        Game is on (shown on the Games page and pays points)
      </label>

      <!-- Food Bash / Operation S.T.A.R.T.U.P. / Teen Titans Battle Blitz -->
      <div v-if="roundRows" class="space-y-2 mb-4">
        <div v-for="(row, i) in roundRows" :key="i" class="grid grid-cols-[1fr_1fr_1fr] gap-2 items-end">
          <span class="text-xs font-semibold text-gray-700 pb-2">{{ roundName }} {{ i + 1 }}</span>
          <label class="block text-xs text-gray-700">
            Points
            <input type="number" v-model.number="row.points" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
          </label>
          <label class="block text-xs text-gray-700">
            Minimum seconds
            <input type="number" v-model.number="row.minSeconds" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
          </label>
        </div>
      </div>

      <!-- Clone-A-Doodle-Doo -->
      <div v-if="slug === 'clone-a-doodle-doo'" class="mb-4">
        <label class="block text-xs text-gray-700 mb-3 max-w-xs">
          Minimum seconds per level
          <input type="number" v-model.number="rewards.secondsPerLevel" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
        </label>
        <p class="text-xs font-semibold text-gray-700 mb-1">Points for clearing each level (0 = none)</p>
        <div class="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
          <label v-for="(_, i) in rewards.levels" :key="i" class="block text-xs text-gray-700">
            Level {{ i + 1 }}
            <input type="number" v-model.number="rewards.levels[i]" min="0" class="border rounded-md px-2 py-1 text-sm w-full" />
          </label>
        </div>
      </div>

      <!-- Ghost Chaser -->
      <div v-if="slug === 'ghost-chaser'" class="mb-4 space-y-3">
        <div class="grid grid-cols-2 gap-2 max-w-md">
          <label class="block text-xs text-gray-700">
            Points for catching the ghost car
            <input type="number" v-model.number="rewards.catchPoints" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
          </label>
          <label class="block text-xs text-gray-700">
            Minimum seconds to catch
            <input type="number" v-model.number="rewards.catchMinSeconds" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
          </label>
        </div>
        <div>
          <p class="text-xs font-semibold text-gray-700 mb-1">Survival rewards (paid as each time is passed)</p>
          <div v-for="(row, i) in rewards.survive" :key="i" class="flex items-end gap-2 mb-1">
            <label class="block text-xs text-gray-700">
              Seconds
              <input type="number" v-model.number="row.seconds" min="1" class="border rounded-md px-2 py-1.5 text-sm w-28" />
            </label>
            <label class="block text-xs text-gray-700">
              Points
              <input type="number" v-model.number="row.points" min="0" class="border rounded-md px-2 py-1.5 text-sm w-28" />
            </label>
            <button type="button" class="px-3 py-1.5 text-xs border rounded-md hover:bg-gray-50" @click="rewards.survive.splice(i, 1)">Remove</button>
          </div>
          <button type="button" class="px-3 py-1 text-xs border rounded-md hover:bg-gray-50" @click="rewards.survive.push({ seconds: 180, points: 5 })">Add time</button>
        </div>
      </div>

      <!-- Mini Golf -->
      <div v-if="slug === 'mini-golf'" class="mb-4 space-y-3">
        <p class="text-xs text-gray-500">One-player rounds only. Par for the course is {{ MINI_GOLF_PAR }}.</p>
        <div class="grid grid-cols-2 gap-2 max-w-md">
          <label class="block text-xs text-gray-700">
            Points for finishing 9 holes
            <input type="number" v-model.number="rewards.finishPoints" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
          </label>
          <label class="block text-xs text-gray-700">
            Minimum seconds per round
            <input type="number" v-model.number="rewards.finishMinSeconds" min="0" class="border rounded-md px-2 py-1.5 text-sm w-full" />
          </label>
        </div>
        <div>
          <p class="text-xs font-semibold text-gray-700 mb-1">Score bonuses (added to the finish points)</p>
          <div v-for="(row, i) in rewards.bonuses" :key="i" class="flex items-end gap-2 mb-1">
            <label class="block text-xs text-gray-700">
              Strokes or fewer
              <input type="number" v-model.number="row.strokes" min="9" class="border rounded-md px-2 py-1.5 text-sm w-28" />
            </label>
            <label class="block text-xs text-gray-700">
              Bonus points
              <input type="number" v-model.number="row.points" min="0" class="border rounded-md px-2 py-1.5 text-sm w-28" />
            </label>
            <button type="button" class="px-3 py-1.5 text-xs border rounded-md hover:bg-gray-50" @click="rewards.bonuses.splice(i, 1)">Remove</button>
          </div>
          <button type="button" class="px-3 py-1 text-xs border rounded-md hover:bg-gray-50" @click="rewards.bonuses.push({ strokes: 24, points: 10 })">Add bonus</button>
        </div>
      </div>

      <p class="text-xs mb-3" :class="check.error ? 'text-red-600' : 'text-gray-500'">
        <template v-if="check.error">{{ check.error }}</template>
        <template v-else>All rewards together: <strong>{{ total }}</strong> points. Daily Point Cap: {{ dailyPointLimit }}.</template>
      </p>

      <button
        type="button"
        class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
        :disabled="saving || !!check.error"
        @click="save"
      >
        {{ saving ? 'Saving…' : `Save ${label} Settings` }}
      </button>

      <slot />
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { classicGameBySlug, milestonesFor, validateRewards, MINI_GOLF_PAR } from '@/utils/classicGames'

const props = defineProps({ slug: { type: String, required: true } })
const emit = defineEmits(['toast'])

const label = classicGameBySlug(props.slug).label
const enabled = ref(false)
const rewards = ref(null)
const dailyPointLimit = ref(0)
const loadError = ref('')
const saving = ref(false)

const roundName = props.slug === 'operation-startup' ? 'Mission' : 'Fight'
const roundRows = computed(() => rewards.value?.fights || rewards.value?.missions || null)
const check = computed(() => (rewards.value ? validateRewards(props.slug, rewards.value) : {}))
const total = computed(() =>
  check.value.value ? milestonesFor(props.slug, check.value.value).reduce((sum, m) => sum + m.points, 0) : 0)

onMounted(async () => {
  try {
    const res = await $fetch('/api/admin/classic-game-config', { query: { slug: props.slug } })
    enabled.value = res.enabled
    rewards.value = res.rewards
    dailyPointLimit.value = res.dailyPointLimit
  } catch (err) {
    loadError.value = err?.data?.statusMessage || 'Could not load these settings.'
  }
})

async function save() {
  saving.value = true
  try {
    const res = await $fetch('/api/admin/classic-game-config', {
      method: 'POST',
      body: { slug: props.slug, enabled: enabled.value, rewards: rewards.value }
    })
    rewards.value = res.rewards
    emit('toast', `${label} settings saved!`, 'success')
  } catch (err) {
    emit('toast', err?.data?.statusMessage || `Error saving ${label} settings`, 'error')
  } finally {
    saving.value = false
  }
}
</script>
