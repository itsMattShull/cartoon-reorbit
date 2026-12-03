<template>
  <div class="bg-gray-50 text-xs">
    <div class="px-2 py-2 max-w-2xl mx-auto">

      <div class="bg-white rounded border p-3">
        <h1 class="text-base font-semibold mb-3">Edit Claim Code</h1>

        <div v-if="pending" class="text-gray-500 py-6 text-center">Loading…</div>
        <div v-else-if="fetchError" class="text-red-600 text-[11px]">{{ fetchError.message }}</div>
        <div v-else>
          <form @submit.prevent="submitForm" class="space-y-3">
            <!-- Code (read-only) -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Code</label>
              <input
                v-model="code"
                type="text"
                disabled
                class="bg-gray-100 border rounded-md px-2 py-1.5 text-sm"
              />
            </div>

            <!-- Max Claims -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Max Claims</label>
              <input
                v-model.number="maxClaims"
                type="number"
                min="1"
                required
                class="border rounded-md px-2 py-1.5 text-sm"
              />
            </div>

            <!-- Available At -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Available At (CST)</label>
              <input
                v-model="startsAt"
                type="datetime-local"
                class="border rounded-md px-2 py-1.5 text-sm"
              />
              <p class="text-[10px] text-gray-500">Leave blank or set to any date/time (including past) — users can only redeem on or after this time.</p>
            </div>

            <!-- Expires At -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Expires At (CST)</label>
              <input
                v-model="expiresAt"
                type="datetime-local"
                class="border rounded-md px-2 py-1.5 text-sm"
              />
              <p class="text-[10px] text-gray-500">Leave blank for no expiration</p>
            </div>

            <!-- Public code -->
            <div class="flex flex-col gap-1">
              <label class="inline-flex items-center gap-2 text-xs font-medium">
                <input type="checkbox" v-model="isPublic" />
                Public code
              </label>
              <p class="text-[10px] text-gray-500">
                When checked, this code scrolls in the marquee above the nav bar for everyone, from its Available At time (or its Public After time, if later) until it expires or runs out of claims. Leave unchecked to keep the code private.
              </p>
            </div>

            <!-- Public After: only matters for a public code, so it is only offered when the box is ticked -->
            <div v-if="isPublic" class="flex flex-col gap-1">
              <label class="text-xs font-medium">Public After (CST)</label>
              <input
                v-model="publicAfter"
                @input="publicAfterTouched = true"
                type="datetime-local"
                class="border rounded-md px-2 py-1.5 text-sm"
              />
              <p class="text-[10px] text-gray-500">
                Optional. The code stays out of the marquee until this date and time. It can still be redeemed before then by anyone who has it. Defaults to 4 days before Expires At; change it, or clear it to show the code as soon as it is available.
              </p>
            </div>

            <!-- Points Reward -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Points Reward</label>
              <input
                v-model.number="points"
                type="number"
                min="0"
                class="border rounded-md px-2 py-1.5 text-sm"
              />
            </div>

            <!-- Pooled cToon Rewards -->
            <div class="space-y-1">
              <label class="inline-flex items-center gap-2">
                <input type="checkbox" v-model="pooledEnabled" />
                <span class="text-xs font-medium">Use pooled cToon rewards</span>
              </label>

              <div v-if="pooledEnabled" class="bg-white rounded border p-2 space-y-2">
                <div class="flex flex-col gap-1">
                  <label class="text-xs font-medium">Number to give out (unique)</label>
                  <input v-model.number="poolUniqueCount" type="number" min="1" class="w-28 border rounded-md px-2 py-1 text-sm" />
                </div>

                <div class="flex flex-col gap-1">
                  <label class="text-xs font-medium">Pool cToons</label>
                  <div v-for="(row, idx) in poolItems" :key="'pool-'+idx" class="flex items-center gap-2">
                    <datalist :id="`pool-ctoons-${idx}`">
                      <option v-for="ct in filteredCtoons(row.ctoonName)" :key="ct.id" :value="ct.name" />
                    </datalist>

                    <input v-model="row.ctoonName" :list="`pool-ctoons-${idx}`" class="flex-1 border rounded-md px-2 py-1.5 text-sm" placeholder="Type 3+ characters" />

                    <!-- NEW: preview -->
                    <img
                      v-if="findCtoon(row.ctoonName)?.assetPath"
                      :src="findCtoon(row.ctoonName).assetPath"
                      class="w-7 h-7 object-cover rounded border"
                      alt="cToon preview"
                    />

                    <input v-model.number="row.weight" type="number" min="1" class="w-16 border rounded px-1 py-0.5 text-xs" title="Weight" />
                    <button type="button" @click="removePoolItem(idx)" class="text-red-700 hover:underline text-[11px]">Remove</button>
                  </div>
                  <button type="button" @click="addPoolItem" class="text-blue-600 hover:underline text-xs text-left">+ Add pool cToon</button>
                  <p class="text-[10px] text-gray-500">Users receive <strong>unique</strong> picks from this pool.</p>
                </div>
              </div>
            </div>

            <!-- cToon Rewards -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">cToon Rewards</label>
              <p class="text-[10px] text-gray-500">
                Optionally set an End Bonus Date/Time (CST) per cToon below — if set, that cToon is only
                given out when redeemed between the code's Available At time and that cToon's End Bonus
                Date/Time. Leave blank to give it out normally whenever the code is redeemed.
              </p>

              <div
                v-for="(rc, idx) in ctoonRewards"
                :key="idx"
                class="border rounded-md p-2 grid grid-cols-2 sm:grid-cols-[1fr_auto_5rem_auto] gap-2 sm:items-center"
              >
                <!-- per-row datalist, filtered by current input -->
                <datalist :id="`reward-ctoon-list-${idx}`">
                  <option
                    v-for="ct in filteredCtoons(rc.ctoonName)"
                    :key="ct.id"
                    :value="ct.name"
                  />
                </datalist>

                <div class="col-span-2 sm:col-span-1">
                  <label class="text-[10px] text-gray-500 sm:hidden">cToon</label>
                  <input
                    v-model="rc.ctoonName"
                    :list="`reward-ctoon-list-${idx}`"
                    type="text"
                    required
                    class="w-full border rounded-md px-2 py-1.5 text-sm"
                    placeholder="Type 3+ characters to search"
                  />
                </div>

                <img
                  v-if="findCtoon(rc.ctoonName)?.assetPath"
                  :src="findCtoon(rc.ctoonName).assetPath"
                  class="w-7 h-7 object-cover rounded border justify-self-center"
                  alt="cToon preview"
                />

                <div>
                  <label class="text-[10px] text-gray-500 sm:hidden">Qty</label>
                  <input
                    v-model.number="rc.quantity"
                    type="number"
                    min="1"
                    class="w-full sm:w-16 border rounded px-1 py-1 text-sm"
                    placeholder="Qty"
                  />
                </div>

                <button
                  type="button"
                  @click="removeCtoonReward(idx)"
                  class="text-red-700 hover:underline text-[11px] justify-self-end sm:justify-self-auto"
                >
                  Remove
                </button>

                <div class="col-span-2 flex flex-col gap-1">
                  <label class="text-[10px] text-gray-500">End Bonus Date/Time (CST) &middot; optional</label>
                  <input
                    v-model="rc.endBonusAt"
                    type="datetime-local"
                    class="w-full border rounded-md px-2 py-1.5 text-sm"
                  />
                </div>
              </div>

              <button
                type="button"
                @click="addCtoonReward"
                class="text-blue-600 hover:underline text-xs text-left"
              >
                + Add another cToon
              </button>
            </div>

            <!-- Pack Rewards -->
            <CodePackRewards ref="packRewardsEl" :initial="initialPacks" />

            <!-- Prerequisite cToons -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Prerequisite cToons</label>

              <div
                v-for="(pc, idx) in prereqCtoons"
                :key="idx"
                class="flex items-center gap-2"
              >
                <!-- per-row datalist, filtered by current input -->
                <datalist :id="`prereq-ctoon-list-${idx}`">
                  <option
                    v-for="ct in filteredCtoons(pc.ctoonName)"
                    :key="ct.id"
                    :value="ct.name"
                  />
                </datalist>

                <input
                  v-model="pc.ctoonName"
                  :list="`prereq-ctoon-list-${idx}`"
                  type="text"
                  class="flex-1 border rounded-md px-2 py-1.5 text-sm"
                  placeholder="Type 3+ characters to search"
                />

                <img
                  v-if="findCtoon(pc.ctoonName)?.assetPath"
                  :src="findCtoon(pc.ctoonName).assetPath"
                  class="w-7 h-7 object-cover rounded border"
                  alt="cToon preview"
                />
                <button
                  type="button"
                  @click="removePrereqCtoon(idx)"
                  class="text-red-700 hover:underline text-[11px]"
                >
                  Remove
                </button>
              </div>

              <button
                type="button"
                @click="addPrereqCtoon"
                class="text-blue-600 hover:underline text-xs text-left"
              >
                + Add prerequisite cToon
              </button>
              <p class="text-[10px] text-gray-500">Leave empty for no prerequisites.</p>

              <div class="mt-1 space-y-1">
                <label class="inline-flex items-center gap-2">
                  <input type="checkbox" v-model="prereqPoolEnabled" />
                  <span class="text-xs font-medium">Only require owning some cToons from this pool</span>
                </label>
                <div v-if="prereqPoolEnabled" class="flex items-center gap-2">
                  <span class="text-xs">Must own at least</span>
                  <input
                    v-model.number="prereqMinOwned"
                    type="number"
                    min="1"
                    class="w-20 border rounded-md px-2 py-1 text-sm"
                  />
                  <span class="text-xs">of the selected cToons</span>
                </div>
                <p v-if="prereqPoolEnabled" class="text-[10px] text-gray-500">
                  Unchecked, users must own ALL prerequisite cToons. Checked, owning any {{ prereqMinOwned || 'X' }} from the pool is enough.
                </p>
                <div v-if="prereqPoolEnabled" class="flex flex-col gap-1">
                  <label class="text-xs font-medium">Add Set</label>
                  <datalist id="prereq-set-list">
                    <option v-for="s in filteredSets(setSearch)" :key="s" :value="s" />
                  </datalist>
                  <input
                    v-model="setSearch"
                    list="prereq-set-list"
                    type="text"
                    class="border rounded-md px-2 py-1.5 text-sm"
                    placeholder="Type 3+ characters to search sets"
                    @change="onSetSelected"
                  />
                  <p class="text-[10px] text-gray-500">Selecting a set adds all of its cToons to the prerequisite list above.</p>
                </div>
              </div>
            </div>

            <!-- Background Rewards -->
            <div class="flex flex-col gap-1">
              <label class="text-xs font-medium">Background Rewards (CODE_ONLY)</label>
              <datalist id="bg-list">
                <option v-for="b in bgOptions" :key="b.id" :value="b.label || b.id" />
              </datalist>
              <div v-for="(rb, idx) in bgRewards" :key="idx" class="flex items-center gap-2">
                <input v-model="rb.bgLabel" list="bg-list" class="flex-1 border rounded-md px-2 py-1.5 text-sm" placeholder="Type or select background label" />
                <img v-if="findBg(rb.bgLabel)?.imagePath" :src="findBg(rb.bgLabel).imagePath" class="w-10 h-7 object-cover rounded border" />
                <button type="button" @click="removeBgReward(idx)" class="text-red-700 hover:underline text-[11px]">Remove</button>
              </div>
              <button type="button" @click="addBgReward" class="text-blue-600 hover:underline text-xs text-left">+ Add background</button>
            </div>

            <!-- Submit & Errors -->
            <div class="pt-3 border-t flex items-center justify-between flex-wrap gap-2">
              <button
                type="submit"
                class="px-3 py-1.5 text-xs font-semibold rounded-md bg-green-600 text-white hover:bg-green-700"
              >
                Save Changes
              </button>
              <p v-if="error" class="text-[11px] text-red-600">{{ error }}</p>
              <p v-if="!error && warning" class="text-[11px] text-amber-600">{{ warning }}</p>
            </div>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route         = useRoute()
