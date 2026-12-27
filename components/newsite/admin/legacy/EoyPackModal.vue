<!-- components/newsite/admin/legacy/EoyPackModal.vue
     Review step for "Create EoY pack" on Manage Packs. -->
<template>
  <div class="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-3" @click.self="close">
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="eoy-title"
      class="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white text-xs text-gray-900 shadow-xl"
    >
      <div class="flex items-center justify-between border-b px-3 py-2">
        <h2 id="eoy-title" class="text-sm font-semibold">Create EoY pack</h2>
        <button type="button" class="px-1 text-base leading-none text-gray-500 hover:text-gray-900" aria-label="Close" @click="close">×</button>
      </div>

      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div v-if="loading" class="py-8 text-center text-gray-500">Finding cToons…</div>

        <template v-else-if="preview">
          <p v-if="!preview.ctoons.length" class="py-8 text-center text-gray-500">
            No pack exclusives with remaining quantity were found in {{ preview.year }}'s packs.
          </p>

          <template v-else>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label class="block">
                <span class="font-medium">Name</span>
                <input v-model="name" type="text" class="mt-0.5 w-full rounded-md border px-2 py-1.5 text-sm" />
              </label>
              <label class="block">
                <span class="font-medium">Price (points)</span>
                <input v-model.number="price" type="number" min="0" step="1" class="mt-0.5 w-full rounded-md border px-2 py-1.5 text-sm" />
              </label>
              <label class="block sm:col-span-2">
                <span class="font-medium">When a rarity sells out</span>
                <select v-model="sellOutBehavior" class="mt-0.5 w-full rounded-md border px-2 py-1.5 text-sm">
                  <option value="KEEP_IF_SINGLE_RARITY_EMPTY">Keep selling until every rarity is sold out</option>
                  <option value="REMOVE_ON_ANY_RARITY_EMPTY">Remove the pack as soon as any rarity is sold out</option>
                </select>
              </label>
            </div>

            <ul class="rounded-md bg-gray-50 px-3 py-2 text-[11px] text-gray-600">
              <li>Goes on sale {{ releaseLabel }} (Central). Not live until then.</li>
              <li>{{ EOY_DAILY_LIMIT }} buys per user per day (resets at 8pm Central), no total limit.</li>
              <li>Uses a placeholder image. You can replace it on the pack's Edit page.</li>
            </ul>

            <p v-if="preview.existingPackId" class="rounded-md bg-amber-50 px-3 py-2 text-amber-800">
              A pack named "{{ preview.name }}" already exists. Use a different name to create another.
            </p>

            <p class="font-medium">
              {{ selected.length }} of {{ preview.ctoons.length }} cToons selected, from {{ preview.packCount }}
              pack{{ preview.packCount === 1 ? '' : 's' }} released in {{ preview.year }}. Uncheck any to leave out.
            </p>

            <section v-for="group in groups" :key="group.rarity" class="rounded-md border">
              <div class="flex items-center justify-between rounded-t-md bg-gray-100 px-2 py-1.5">
                <h3 class="font-medium">{{ group.rarity }} ({{ group.ctoons.length }})</h3>
                <span class="text-[11px] text-gray-600">
                  <template v-if="group.config">{{ group.config.count }} per pack at {{ group.config.probabilityPercent }}%</template>
                  <template v-else>none selected</template>
                </span>
              </div>
              <p v-if="group.tooMany" class="px-2 py-1 text-[11px] text-amber-800">
                More than 100 selected: the Edit page can't save this pack until there are 100 or fewer.
              </p>
              <label
                v-for="c in group.ctoons"
                :key="c.id"
                class="flex cursor-pointer items-center gap-2 border-t px-2 py-1.5 hover:bg-gray-50"
              >
                <input type="checkbox" :checked="!excluded.has(c.id)" @change="toggle(c.id)" />
                <img :src="c.assetPath" :alt="c.name" loading="lazy" class="h-8 w-8 rounded border object-contain" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium">{{ c.name }}{{ c.isSecondEdition ? ' (2nd Edition)' : '' }}</span>
                  <span class="block truncate text-[10px] text-gray-500">{{ c.packs.join(', ') }}</span>
                </span>
                <span class="whitespace-nowrap text-[11px] text-gray-600">
                  {{ c.remaining === null ? 'Unlimited' : `${c.remaining.toLocaleString()} left` }}
                </span>
              </label>
            </section>
          </template>
        </template>
      </div>

      <div class="border-t px-3 py-2">
        <p v-if="errorMessage" class="mb-2 text-red-600">{{ errorMessage }}</p>
        <div class="flex justify-end gap-2">
          <button v-if="errorMessage && !loading" type="button" class="mr-auto rounded-md border px-3 py-1.5 hover:bg-gray-50" @click="load">
            Reload list
          </button>
          <button type="button" class="rounded-md border px-3 py-1.5 hover:bg-gray-50" :disabled="saving" @click="close">Cancel</button>
          <button
            type="button"
            class="rounded-md bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-400"
            :disabled="!canCreate"
            @click="create"
          >
            {{ saving ? 'Creating…' : 'Create pack' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { buildEoyPackContents, EOY_DAILY_LIMIT, EOY_DEFAULT_PRICE } from '~/utils/eoyPack'

const emit = defineEmits(['close', 'created'])

const preview         = ref(null)
const loading         = ref(true)
const saving          = ref(false)
const errorMessage    = ref('')
const name            = ref('')
const price           = ref(EOY_DEFAULT_PRICE)
const sellOutBehavior = ref('KEEP_IF_SINGLE_RARITY_EMPTY')
const excluded        = ref(new Set())

const selected = computed(() => (preview.value?.ctoons || []).filter(c => !excluded.value.has(c.id)))

const groups = computed(() => {
  const { rarityConfigs } = buildEoyPackContents(selected.value)
  const map = new Map()
  for (const c of preview.value?.ctoons || []) {
    if (!map.has(c.rarity)) map.set(c.rarity, [])
    map.get(c.rarity).push(c)
  }
  return [...map].map(([rarity, ctoons]) => ({
    rarity,
    ctoons,
    config: rarityConfigs.find(r => r.rarity === rarity),
    tooMany: ctoons.filter(c => !excluded.value.has(c.id)).length > 100
  }))
})

const releaseLabel = computed(() => preview.value
  ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'long', timeStyle: 'short' })
      .format(new Date(preview.value.releaseAt))
  : '')