const router        = useRouter()
const { isoToCSTLocal, cstLocalToISO, localDaysBefore } = useCentralTime()

// form state
const code          = ref('')
const maxClaims     = ref(1)
const isPublic      = ref(false)   // "Public code": shown in the site-wide marquee
const publicAfter   = ref('')      // datetime-local string (CST), optional: marquee holds the code back until then
const startsAt      = ref('')
const expiresAt     = ref('')

// Public After defaults to this many days before Expires At. Whenever the admin ticks
// "Public code" or changes Expires At, the default is filled in if Public After is blank or
// still holds the default for the previous expiry (so it follows the expiry date along).
// A Public After the admin typed themselves, now or on an earlier save, is left alone.
const PUBLIC_AFTER_DEFAULT_DAYS = 4
const publicAfterTouched = ref(false)
// Off while the saved code is being loaded into the form, so opening a code never changes it:
// only something the admin does afterwards can fill the default in.
const publicAfterDefaultReady = ref(false)
watch([isPublic, expiresAt], ([pub, exp], [, prevExp]) => {
  if (!publicAfterDefaultReady.value || !pub || publicAfterTouched.value) return
  const prevDefault = localDaysBefore(prevExp, PUBLIC_AFTER_DEFAULT_DAYS)
  if (!publicAfter.value || publicAfter.value === prevDefault) {
    publicAfter.value = localDaysBefore(exp, PUBLIC_AFTER_DEFAULT_DAYS)
  }
})
const points        = ref(0)
const ctoonRewards  = ref([])
const prereqCtoons  = ref([{ ctoonName: '' }])
const prereqPoolEnabled = ref(false)
const prereqMinOwned    = ref(1)
const setSearch         = ref('')
const error         = ref('')
const warning       = ref('')
const packRewardsEl = ref(null)
const initialPacks  = ref([])

// options
const ctoonOptions  = ref([])
const bgOptions     = ref([])

// loading state
const pending       = ref(true)
const fetchError    = ref(null)

const pooledEnabled   = ref(false)
const poolUniqueCount = ref(1)
const poolItems       = ref([{ ctoonName: '', weight: 1 }])
function addPoolItem() { poolItems.value.push({ ctoonName: '', weight: 1 }) }
function removePoolItem(i) { poolItems.value.splice(i,1) }

// helpers
function findCtoon(name) {
  return ctoonOptions.value.find(ct => ct.name === name)
}

// backgrounds state + helpers
const bgRewards = ref([{ bgLabel: '' }])
function findBg(value) {
  const v = (value ?? '').trim()
  return bgOptions.value.find(b => b.label === v || b.id === v)
}
function addBgReward() { bgRewards.value.push({ bgLabel: '' }) }
function removeBgReward(i) { bgRewards.value.splice(i,1) }

onMounted(async () => {
  try {
    // 1) fetch all cToon names/ids
    const ctoonRes = await fetch('/api/admin/list-ctoons', { credentials: 'include' })
    if (!ctoonRes.ok) throw new Error(await ctoonRes.text())
    ctoonOptions.value = await ctoonRes.json()

    // 2) fetch backgrounds options
    const resBgs = await fetch('/api/admin/list-backgrounds', { credentials: 'include' })
    if (resBgs.ok) bgOptions.value = await resBgs.json() // [{id,label,imagePath}]

    const target = Array.isArray(route.query.code) ? route.query.code[0] : route.query.code
    if (!target) throw new Error('No code specified')

    // 3) fetch the requested code
    const codesRes = await fetch(`/api/admin/codes?code=${encodeURIComponent(target)}`, { credentials: 'include' })
    if (!codesRes.ok) throw new Error(await codesRes.text())
    const payload = await codesRes.json()
    const items = Array.isArray(payload) ? payload : payload?.items
    if (!Array.isArray(items)) throw new Error('Unexpected codes response')
    const entry = items.find(c => c.code === target)
    if (!entry) throw new Error('Code not found')

    const pooledReward = entry.rewards.find(r => r.pooledUniqueCount && r.poolCtoons?.length)
    if (pooledReward) {
      pooledEnabled.value   = true
      poolUniqueCount.value = pooledReward.pooledUniqueCount
      poolItems.value = pooledReward.poolCtoons.map(p => {
        const found = ctoonOptions.value.find(ct => ct.id === p.ctoonId)
        return { ctoonName: found?.name || '', weight: p.weight || 1 }
      })
    } else {
      pooledEnabled.value = false
    }

    // populate form
    code.value      = entry.code
    maxClaims.value = entry.maxClaims
    isPublic.value  = entry.isPublic === true
    publicAfter.value = entry.publicAfter ? isoToCSTLocal(entry.publicAfter) : ''
    startsAt.value  = entry.startsAt ? isoToCSTLocal(entry.startsAt) : ''
    expiresAt.value = entry.expiresAt ? isoToCSTLocal(entry.expiresAt) : ''
    points.value    = entry.rewards.reduce((sum,r) => sum + (r.points||0), 0)

    // map existing backgrounds into UI, using label OR id so it round-trips
    bgRewards.value = entry.rewards.flatMap(r =>
      (r.backgrounds||[]).map(rb => {
        const found = bgOptions.value.find(b => b.id === rb.backgroundId)
        return { bgLabel: found?.label || found?.id || rb.backgroundId }
      })
    )
    if (!bgRewards.value.length) bgRewards.value = [{ bgLabel: '' }]

    // map existing cToon rewards
    ctoonRewards.value = entry.rewards.flatMap(r =>
      r.ctoons.map(rc => {
        const found = ctoonOptions.value.find(ct => ct.id === rc.ctoonId)
        return { ctoonName: found?.name||'', quantity: rc.quantity, endBonusAt: rc.endBonusAt ? isoToCSTLocal(rc.endBonusAt) : '' }
      })
    )
    if (ctoonRewards.value.length === 0) {
      ctoonRewards.value = [{ ctoonName: '', quantity: 1, endBonusAt: '' }]
    }

    // map existing pack rewards (summed across reward batches)
    {
      const sums = new Map()
      for (const r of entry.rewards) for (const pk of r.packs || []) sums.set(pk.packId, (sums.get(pk.packId) || 0) + pk.quantity)
      initialPacks.value = [...sums].map(([packId, quantity]) => ({ packId, quantity }))
    }

    // map existing prerequisites
    if (entry.prerequisites) {
      prereqCtoons.value = entry.prerequisites.map(p => {
        const found = ctoonOptions.value.find(ct => ct.id === p.ctoonId)
        return { ctoonName: found?.name||'' }
      })
    }
    if (entry.prereqMinOwned != null) {
      prereqPoolEnabled.value = true
      prereqMinOwned.value    = entry.prereqMinOwned
    }
    // Let the watchers triggered by loading run first, then start applying the Public After default.
    await nextTick()
    publicAfterDefaultReady.value = true
  } catch (e) {
    fetchError.value = e
  } finally {
    pending.value = false
  }
})