const canCreate = computed(() =>
  !loading.value && !saving.value && selected.value.length > 0 &&
  !!name.value.trim() && Number.isInteger(price.value) && price.value >= 0
)

function toggle(id) {
  const next = new Set(excluded.value)
  if (!next.delete(id)) next.add(id)
  excluded.value = next
}

function close() {
  if (!saving.value) emit('close')
}

async function load() {
  loading.value = true
  errorMessage.value = ''
  try {
    const res = await $fetch('/api/admin/packs/eoy')
    preview.value = res
    if (!name.value) name.value = res.name
  } catch (err) {
    preview.value = null
    errorMessage.value = err?.data?.statusMessage || 'Failed to load cToons'
  } finally {
    loading.value = false
  }
}

async function create() {
  if (!canCreate.value) return
  saving.value = true
  errorMessage.value = ''
  try {
    await $fetch('/api/admin/packs/eoy', {
      method: 'POST',
      body: {
        name: name.value.trim(),
        price: price.value,
        sellOutBehavior: sellOutBehavior.value,
        ctoonIds: selected.value.map(c => c.id)
      }
    })
    emit('created')
  } catch (err) {
    errorMessage.value = err?.data?.statusMessage || 'Failed to create pack'
  } finally {
    saving.value = false
  }
}

function onKeydown(e) {
  if (e.key === 'Escape') close()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  load()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>