function addCtoonReward() { ctoonRewards.value.push({ ctoonName: '', quantity: 1, endBonusAt: '' }) }
function removeCtoonReward(i)  { ctoonRewards.value.splice(i,1) }
function addPrereqCtoon()       { prereqCtoons.value.push({ ctoonName: '' }) }
function removePrereqCtoon(i)   { prereqCtoons.value.splice(i,1) }
function filteredCtoons(input) {
  const v = (input || '').trim()
  if (v.length < 2) return []
  const low = v.toLowerCase()
  return ctoonOptions.value.filter(ct => ct.name.toLowerCase().includes(low))
}

const setNames = computed(() => {
  const seen = new Set()
  for (const ct of ctoonOptions.value) {
    const s = (ct.set || '').trim()
    if (s) seen.add(s)
  }
  return [...seen].sort()
})
function filteredSets(input) {
  const v = (input || '').trim().toLowerCase()
  if (v.length < 3) return []
  return setNames.value.filter(s => s.toLowerCase().includes(v))
}
function onSetSelected() {
  const v = setSearch.value.trim()
  if (!v) return
  const setName = setNames.value.find(s => s.toLowerCase() === v.toLowerCase())
  if (!setName) return
  const existingIds = new Set(
    prereqCtoons.value.map(p => findCtoon((p.ctoonName || '').trim())?.id).filter(Boolean)
  )
  const toAdd = ctoonOptions.value.filter(ct => (ct.set || '').trim() === setName && !existingIds.has(ct.id))
  const rows = prereqCtoons.value.filter(p => (p.ctoonName || '').trim())
  for (const ct of toAdd) rows.push({ ctoonName: ct.name })
  prereqCtoons.value = rows.length ? rows : [{ ctoonName: '' }]
  setSearch.value = ''
}

async function submitForm() {
  error.value = ''
  warning.value = ''

  if (maxClaims.value < 1) {
    error.value = 'Max Claims must be at least 1.'
    return
  }
  const startsIso = cstLocalToISO(startsAt.value)

  let expiresIso = null
  if (expiresAt.value) {
    const dt = new Date(expiresAt.value)
    if (isNaN(dt)) { error.value = 'Invalid expiration date.'; return }
    expiresIso = dt.toISOString()
  }

  const validCtoons = []
  for (const r of ctoonRewards.value) {
    const name = (r.ctoonName||'').trim()
    if (!name || r.quantity < 1) continue
    const found = ctoonOptions.value.find(ct => ct.name === name)
    if (!found) { error.value = `Unrecognized cToon: “${name}”`; return }
    validCtoons.push({ ctoonId: found.id, quantity: r.quantity })
  }

  const validPrereqs = []
  for (const p of prereqCtoons.value) {
    const name = (p.ctoonName||'').trim()
    if (!name) continue
    const found = ctoonOptions.value.find(ct => ct.name === name)
    if (!found) { error.value = `Unrecognized prerequisite cToon: “${name}”`; return }
    validPrereqs.push({ ctoonId: found.id })
  }

  if (prereqPoolEnabled.value) {
    if (validPrereqs.length === 0) {
      error.value = 'Add at least one prerequisite cToon to use the ownership pool option.'
      return
    }
    if (!Number.isInteger(prereqMinOwned.value) || prereqMinOwned.value < 1) {
      error.value = 'Number of cToons to own must be at least 1.'
      return
    }
    if (prereqMinOwned.value > validPrereqs.length) {
      error.value = 'Number of cToons to own cannot exceed the number of prerequisite cToons.'
      return
    }
  }

  // Build backgrounds payload *now* so it reflects current selections
  const backgroundsPayload = bgRewards.value
    .map(r => {
      const v = (r.bgLabel || '').trim()
      if (!v) return null
      const match = bgOptions.value.find(b => b.label === v || b.id === v)
      if (!match) { error.value = `Unrecognized background: “${v}”`; throw new Error(error.value) }
      return { backgroundId: match.id }
    })
    .filter(Boolean)

  const packResult = packRewardsEl.value?.toPayload() || { ok: true, packs: [] }
  if (!packResult.ok) { error.value = packResult.error; return }

  // build either fixed cToons or pooled
  let rewardBlock = { points: points.value, backgrounds: backgroundsPayload, packs: packResult.packs }

  if (pooledEnabled.value) {
    const validPool = []
    for (const r of poolItems.value) {
      const name = (r.ctoonName || '').trim()
      if (!name) continue
      const match = ctoonOptions.value.find(ct => ct.name === name)
      if (!match) { error.value = `Unrecognized cToon in pool: “${name}”`; return }
      validPool.push({ ctoonId: match.id, weight: Number(r.weight) || 1 })
    }
    if (validPool.length === 0) { error.value = 'Add at least one cToon to the pool.'; return }
    if (poolUniqueCount.value < 1) { error.value = 'Number to give out must be at least 1.'; return }
    if (poolUniqueCount.value > validPool.length) { error.value = 'Number to give out cannot exceed pool size.'; return }
    rewardBlock.pool = { uniqueCount: poolUniqueCount.value, items: validPool }
  } else {
    const startsDateObj = startsIso ? new Date(startsIso) : null
    const nowDate = new Date()
    const endBonusMin = startsDateObj && startsDateObj > nowDate ? startsDateObj : nowDate
    const expiresDateObj = expiresIso ? new Date(expiresIso) : null
    const warnings = []

    const validCtoons = []
    for (const r of ctoonRewards.value) {
      const name = (r.ctoonName||'').trim()
      if (!name || r.quantity < 1) continue
      const found = ctoonOptions.value.find(ct => ct.name === name)
      if (!found) { error.value = `Unrecognized cToon: “${name}”`; return }

      let endBonusIso = null
      if (r.endBonusAt) {
        endBonusIso = cstLocalToISO(r.endBonusAt)
        const ebDate = new Date(endBonusIso)
        if (isNaN(ebDate.getTime())) { error.value = `Invalid End Bonus Date/Time for “${name}”.`; return }
        if (ebDate <= endBonusMin) {
          error.value = `End Bonus Date/Time for “${name}” must be after the code's start date/time and after now.`
          return
        }
        if (expiresDateObj && ebDate > expiresDateObj) {
          warnings.push(`“${name}”'s End Bonus Date/Time is after the code's Expires At — the code will stop working first, so this bonus window will never take effect.`)
        }
      }

      validCtoons.push({ ctoonId: found.id, quantity: r.quantity, endBonusAt: endBonusIso })
    }
    rewardBlock.ctoons = validCtoons
    warning.value = warnings.join(' ')
  }

  const payload = {
    code: code.value.trim(),
    maxClaims: maxClaims.value,
    isPublic: isPublic.value === true,
    // A private code has no marquee slot to delay, so unticking the box also clears the time.
    publicAfter: isPublic.value === true ? cstLocalToISO(publicAfter.value) : null,
    prerequisites: validPrereqs,
    prereqMinOwned: prereqPoolEnabled.value ? prereqMinOwned.value : null,
    startsAt: startsIso,
    expiresAt: expiresIso,
    rewards: [rewardBlock]
  }

  // Debug (optional)
  // console.log('PUT payload.rewards[0].backgrounds:', payload.rewards[0].backgrounds)

  try {
    const res = await fetch('/api/admin/codes', {
      method: 'PUT', credentials: 'include', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    })
    if (!res.ok) throw new Error(await res.text())
    // Reload the site-wide marquee (composables/usePublicCodes.js) so the admin sees this save
    // take effect now instead of at the marquee's next poll. Other open tabs catch up within a minute.
    refreshNuxtData('public-codes-marquee').catch(() => {})
    router.push('/admin/codes')
  } catch (e) {
    error.value = e.message || 'Failed to save'
  }
}
</script>

<style scoped>
.max-w-2xl { max-width: 640px }
</style>
