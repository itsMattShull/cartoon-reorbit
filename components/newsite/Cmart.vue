<template>
  <div class="cmart" ref="cmartEl">

    <!-- ── Toast notification ───────────────────────────────────── -->
    <Teleport to="body">
      <div v-if="toast.visible" class="cmart-toast" :class="toast.type" :style="{ top: toast.top + 'px', left: toast.left + 'px' }">
        {{ toast.message }}
      </div>
    </Teleport>

    <!-- ── Pack opening overlay (shared: components/PackOpenOverlay.vue) ───────── -->
    <PackOpenOverlay
      v-if="openingUserPackId"
      :key="openingUserPackId"
      :user-pack-id="openingUserPackId"
      :pack="openingPack"
      error-hint="Your pack is safe — open it any time from My Collection > Packs."
      @close="closeOverlay"
    />

    <!-- ── Pack preview modal ─────────────────────────────────────── -->
    <Teleport to="body">
      <div v-if="packPreviewVisible" class="pack-preview-overlay" @click.self="packPreviewVisible = false">
        <div class="pack-preview-card">
          <button class="pack-overlay-close" @click="packPreviewVisible = false">✕</button>
          <p class="pack-preview-name">{{ packPreviewPack?.name }}</p>
          <label class="pack-preview-hide-owned">
            <input v-model="hideOwnedInPreview" type="checkbox" />
            Hide Owned
          </label>
          <div
            v-for="(list, rarity) in previewGroupedByRarity"
            :key="rarity"
            class="pack-preview-rarity-group"
          >
            <h3 class="pack-preview-rarity-title">{{ rarity }}</h3>
            <p class="pack-preview-rarity-prob">
              {{ previewRarityProbMap[rarity] ?? 0 }}% chance to receive
              {{ previewRarityCountMap[rarity] ?? 0 }} cToon(s)
            </p>
            <p v-if="hideOwnedInPreview && !list.length" class="pack-preview-all-owned">You own every {{ rarity }} cToon in this pack!</p>
            <div v-else class="pack-preview-ctoon-grid">
              <div
                v-for="item in list"
                :key="item.ctoonId"
                class="pack-preview-ctoon-card"
              >
                <span
                  class="owned-badge"
                  :class="originalOwnedSet.has(item.ctoonId) ? 'owned-badge--owned' : 'owned-badge--unowned'"
                >{{ originalOwnedSet.has(item.ctoonId) ? 'Owned' : 'Unowned' }}</span>
                <span v-if="item.inCmart === false" class="pack-exclusive-badge pack-exclusive-badge--preview">Pack Exclusive</span>
                <CtoonImage v-if="item.assetPath" :ctoon="item" :alt="item.name" class="pack-preview-ctoon-img" />
                <SecondEditionOverlay :ctoon="item" />
                <p class="pack-preview-ctoon-name">{{ item.name }}</p>
                <p class="pack-preview-ctoon-weight">{{ item.weight }}% chance</p>
              </div>
            </div>
          </div>
          <p class="pack-price-line pack-price-line--preview">
            {{ displayPrice(packBasePrice(packPreviewPack)).toLocaleString() }} pts
            <span
              v-if="packPreviewPack && displayPrice(packBasePrice(packPreviewPack)) !== packPreviewPack.price"
              class="pack-price-original"
            >{{ packPreviewPack.price.toLocaleString() }}</span>
          </p>
          <div class="pack-buy-row pack-buy-row--preview">
            <GreenButton
              class="pack-preview-buy-btn"
              :disabled="buyingPackIds.includes(packPreviewPack?.id)"
              @click="packPreviewVisible = false; buyPack(packPreviewPack)"
            >{{ buyingPackIds.includes(packPreviewPack?.id) ? 'Purchasing…' : 'Buy & Open' }}</GreenButton>
            <BlueButton
              class="pack-preview-buy-btn pack-preview-buy-btn--keep"
              :disabled="buyingPackIds.includes(packPreviewPack?.id)"
              @click="packPreviewVisible = false; buyPack(packPreviewPack, { open: false })"
            >{{ buyingPackIds.includes(packPreviewPack?.id) ? 'Purchasing…' : 'Buy' }}</BlueButton>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- ── Section nav (moved here from the sidebar) ───────────────── -->
    <div class="cm-nav">
      <GreenButton :active="cmartTab === 'ctoons'" @click="cmartTab = 'ctoons'">cToons</GreenButton>
      <GreenButton :active="cmartTab === 'packs'" @click="cmartTab = 'packs'">Packs</GreenButton>
      <GreenButton :active="cmartTab === 'upgrades'" @click="cmartTab = 'upgrades'">Upgrades</GreenButton>
      <GreenButton
        v-if="holidayEvent"
        :active="cmartTab === 'holiday'"
        @click="cmartTab = 'holiday'"
      >{{ holidayEvent.name }}</GreenButton>

      <!-- Page controls (cToons tab only), right-aligned in the nav row -->
      <div v-if="showPagination" class="cm-pager cm-pager--top">
        <GreenButton class="cm-pager-btn" :disabled="currentPage <= 1" @click="prevPage">Previous</GreenButton>
        <span class="cm-pager-info">{{ currentPage }} / {{ totalPages }}</span>
        <GreenButton class="cm-pager-btn" :disabled="currentPage >= totalPages" @click="nextPage">Next</GreenButton>
      </div>
    </div>

    <!-- ── Header bar ────────────────────────────────────────────── -->
    <div class="cmart-header">Cartoon ReOrbit cMart</div>
    <div v-if="cmartHalfPriceEnabled" class="cmart-sale-banner">🏷️ 50% Off Sale! All prices are half price.</div>

    <!-- ── Active Sale banner — floats over the top-right corner of the
         whole panel (overlapping the header), positioned here (rather than
         inside .cmart-grid) so it isn't clipped by that scroll container ── -->
    <div v-if="cmartTab === 'ctoons' && !loading && activeSale" class="sale-banner">
      <CtoonImage
        v-if="activeSale.imagePath && !saleImageFailed"
        :ctoon="activeSale" :src="activeSale.imagePath"
        :alt="activeSale.name"
        class="sale-banner-img"
        @error="saleImageFailed = true" />
      <div v-else class="sale-banner-title sale-banner-title--fallback">🔥 {{ activeSale.name }}</div>
    </div>

    <!-- ── cToons grid ───────────────────────────────────────────── -->
    <div v-if="cmartTab === 'ctoons'" class="cmart-grid" ref="gridEl">
      <!-- ── Active Sale showcase (sits above the cards grid, sized to its
           own content — not a grid item, see .cmart-grid CSS note) ────── -->
      <div v-if="!loading && activeSale" class="sale-showcase">
        <div class="sale-grid">
            <ShortCard
              v-for="item in activeSale.items"
              :key="'sale-' + item.ctoon.id"
              :style="isSaleItemSoldOut(item)
                ? { '--sc-footer-left-width': '100%', '--sc-footer-right-width': '0%' }
                : {}"
            >
              <template #header>
                <div class="card-header-wrap" @click.stop="openInfo(item.ctoon)">
                  <CtoonImage
                    v-if="item.ctoon.assetPath"
                    :ctoon="item.ctoon"
                    :alt="item.ctoon.name"
                    class="card-img" />
                  <SecondEditionOverlay :ctoon="item.ctoon" />
                  <span
                    class="owned-badge"
                    :class="originalOwnedSet.has(item.ctoon.id) ? 'owned-badge--owned' : 'owned-badge--unowned'"
                  >{{ originalOwnedSet.has(item.ctoon.id) ? 'Owned' : 'Unowned' }}</span>
                </div>
              </template>
              <template #middle>
                <div class="card-middle-row">
                  <span class="card-name">{{ item.ctoon.name }}</span>
                  <span
                    class="rarity-badge"
                    :style="{ background: rarityInfo(item.ctoon.rarity).bg, color: rarityInfo(item.ctoon.rarity).fg }"
                    :title="item.ctoon.rarity"
                  >{{ rarityInfo(item.ctoon.rarity).label }}</span>
                </div>
              </template>
              <template #footer-left>
                <span v-if="isSaleItemSoldOut(item)" class="card-sold-out">Sold Out</span>
                <span v-else class="card-price sale-price-stack">
                  <span class="sale-price-now">{{ item.price.toLocaleString() }} pts</span>
                  <span v-if="item.price !== item.ctoon.price" class="pack-price-original">{{ item.ctoon.price.toLocaleString() }}</span>
                </span>
              </template>
              <template #footer-right>
                <button
                  v-if="!isSaleItemSoldOut(item) && saleIsUpcoming"
                  class="card-countdown"
                  disabled
                >
                  {{ formatSaleCountdown() }}
                </button>
                <GreenButton
                  v-else-if="!isSaleItemSoldOut(item)"
                  class="card-buy"
                  :disabled="buyingIds.includes(item.ctoon.id)"
                  @click="buy(item.ctoon, item.price)"
                >
                  {{ buyingIds.includes(item.ctoon.id) ? '…' : 'Buy' }}
                </GreenButton>
              </template>
            </ShortCard>
        </div>
      </div>

      <div v-if="loading" class="cmart-cards-grid">
        <ShortCard v-for="n in 100" :key="'skel-' + n" class="skel-card">
          <template #header><div class="skel-img" /></template>
          <template #middle><div class="skel-line skel-name" /></template>
          <template #footer-left><div class="skel-line skel-price" /></template>
          <template #footer-right><div class="skel-line skel-btn" /></template>
        </ShortCard>
      </div>
      <div v-else-if="!ctoons.length" class="cmart-status">No cToons available.</div>
      <div v-else class="cmart-cards-grid">
        <ShortCard
          v-for="c in pagedCtoons"
          :key="c.id"
          :style="isSoldOut(c) && !hasCountdown(c)
            ? { '--sc-footer-left-width': '100%', '--sc-footer-right-width': '0%' }
            : {}"
        >
          <template #header>
            <div class="card-header-wrap" @click.stop="openInfo(c)">
              <CtoonImage
                v-if="c.assetPath"
                :ctoon="c"
                :alt="c.name"
                class="card-img" />
              <SecondEditionOverlay :ctoon="c" />
              <span
                class="owned-badge"
                :class="originalOwnedSet.has(c.id) ? 'owned-badge--owned' : 'owned-badge--unowned'"
              >{{ originalOwnedSet.has(c.id) ? 'Owned' : 'Unowned' }}</span>
              <img
                v-if="isGoingFast(c)"
                src="/images/goingfast.png"
                alt="Going fast"
                class="going-fast-badge"
              />
            </div>
          </template>
          <template #middle>
            <div class="card-middle-row">
              <span class="card-name">{{ c.name }}</span>
              <span
                class="rarity-badge"
                :style="{ background: rarityInfo(c.rarity).bg, color: rarityInfo(c.rarity).fg }"
                :title="c.rarity"
              >{{ rarityInfo(c.rarity).label }}</span>
            </div>
          </template>
          <template #footer-left>
            <span v-if="isSoldOut(c) && !hasCountdown(c)" class="card-sold-out">Sold Out</span>
            <template v-else>
              <span class="card-price" :class="{ 'card-price--sale': cmartHalfPriceEnabled }">{{ displayPrice(c.price).toLocaleString() }} pts</span>
            </template>
          </template>
          <template #footer-right>
            <template v-if="!isSoldOut(c) || hasCountdown(c)">
              <button
                v-if="hasCountdown(c)"
                class="card-countdown"
                disabled
              >
                {{ formatCountdown(c) }}
              </button>
              <GreenButton
                v-else
                class="card-buy"
                :disabled="buyingIds.includes(c.id)"
                @click="buy(c)"
              >
                {{ buyingIds.includes(c.id) ? '…' : 'Buy' }}
              </GreenButton>
            </template>
          </template>
        </ShortCard>
      </div>

      <div v-if="showPagination" class="cm-pager cm-pager--bottom">
        <GreenButton class="cm-pager-btn" :disabled="currentPage <= 1" @click="prevPage">Previous</GreenButton>
        <span class="cm-pager-info">{{ currentPage }} / {{ totalPages }}</span>
        <GreenButton class="cm-pager-btn" :disabled="currentPage >= totalPages" @click="nextPage">Next</GreenButton>
      </div>
    </div>

    <!-- ── Packs grid ────────────────────────────────────────────── -->
    <div v-else-if="cmartTab === 'packs'" class="packs-grid">
      <template v-if="packsLoading">
        <div v-for="n in 6" :key="'pskel-' + n" class="pack-card pack-card-skel">
          <div class="skel-line" style="height:14px;width:70%;margin-bottom:8px" />
          <div class="skel-img" style="height:100px;border-radius:6px;margin-bottom:8px" />
          <div class="skel-line" style="height:10px;width:90%;margin-bottom:4px" />
          <div class="skel-line" style="height:10px;width:80%;margin-bottom:4px" />
          <div class="skel-line" style="height:24px;width:100%;margin-top:auto;border-radius:4px" />
        </div>
      </template>
      <div v-else-if="!packs.length" class="cmart-status">No packs available.</div>
      <template v-else>
        <div
          v-for="pack in packs"
          :key="pack.id"
          class="pack-card"
        >
          <p class="pack-name">{{ pack.name }}</p>
          <CtoonImage v-if="pack.imagePath" :ctoon="pack" :src="pack.imagePath" class="pack-img pack-img--clickable" :alt="pack.name" @click="openPackPreview(pack)" />
          <ul class="pack-rarity-list">
            <li v-for="r in pack.rarityConfigs" :key="r.rarity">
              <strong>{{ r.rarity }}:</strong> {{ r.probabilityPercent }}% — {{ r.count }} cToon(s)
            </li>
          </ul>
          <p class="pack-price-line">
            {{ displayPrice(packBasePrice(pack)).toLocaleString() }} pts
            <span
              v-if="displayPrice(packBasePrice(pack)) !== pack.price"
              class="pack-price-original"
            >{{ pack.price.toLocaleString() }}</span>
          </p>
          <!-- Two ways to buy: open it right now (the unwrap), or just keep it sealed in My Collection > Packs -->
          <div class="pack-buy-row">
            <GreenButton
              class="pack-buy-btn"
              :disabled="buyingPackIds.includes(pack.id)"
              @click="buyPack(pack)"
            >{{ buyingPackIds.includes(pack.id) ? 'Purchasing…' : 'Buy & Open' }}</GreenButton>
            <BlueButton
              class="pack-buy-btn pack-buy-btn--keep"
              :disabled="buyingPackIds.includes(pack.id)"
              @click="buyPack(pack, { open: false })"
            >{{ buyingPackIds.includes(pack.id) ? 'Purchasing…' : 'Buy' }}</BlueButton>
          </div>
        </div>
      </template>
    </div>

    <!-- ── Upgrades ──────────────────────────────────────────────── -->
    <div v-else-if="cmartTab === 'upgrades'" class="upgrade-grid">
      <div class="upgrade-card">
        <p class="upgrade-name">Additional cZone</p>
        <p class="upgrade-desc">
          Add another cZone to your account so you can build and manage more than one.
        </p>
        <p class="upgrade-count">You currently have {{ additionalCzones }} additional cZone{{ additionalCzones === 1 ? '' : 's' }}.</p>
        <GreenButton
          class="upgrade-buy-btn"
          :disabled="buyingCzone"
          @click="buyCzone"
        >
          <template v-if="buyingCzone">Purchasing…</template>
          <template v-else>Buy for {{ nextCzoneCost.toLocaleString() }} pts</template>
        </GreenButton>
      </div>

      <!-- cMoon battle HP/Stamina upgrades — admin-configured, see AdminCMoonBattleUpgrades.vue.
           Permanent for this cMoon until the player prestiges, at which point they reset (see
           cmoonPrestige.js's own comment) and can be bought again. -->
      <div v-for="u in battleUpgrades" :key="u.id" class="upgrade-card">
        <p class="upgrade-name">{{ u.name }} <span class="upgrade-stat-tag">{{ u.stat === 'STAMINA' ? 'Stamina' : 'HP' }}</span></p>
        <p v-if="u.description" class="upgrade-desc">{{ u.description }}</p>
        <p class="upgrade-desc">+{{ u.amount }} {{ u.stat === 'STAMINA' ? 'stamina' : 'HP' }}, permanently (until you prestige).</p>
        <p class="upgrade-count">Purchased {{ u.timesPurchased }}/{{ u.purchaseLimit }} time{{ u.purchaseLimit === 1 ? '' : 's' }}.</p>
        <GreenButton
          class="upgrade-buy-btn"
          :disabled="buyingUpgradeIds.includes(u.id) || u.timesPurchased >= u.purchaseLimit"
          @click="buyBattleUpgrade(u)"
        >
          <template v-if="buyingUpgradeIds.includes(u.id)">Purchasing…</template>
          <template v-else-if="u.timesPurchased >= u.purchaseLimit">Maxed out</template>
          <template v-else>Buy for {{ u.price.toLocaleString() }} pts</template>
        </GreenButton>
      </div>
    </div>

    <!-- ── Holiday Event cToons ─────────────────────────────────────── -->
    <div v-else-if="cmartTab === 'holiday'" class="cmart-grid">
      <div v-if="holidayLoading" class="cmart-cards-grid">
        <ShortCard v-for="n in 10" :key="'hskel-' + n" class="skel-card">
          <template #header><div class="skel-img" /></template>
          <template #middle><div class="skel-line skel-name" /></template>
          <template #footer-left><div class="skel-line skel-price" /></template>
          <template #footer-right><div class="skel-line skel-btn" /></template>
        </ShortCard>
      </div>
      <div v-else-if="!holidayEvent || !holidayEvent.shopCtoons.length" class="cmart-status">No holiday cToons available.</div>
      <div v-else class="cmart-cards-grid">
        <ShortCard
          v-for="c in holidayEvent.shopCtoons"
          :key="c.id"
          :style="isHolidaySoldOut(c)
            ? { '--sc-footer-left-width': '100%', '--sc-footer-right-width': '0%' }
            : {}"
        >
          <template #header>
            <div class="card-header-wrap" @click.stop="openInfo(c)">
              <CtoonImage
                v-if="c.assetPath"
                :ctoon="c"
                :alt="c.name"
                class="card-img" />
              <SecondEditionOverlay :ctoon="c" />
              <span
                class="owned-badge"
                :class="originalOwnedSet.has(c.id) ? 'owned-badge--owned' : 'owned-badge--unowned'"
              >{{ originalOwnedSet.has(c.id) ? 'Owned' : 'Unowned' }}</span>
            </div>
          </template>
          <template #middle>
            <div class="card-middle-row">
              <span class="card-name">{{ c.name }}</span>
              <span
                class="rarity-badge"
                :style="{ background: rarityInfo(c.rarity).bg, color: rarityInfo(c.rarity).fg }"
                :title="c.rarity"
              >{{ rarityInfo(c.rarity).label }}</span>
            </div>
          </template>
          <template #footer-left>
            <span v-if="isHolidaySoldOut(c)" class="card-sold-out">Sold Out</span>
            <div v-else class="card-price-stack">
              <span class="card-price" :class="{ 'card-price--sale': cmartHalfPriceEnabled }">{{ displayPrice(c.price).toLocaleString() }} pts</span>
              <span v-if="c.dailyLimit != null" class="card-daily-count">{{ Math.min(c.boughtToday, c.dailyLimit) }}/{{ c.dailyLimit }} today</span>
            </div>
          </template>
          <template #footer-right>
            <GreenButton
              v-if="!isHolidaySoldOut(c)"
              class="card-buy"
              :class="{ 'card-buy--limit': isHolidayLimitReached(c) }"
              :disabled="buyingIds.includes(c.id) || isHolidayLimitReached(c)"
              @click="buy(c)"
            >
              {{ isHolidayLimitReached(c) ? 'Limit reached' : buyingIds.includes(c.id) ? '…' : 'Buy' }}
            </GreenButton>
          </template>
        </ShortCard>
      </div>
    </div>

  </div>
</template>

<script setup>
import CtoonImage from '@/components/CtoonImage.vue'
import PackOpenOverlay from '@/components/PackOpenOverlay.vue'
const RARITY_ORDER = {
  'common': 0, 'uncommon': 1, 'rare': 2, 'very rare': 3,
  'crazy rare': 4, 'prize only': 5, 'code only': 6, 'auction only': 7,
}

const RARITIES_MAP = {
  'common':       { label: 'C',  bg: '#6b7280', fg: '#fff'    },
  'uncommon':     { label: 'U',  bg: '#e5e7eb', fg: '#111'    },
  'rare':         { label: 'R',  bg: '#16a34a', fg: '#fff'    },
  'very rare':    { label: 'VR', bg: '#2563eb', fg: '#fff'    },
  'crazy rare':   { label: 'CR', bg: '#7c3aed', fg: '#fff'    },
  'prize only':   { label: 'PO', bg: '#111',    fg: '#e5e7eb' },
  'code only':    { label: 'CO', bg: '#ea580c', fg: '#fff'    },
  'auction only': { label: 'AO', bg: '#eab308', fg: '#111'    },
}

function rarityInfo(rarity) {
  return RARITIES_MAP[(rarity || '').toLowerCase()] || { label: '?', bg: '#aaaaaa', fg: '#fff' }
}

const ctoonModal = useCtoonModal()
function openInfo(c) {
  ctoonModal.open({ ctoonId: c.id, assetPath: c.assetPath, name: c.name, context: { source: 'market' } })
}

const { user, fetchSelf } = useAuth()
const cmartTab   = useState('newSiteCmartTab', () => 'ctoons')
const allCtoons  = useState('cmartCtoons', () => [])
const loading    = ref(true)
const buyingIds  = ref([])
const cmartEl    = ref(null)
const gridEl     = ref(null)
const filter     = useNewSiteCtoonFilter()
const aFilters   = useAuctionHouseFilters()

// Lazily loaded list of ctoonIds the user has wishlisted (for the Wishlist pill)
const wishlistCtoonIds = ref([])
let wishlistLoaded = false
async function loadWishlist() {
  if (wishlistLoaded) return
  try {
    const items = await $fetch('/api/wishlist')
    wishlistCtoonIds.value = Array.isArray(items) ? items.map(i => i?.id).filter(Boolean) : []
  } finally {
    wishlistLoaded = true
  }
}
watch(() => aFilters.value.wishlistOnly, val => { if (val) loadWishlist() })

// ── Half-price setting ─────────────────────────────────────────
const cmartHalfPriceEnabled = ref(false)

function displayPrice(originalPrice) {
  return cmartHalfPriceEnabled.value ? Math.floor(originalPrice / 2) : originalPrice
}

// ── Upgrades: additional cZone ──────────────────────────────────
const firstAdditionalCzoneCost      = ref(25000)
const subsequentAdditionalCzoneCost = ref(50000)
const buyingCzone = ref(false)

const additionalCzones = computed(() => user.value?.additionalCzones ?? 0)
const nextCzoneCost = computed(() =>
  additionalCzones.value < 1 ? firstAdditionalCzoneCost.value : subsequentAdditionalCzoneCost.value
)

async function buyCzone() {
  if (buyingCzone.value) return
  const cost = nextCzoneCost.value
  if (user.value && user.value.points < cost) {
    showToast(`Not enough points — this upgrade costs ${cost.toLocaleString()} pts.`, 'error')
    return
  }
  buyingCzone.value = true
  try {
    await $fetch('/api/cmart/czones/buy', { method: 'POST' })
    showToast('Additional cZone added!', 'success')
    await fetchSelf({ force: true })
  } catch (err) {
    showToast(describePurchaseError(err, 'upgrade'), 'error')
  } finally {
    buyingCzone.value = false
  }
}

// ── Upgrades: cMoon battle HP/Stamina upgrades ───────────────────
const battleUpgrades = ref([])
const buyingUpgradeIds = ref([])

async function loadBattleUpgrades() {
  try {
    const res = await $fetch('/api/cmart/battle-upgrades')
    battleUpgrades.value = Array.isArray(res?.upgrades) ? res.upgrades : []
  } catch (err) {
    console.error('Cmart: failed to load battle upgrades', err)
  }
}

async function buyBattleUpgrade(u) {
  if (buyingUpgradeIds.value.includes(u.id) || u.timesPurchased >= u.purchaseLimit) return
  if (user.value && user.value.points < u.price) {
    showToast(`Not enough points — this upgrade costs ${u.price.toLocaleString()} pts.`, 'error')
    return
  }
  buyingUpgradeIds.value = [...buyingUpgradeIds.value, u.id]
  try {
    await $fetch(`/api/cmart/battle-upgrades/${u.id}/buy`, { method: 'POST' })
    showToast(`${u.name} purchased!`, 'success')
    await Promise.all([loadBattleUpgrades(), fetchSelf({ force: true })])
  } catch (err) {
    showToast(describePurchaseError(err, 'upgrade'), 'error')
  } finally {
    buyingUpgradeIds.value = buyingUpgradeIds.value.filter(id => id !== u.id)
  }
}

// ── Holiday Event cToons ────────────────────────────────────────
const holidayEvent   = ref(null)
const holidayLoading = ref(true)

function isHolidaySoldOut(c) {
  return c.quantity != null && c.minted >= c.quantity
}

function isHolidayLimitReached(c) {
  return c.dailyLimit != null && c.boughtToday >= c.dailyLimit
}

async function loadHolidayEvent() {
  try {
    holidayEvent.value = await $fetch('/api/holiday/active')
  } catch (err) {
    console.error('Cmart: failed to load holiday event', err)
    holidayEvent.value = null
  } finally {
    holidayLoading.value = false
  }
}

// Packs decay in price over time server-side; use the decayed price
// (effectivePrice) as the basis for display/half-price, falling back to
// the base price if it hasn't been fetched yet.
function packBasePrice(pack) {
  return pack?.effectivePrice ?? pack?.price ?? 0
}

// ── Packs state ──────────────────────────────────────────────
const packs          = ref([])
const packsLoading   = ref(false)
const buyingPackIds  = ref([])

// ── Pack opening state ────────────────────────────────────────
// The unwrap + reveal live in components/PackOpenOverlay.vue, which makes the open request itself.
const openingUserPackId = ref(null)
const openingPack       = ref(null)
const ownedCtoonIds     = ref([])

// ── Pack preview modal ────────────────────────────────────────
const packPreviewVisible = ref(false)
const packPreviewPack    = ref(null)
const packPreviewLoading = ref(false)

// Remembered across visits in this browser — a per-viewer convenience, not state the server
// needs to know about. Odds/probabilities below are never filtered by it (previewRarityProbMap/
// previewRarityCountMap read packPreviewPack directly) — only which cToons are SHOWN changes.
const HIDE_OWNED_PREVIEW_KEY = 'cmart-hide-owned-preview'
const hideOwnedInPreview = ref(false)
try { hideOwnedInPreview.value = localStorage.getItem(HIDE_OWNED_PREVIEW_KEY) === '1' } catch {}
watch(hideOwnedInPreview, (v) => {
  try { localStorage.setItem(HIDE_OWNED_PREVIEW_KEY, v ? '1' : '0') } catch {}
})

// Every rarity the pack actually has, unfiltered — so a rarity group's title/odds still show
// even when "Hide Owned" leaves it with nothing to display (see previewGroupedByRarity below).
const previewGroupsAll = computed(() => {
  if (!packPreviewPack.value?.ctoonOptions) return {}
  return packPreviewPack.value.ctoonOptions.reduce((acc, o) => {
    ;(acc[o.rarity] = acc[o.rarity] || []).push(o)
    return acc
  }, {})
})

const previewGroupedByRarity = computed(() => {
  if (!hideOwnedInPreview.value) return previewGroupsAll.value
  const out = {}
  for (const [rarity, list] of Object.entries(previewGroupsAll.value)) {
    out[rarity] = list.filter(o => !originalOwnedSet.value.has(o.ctoonId))
  }
  return out
})

const previewRarityProbMap = computed(() => {
  const map = {}
  for (const rc of packPreviewPack.value?.rarityConfigs || []) map[rc.rarity] = rc.probabilityPercent
  return map
})

const previewRarityCountMap = computed(() => {
  const map = {}
  for (const rc of packPreviewPack.value?.rarityConfigs || []) map[rc.rarity] = rc.count
  return map
})

async function openPackPreview(pack) {
  if (packPreviewLoading.value) return
  packPreviewLoading.value = true
  try {
    packPreviewPack.value    = await $fetch('/api/cmart/packs/' + pack.id)
    packPreviewVisible.value = true
  } catch (err) {
    console.error('Failed to load pack details', err)
    showToast('Failed to load pack details', 'error')
  } finally {
    packPreviewLoading.value = false
  }
}

const originalOwnedSet = computed(() => new Set(ownedCtoonIds.value))

// ── Active Sale showcase ─────────────────────────────────────
const activeSale = ref(null)
const saleImageFailed = ref(false)

function isSaleItemSoldOut(item) {
  const c = item.ctoon
  return c.quantity != null && c.totalMinted >= c.quantity
}

// True while the featured sale hasn't started yet (server sends it up to 24h
// ahead of startAt so the showcase can display a countdown instead of Buy).
const saleIsUpcoming = computed(() => {
  if (!activeSale.value?.startAt) return false
  return new Date(activeSale.value.startAt).getTime() > nowTs.value
})

function formatSaleCountdown() {
  if (!activeSale.value?.startAt) return ''
  const ms = new Date(activeSale.value.startAt).getTime() - nowTs.value
  if (ms <= 0) return ''

  const totalSec = Math.floor(ms / 1000)
  if (ms >= 60 * 60 * 1000) {
    const h = Math.floor(totalSec / 3600)
    const m = Math.floor((totalSec % 3600) / 60)
    return `${h}h ${m}m`
  }
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}m ${s}s`
}

// Fires a one-off refresh right as the featured sale's startAt passes, so the
// countdown button swaps to Buy promptly instead of waiting on the 60s poll.
let _saleTransitionTimer = null
function scheduleSaleTransition() {
  if (_saleTransitionTimer) clearTimeout(_saleTransitionTimer)
  const startTs = activeSale.value?.startAt ? new Date(activeSale.value.startAt).getTime() : null
  if (!startTs || startTs <= Date.now()) return

  _saleTransitionTimer = setTimeout(async () => {
    await loadActiveSale()
    try {
      allCtoons.value = await $fetch('/api/cmart')
    } catch {}
  }, Math.max(startTs - Date.now() + 1000, 1000))
}

async function loadActiveSale() {
  try {
    const sale = await $fetch('/api/cmart/active-sale')
    if (sale?.id !== activeSale.value?.id) saleImageFailed.value = false
    activeSale.value = sale
    scheduleSaleTransition()
  } catch (err) {
    console.error('Cmart: failed to load active sale', err)
  }
}

// ── Reactive clock for countdowns ────────────────────────────
const nowTs = ref(Date.now())
let _tick = null
let _refreshTimer = null
let _saleRefreshTimer = null

// Only Defined Number Limit cToons have a 2-phase cap guard.
// Returns the currently-active cap: initialCap before finalReleaseAt, full
// quantity after.  Time-Based Limit cToons simply return their raw quantity
// (or Infinity when unlimited) so they are never artificially capped.
function currentAllowedCap(c) {
  if (c.quantity == null) return Infinity
  if (c.mintLimitType !== 'defined') return Number(c.quantity)
  const finalAt = c.finalReleaseAt ? new Date(c.finalReleaseAt).getTime() : null
  const beforeFinal = finalAt ? nowTs.value < finalAt : false
  const initCap = Number(c.initialCap ?? 0)
  return beforeFinal ? (initCap || 0) : Number(c.quantity)
}

function isSoldOut(c) {
  if (c.quantity == null) return false
  if (c.mintLimitType === 'defined') {
    // Defined Number Limit: respect the 2-phase cap guard
    return c.totalMinted >= currentAllowedCap(c)
  }
  // Time-Based Limit: no phase cap — check raw quantity only
  return c.totalMinted >= c.quantity
}

function hasCountdown(c) {
  if (!c.nextReleaseAt) return false
  return new Date(c.nextReleaseAt).getTime() > nowTs.value
}

// Mirrors the infocard's "Going Fast" condition (10 or fewer left), using the
// same totalMinted-based remaining-count math isSoldOut() already uses here,
// rather than the per-cToon highestMint aggregate the single-cToon modal
// endpoint computes — the sold-out/countdown states in this grid already run
// on totalMinted, and this keeps the three states derived from one source.
function isGoingFast(c) {
  if (isSoldOut(c) || hasCountdown(c)) return false
  if (typeof c.quantity !== 'number' || typeof c.totalMinted !== 'number') return false
  const remaining = c.quantity - c.totalMinted
  return remaining > 0 && remaining <= 10
}

function formatCountdown(c) {
  if (!c.nextReleaseAt) return ''
  const ms = new Date(c.nextReleaseAt).getTime() - nowTs.value
  if (ms <= 0) return ''

  const totalSec = Math.floor(ms / 1000)

  if (ms >= 60 * 60 * 1000) {
    const h = Math.floor(totalSec / 3600)
    const m = Math.floor((totalSec % 3600) / 60)
    return `${h}h ${m}m`
  } else {
    const m = Math.floor(totalSec / 60)
    const s = totalSec % 60
    return `${m}m ${s}s`
  }
}

function scheduleNextRefresh() {
  if (_refreshTimer) clearTimeout(_refreshTimer)

  const upcoming = allCtoons.value
    .filter(c => c.nextReleaseAt)
    .map(c => new Date(c.nextReleaseAt).getTime())
    .filter(t => t > Date.now())

  if (!upcoming.length) return

  const earliest = Math.min(...upcoming)
  const delay = Math.max(earliest - Date.now() + 1000, 1000)

  _refreshTimer = setTimeout(async () => {
    try {
      allCtoons.value = await $fetch('/api/cmart')
      scheduleNextRefresh()
    } catch (err) {
      console.error('Cmart: failed to refresh', err)
    }
  }, delay)
}

const ctoons = computed(() => {
  const f = filter.value
  let list = allCtoons.value

  if (f.name)
    list = list.filter(c => c.name.toLowerCase().includes(f.name.toLowerCase()))

  if (f.rarities.length)
    list = list.filter(c => f.rarities.includes((c.rarity || '').toLowerCase()))

  if (f.series)
    list = list.filter(c => c.series === f.series)

  if (f.set)
    list = list.filter(c => c.set === f.set)

  if (f.priceMin !== '')
    list = list.filter(c => c.price >= Number(f.priceMin))

  if (f.priceMax !== '')
    list = list.filter(c => c.price <= Number(f.priceMax))

  if (f.hideUnavailable)
    list = list.filter(c => !c.nextReleaseAt && !(c.quantity != null && c.totalMinted >= c.quantity))

  if (aFilters.value.gtoonsOnly)
    list = list.filter(c => c.isGtoon || c.isOgGtoon)

  if (aFilters.value.notGtoonsOnly)
    list = list.filter(c => !c.isGtoon && !c.isOgGtoon)

  if (aFilters.value.wishlistOnly) {
    const wishSet = new Set(wishlistCtoonIds.value)
    list = list.filter(c => wishSet.has(c.id))
  }

  if (aFilters.value.selectedOwned === 'owned')
    list = list.filter(c => originalOwnedSet.value.has(c.id))
  else if (aFilters.value.selectedOwned === 'unowned')
    list = list.filter(c => !originalOwnedSet.value.has(c.id))

  const byReleaseDateDesc = (a, b) => {
    const at = a.releaseDate ? new Date(a.releaseDate).getTime() : 0
    const bt = b.releaseDate ? new Date(b.releaseDate).getTime() : 0
    return bt - at
  }
  const byRarity = (a, b) => {
    const ar = RARITY_ORDER[(a.rarity || '').toLowerCase()] ?? 99
    const br = RARITY_ORDER[(b.rarity || '').toLowerCase()] ?? 99
    return ar - br
  }
  const byName = (a, b) => (a.name || '').localeCompare(b.name || '')
  const tieBrk = (a, b) => byReleaseDateDesc(a, b) || byRarity(a, b) || byName(a, b)

  list = [...list].sort((a, b) => {
    if (f.sortField === 'releaseDate') {
      const ad = a.releaseDate ? new Date(a.releaseDate).getTime() : 0
      const bd = b.releaseDate ? new Date(b.releaseDate).getTime() : 0
      const dateCmp = (f.sortAsc ? 1 : -1) * (ad - bd)
      return dateCmp !== 0 ? dateCmp : byRarity(a, b) || byName(a, b)
    }
    if (f.sortField === 'price') {
      const cmp = a.price - b.price
      return (f.sortAsc ? cmp : -cmp) || tieBrk(a, b)
    }
    if (f.sortField === 'rarity') {
      const cmp = byRarity(a, b)
      return (f.sortAsc ? cmp : -cmp) || byReleaseDateDesc(a, b) || byName(a, b)
    }
    // name
    const cmp = byName(a, b)
    return (f.sortAsc ? cmp : -cmp) || tieBrk(a, b)
  })

  return list
})

// ── Pagination (client-side, 100 cToons per page) ───────────────
const PAGE_SIZE   = 100
const currentPage = ref(1)
const totalPages  = computed(() => Math.max(1, Math.ceil(ctoons.value.length / PAGE_SIZE)))
const pagedCtoons = computed(() => {
  const start = (currentPage.value - 1) * PAGE_SIZE
  return ctoons.value.slice(start, start + PAGE_SIZE)
})
const showPagination = computed(() =>
  cmartTab.value === 'ctoons' && !loading.value && ctoons.value.length > PAGE_SIZE
)

function goToPage(n) {
  const clamped = Math.min(Math.max(1, n), totalPages.value)
  if (clamped === currentPage.value) return
  currentPage.value = clamped
  nextTick(() => { if (gridEl.value) gridEl.value.scrollTop = 0 })
}
function prevPage() { goToPage(currentPage.value - 1) }
function nextPage() { goToPage(currentPage.value + 1) }

// Back to page 1 whenever the filters/sort change; also keep the page in
// range if the list shrinks (e.g. a refresh after a purchase).
watch([filter, aFilters], () => { currentPage.value = 1 }, { deep: true })
watch(totalPages, n => { if (currentPage.value > n) currentPage.value = n })

const toast = reactive({ visible: false, message: '', type: 'success', top: 0, left: 0 })
let toastTimer = null

function showToast(message, type = 'success') {
  if (toastTimer) clearTimeout(toastTimer)
  const rect = cmartEl.value?.closest('.main-content')?.getBoundingClientRect()
  // Clamp to the top of the viewport so the toast is always visible even
  // when the page has been scrolled down (e.g. on mobile, where the whole
  // page scrolls and main-content's top can move off-screen).
  toast.top  = Math.max(rect ? rect.top + 16 : 16, 16)
  toast.left = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
  toast.message = message
  toast.type    = type
  toast.visible = true
  toastTimer = setTimeout(() => { toast.visible = false }, 2000)
}

async function loadOwnedCtoonIds() {
  try {
    const res = await $fetch('/api/cmart/self/owned', { credentials: 'include' })
    ownedCtoonIds.value = Array.isArray(res?.ownedCtoonIds) ? res.ownedCtoonIds : []
  } catch {
    ownedCtoonIds.value = []
  }
}

async function fetchPacks() {
  packsLoading.value = true
  try {
    packs.value = await $fetch('/api/cmart/packs')
  } catch (err) {
    console.error('Cmart: failed to load packs', err)
  } finally {
    packsLoading.value = false
  }
}

onMounted(async () => {
  try {
    const [ctoonRes, upgradesRes] = await Promise.all([
      $fetch('/api/cmart'),
      $fetch('/api/cmart/upgrades-config').catch(() => ({})),
      loadActiveSale(),
      loadHolidayEvent(),
      loadBattleUpgrades(),
    ])
    allCtoons.value = ctoonRes
    cmartHalfPriceEnabled.value = upgradesRes?.cmartHalfPriceEnabled === true
    firstAdditionalCzoneCost.value      = upgradesRes?.firstAdditionalCzoneCost      ?? firstAdditionalCzoneCost.value
    subsequentAdditionalCzoneCost.value = upgradesRes?.subsequentAdditionalCzoneCost ?? subsequentAdditionalCzoneCost.value
    scheduleNextRefresh()
  } catch (err) {
    console.error('Cmart: failed to load', err)
  } finally {
    loading.value = false
  }
  await fetchPacks()
  await loadOwnedCtoonIds()
  _tick = setInterval(() => { nowTs.value = Date.now() }, 1000)
  // The Sale's start/end boundary isn't tied to any cToon's own release timer,
  // so it needs its own light poll (separate from scheduleNextRefresh) to pick
  // up a sale starting/ending mid-session.
  _saleRefreshTimer = setInterval(async () => {
    await loadActiveSale()
    await loadHolidayEvent()
    try {
      allCtoons.value = await $fetch('/api/cmart')
    } catch {}
  }, 60000)
})

onUnmounted(() => {
  if (_tick) clearInterval(_tick)
  if (_refreshTimer) clearTimeout(_refreshTimer)
  if (_saleRefreshTimer) clearInterval(_saleRefreshTimer)
  if (_saleTransitionTimer) clearTimeout(_saleTransitionTimer)
})

function describePurchaseError(err, kind = 'cToon') {
  const status = err?.statusCode || err?.response?.status || err?.data?.statusCode
  const raw   = err?.data?.statusMessage || err?.statusMessage || err?.message || ''
  const low   = raw.toLowerCase()

  if (status === 401 || /not authenticated|unauthorized/.test(low)) {
    return 'You need to be signed in to make a purchase.'
  }
  if (/not enough available points|insufficient points/.test(low)) {
    return `Not enough available points — some of your points may be locked in active trades or auctions.`
  }
  if (status === 429 || /daily limit/.test(low)) {
    return raw || 'Daily purchase limit reached (resets at 8pm CST).'
  }
  if (/not released/.test(low)) {
    return `This ${kind} has not been released yet.`
  }
  if (/holiday item/.test(low)) {
    return 'This item can only be minted while its holiday event is active.'
  }
  if (/initial window sold out/.test(low)) {
    return 'The initial release is sold out — please wait for the final release.'
  }
  if (/sold out/.test(low)) {
    return `This ${kind} is sold out.`
  }
  if (/minting period/.test(low)) {
    return `The minting period for this ${kind} has ended.`
  }
  if (/purchase limit/.test(low)) {
    return raw
  }
  if (status === 404 || /not for sale|not found|invalid or not-for-sale/.test(low)) {
    return `This ${kind} is no longer available for purchase.`
  }
  if (status === 400 && /missing|required/.test(low)) {
    return `Something went wrong sending the purchase request. Please refresh and try again.`
  }
  return raw || `Couldn't complete the ${kind} purchase. Please try again.`
}

async function buy(ctoon, priceOverride = null) {
  if (buyingIds.value.includes(ctoon.id)) return
  // priceOverride is used for Sale showcase purchases (the sale price, not the
  // normal displayPrice()/half-price calculation) — the server always resolves
  // the authoritative charge itself regardless of what's sent here.
  const price = priceOverride != null ? priceOverride : displayPrice(ctoon.price)
  if (user.value && user.value.points < price) {
    showToast(`Not enough points — this cToon costs ${price.toLocaleString()} pts.`, 'error')
    return
  }
  buyingIds.value = [...buyingIds.value, ctoon.id]

  try {
    await $fetch('/api/cmart/buy', {
      method: 'POST',
      body: { ctoonId: ctoon.id },
    })
    showToast(`${ctoon.name} purchased!`, 'success')
    const [ctoonRes] = await Promise.all([
      $fetch('/api/cmart'),
      fetchSelf({ force: true }),
      loadOwnedCtoonIds(),
      loadActiveSale(),
      loadHolidayEvent()
    ])
    allCtoons.value = ctoonRes
    scheduleNextRefresh()
  } catch (err) {
    showToast(describePurchaseError(err, 'cToon'), 'error')
  } finally {
    buyingIds.value = buyingIds.value.filter(id => id !== ctoon.id)
  }
}

// ── Pack buying ───────────────────────────────────────────────
// `open: true` (default, "Buy & Open") plays the unwrap straight away; `open: false` ("Buy") just keeps the sealed pack in
// My Collection > Packs for later — or to trade or auction. Both make the same purchase.
async function buyPack(pack, { open = true } = {}) {
  if (buyingPackIds.value.includes(pack.id)) return
  const price = displayPrice(packBasePrice(pack))
  if (user.value && user.value.points < price) {
    showToast(`Not enough points — this pack costs ${price.toLocaleString()} pts.`, 'error')
    return
  }
  buyingPackIds.value = [...buyingPackIds.value, pack.id]

  try {
    const res = await $fetch('/api/cmart/packs/buy', {
      method: 'POST',
      body: { packId: pack.id },
    })

    if (open) {
      // The purchase created a sealed pack; the overlay opens it (POST /api/packs/open). If that fails the pack simply
      // stays sealed in My Collection > Packs — the player never loses it.
      openingPack.value       = pack
      openingUserPackId.value = res.userPackId
    } else {
      showToast(`${pack.name} added to My Collection › Packs.`, 'success')
      fetchPacks() // the pack may have just sold out of cMart
    }

    await fetchSelf({ force: true })
    await loadOwnedCtoonIds()
  } catch (err) {
    showToast(describePurchaseError(err, 'pack'), 'error')
  } finally {
    buyingPackIds.value = buyingPackIds.value.filter(id => id !== pack.id)
  }
}

async function closeOverlay() {
  openingUserPackId.value = null
  openingPack.value       = null
  await fetchPacks()
  await loadOwnedCtoonIds()
}
</script>

<style scoped>
.cmart {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: white;
  box-sizing: border-box;
  overflow: hidden;
  position: relative;

  --img-scale: 0.7;
}

.cm-nav {
  display: flex;
  flex-direction: row;
  gap: 6px;
  padding: 6px;
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
  background: var(--bg-color);
}

.cmart-header {
  flex-shrink: 0;
  width: 100%;
  line-height: 1.2;
  padding: 10px 0 12px;
  overflow: hidden;
  text-align: center;
  font-size: 1.6rem;
  font-weight: bold;
  color: #ffffff;
  background: var(--OrbitLightBlue);
  box-sizing: border-box;
}

/* ── Pagination ──────────────────────────────────────────────── */
.cm-pager {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.cm-pager--top {
  margin-left: auto;
}

.cm-pager--bottom {
  justify-content: center;
  padding: 10px 0 6px;
  background: var(--bg-color);
  margin-top: 4px;
  border-radius: 6px;
}

.cm-pager-btn {
  white-space: nowrap;
}

.cm-pager-info {
  font-size: 0.75rem;
  font-weight: bold;
  color: #fff;
  min-width: 48px;
  text-align: center;
  white-space: nowrap;
}

/* ── Sale showcase ───────────────────────────────────────────── */
.sale-showcase {
  flex-shrink: 0;
  padding: 6px;
  margin-bottom: 4px;
  border-radius: 8px;
  background: var(--OrbitDarkBlue, #336699);
  border-bottom: 2px solid var(--OrbitLightBlue, #3399CC);
}

/* Floats over the top-right corner of the whole panel, overlapping the
   header bar, rather than being scoped to the sale showcase box below it
   (which scrolls out of view inside .cmart-grid) — the badge is sized to
   its own natural image dimensions. Positioned relative to .cmart. */
.sale-banner {
  --sale-banner-top: 5px;
  position: absolute;
  top: var(--sale-banner-top);
  right: -6px;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  transform: rotate(10deg);
  pointer-events: none;
}

.sale-banner-img {
  display: block;
  width: auto;
  height: auto;
  max-width: 200px;
  max-height: 160px;
}

.sale-banner-title {
  padding: 4px 8px;
  text-align: center;
  font-size: 1rem;
  font-weight: bold;
  color: #fff;
  background: rgba(0, 0, 0, 0.35);
}

.sale-banner-title--fallback {
  border-radius: 6px;
  padding: 14px 8px;
  font-size: 1.15rem;
}

.sale-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  grid-auto-rows: var(--shortcard-height);
  gap: 4px;
  flex-shrink: 0;
}

.sale-price-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.15;
}

.sale-price-now {
  font-size: 0.75rem;
  color: #ffd700;
  white-space: nowrap;
}

.cmart-sale-banner {
  flex-shrink: 0;
  width: 100%;
  text-align: center;
  font-size: 0.7rem;
  font-weight: bold;
  color: #fff;
  background: #b91c1c;
  padding: 2px 4px;
  box-sizing: border-box;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-price--sale {
  color: #ffd700;
}

.pack-price-original {
  text-decoration: line-through;
  opacity: 0.6;
  font-size: 0.65em;
  margin-left: 3px;
}

/* ── cToons grid ─────────────────────────────────────────────── */
/* .cmart-grid is just the scroll container (flex column) so the sale
   showcase can sit above the regular-cards grid, sized to its own natural
   content, while both still scroll away together. It used to be the grid
   itself with the sale-showcase as a full-width spanning grid item, but
   CSS Grid's "auto" row-track sizing badly under-measured that item's
   actual (deeply-nested, variable-row-count) content height, which then
   either clipped it or made it overlap the row below — a nested grid inside
   a flex column just isn't something Grid's intrinsic sizing handles well. */
.cmart-grid {
  flex: 1;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--OrbitLightBlue) transparent;
  display: flex;
  flex-direction: column;
  padding: 4px;
  box-sizing: border-box;
}

.cmart-cards-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  grid-auto-rows: var(--shortcard-height);
  grid-auto-flow: row;
  gap: 4px;
}

.cmart-cards-grid :deep(.sc) {
  width: 100%;
}

/* ── Packs grid ──────────────────────────────────────────────── */
.packs-grid {
  flex: 1;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--OrbitLightBlue) transparent;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  padding: 10px;
  box-sizing: border-box;
  align-content: start;
}

.pack-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  background: var(--OrbitDarkBlue);
  border-radius: 8px;
  padding: 10px 8px;
  box-sizing: border-box;
  gap: 6px;
}

.pack-card-skel {
  background: #1a3a58;
}

.pack-name {
  font-size: 0.8rem;
  font-weight: bold;
  color: #fff;
  text-align: center;
  margin: 0;
}

.pack-img {
  width: 100%;
  max-height: 90px;
  object-fit: contain;
  border-radius: 4px;
}

.pack-rarity-list {
  list-style: none;
  padding: 0;
  margin: 0;
  width: 100%;
  font-size: 0.6rem;
  color: #cce0ff;
  line-height: 1.4;
}

.pack-price-line {
  margin: auto 0 0;
  text-align: center;
  font-size: 0.78rem;
  font-weight: bold;
  color: #fff;
}
.pack-price-line--preview { margin: 8px 0 4px; font-size: 0.9rem; }

.pack-buy-row {
  display: flex;
  gap: 4px;
  width: 100%;
  margin-top: 4px;
}
.pack-buy-row--preview { margin-top: 0; }

.pack-buy-btn {
  flex: 1 1 0;
  min-width: 0;
  font-size: 0.7rem;
  padding: 4px 6px;
  white-space: nowrap;
}
/* The primary action (open now) gets the larger share; plain Buy is the quiet alternative. */
.pack-buy-btn--keep { flex: 0 1 38%; }

.pack-img--clickable {
  cursor: pointer;
  transition: opacity 0.15s;
}
.pack-img--clickable:hover {
  opacity: 0.8;
}

/* ── Upgrades grid ───────────────────────────────────────────── */
.upgrade-grid {
  flex: 1;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--OrbitLightBlue) transparent;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  padding: 10px;
  box-sizing: border-box;
  align-content: start;
}

.upgrade-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  background: var(--OrbitDarkBlue);
  border-radius: 8px;
  padding: 14px 10px;
  box-sizing: border-box;
  gap: 8px;
  text-align: center;
}

.upgrade-name {
  font-size: 0.9rem;
  font-weight: bold;
  color: #fff;
  margin: 0;
}

.upgrade-stat-tag {
  display: inline-block;
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  vertical-align: middle;
}

.upgrade-desc {
  font-size: 0.7rem;
  color: #cce0ff;
  margin: 0;
  line-height: 1.4;
}

.upgrade-count {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.7);
  margin: 0;
}

.upgrade-buy-btn {
  width: 100%;
  margin-top: auto;
  font-size: 0.75rem;
  padding: 6px 8px;
  white-space: nowrap;
}

/* ── Pack preview modal ──────────────────────────────────────── */
:global(.pack-preview-overlay) {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.8);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  overflow-y: auto;
}

:global(.pack-preview-card) {
  position: relative;
  background: var(--OrbitDarkBlue, #003466);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 12px;
  padding: 24px;
  width: 100%;
  max-width: 640px;
  max-height: 90vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 14px;
  color: #fff;
  scrollbar-width: thin;
  scrollbar-color: rgba(255,255,255,0.2) transparent;
}

.pack-preview-name {
  font-size: 1rem;
  font-weight: bold;
  text-align: center;
  color: #fff;
  margin: 0;
}

.pack-preview-hide-owned {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: center;
  font-size: 0.78rem;
  color: rgba(255, 255, 255, 0.85);
  cursor: pointer;
}

.pack-preview-all-owned {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.55);
  font-style: italic;
  margin: 0;
}

.pack-preview-rarity-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pack-preview-rarity-title {
  font-size: 0.85rem;
  font-weight: bold;
  color: #cce0ff;
  margin: 0;
}

.pack-preview-rarity-prob {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.55);
  margin: 0;
}

.pack-preview-ctoon-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.pack-preview-ctoon-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  padding: 8px 6px 6px;
  gap: 3px;
}

.pack-preview-ctoon-img {
  width: 70px;
  height: 70px;
  object-fit: contain;
  margin-top: 14px;
  image-rendering: pixelated;
}

.pack-preview-ctoon-name {
  font-size: 0.65rem;
  font-weight: bold;
  text-align: center;
  color: #fff;
  margin: 0;
}

.pack-preview-ctoon-weight {
  font-size: 0.6rem;
  color: rgba(255, 255, 255, 0.5);
  margin: 0;
}

.pack-preview-buy-btn {
  flex: 1 1 0;
  min-width: 0;
  min-height: 44px;
  font-size: 0.8rem;
}
.pack-preview-buy-btn--keep { flex: 0 1 38%; }

/* Tap targets on a phone: both buy buttons are real purchases. */
@media (max-width: 768px) {
  .pack-buy-btn { min-height: 44px; font-size: 0.8rem; }
}

/* The opening overlay's styles live in components/PackOpenOverlay.vue. These two badge rules stay: the pack PREVIEW
   modal above still uses them. */
:global(.pack-overlay-close) {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 44px;
  height: 44px;
  background: none;
  border: none;
  font-size: 1.2rem;
  cursor: pointer;
  color: #555;
  line-height: 1;
}

:global(.pack-exclusive-badge) {
  position: absolute;
  top: 6px;
  right: 6px;
  background: #7c3aed;
  color: #fff;
  font-size: 0.56rem;
  font-weight: bold;
  padding: 2px 5px;
  border-radius: 10px;
  text-align: right;
}

:global(.pack-exclusive-badge--preview) {
  top: 4px;
  right: auto;
  left: 4px;
  text-align: left;
}

/* ── Toast ───────────────────────────────────────────────────── */
:global(.cmart-toast) {
  position: fixed;
  transform: translateX(-50%);
  text-align: center;
  font-size: 0.8rem;
  font-weight: bold;
  padding: 10px 20px;
  border-radius: 8px;
  z-index: 9999;
  pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  animation: toast-in 0.2s ease;
  white-space: nowrap;
}

:global(.cmart-toast.success) {
  background: #1a6a30;
  color: #aaffbb;
  border: 1px solid #2a8a40;
}

:global(.cmart-toast.error) {
  background: #6a1a1a;
  color: #ffaaaa;
  border: 1px solid #8a2a2a;
}

@keyframes toast-in {
  from { opacity: 0; transform: translateX(-50%) translateY(-8px); }
  to   { opacity: 1; transform: translateX(-50%) translateY(0); }
}

@media (max-width: 768px) {
  .cmart-cards-grid {
    grid-template-columns: repeat(3, 1fr);
    grid-auto-rows: auto;
  }

  .cmart-cards-grid :deep(.sc) {
    width: 100%;
    height: auto;
    aspect-ratio: 3 / 4;
  }

  .packs-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .upgrade-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .pack-preview-ctoon-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .sale-grid {
    grid-template-columns: repeat(3, 1fr);
    grid-auto-rows: auto;
  }

  .sale-grid :deep(.sc) {
    width: 100%;
    height: auto;
    aspect-ratio: 3 / 4;
  }

  .sale-banner {
    --sale-banner-top: 41px;
  }

  .sale-banner-img {
    max-width: 130px;
    max-height: 110px;
  }

  .sale-banner-title {
    font-size: 0.85rem;
  }
}

/* ── Skeleton loaders ────────────────────────────────────────── */
@keyframes skel-shimmer {
  0%   { background-position: -200% 0; }
  100% { background-position:  200% 0; }
}

.skel-img,
.skel-line {
  background: linear-gradient(90deg, #1a3a5a 25%, #2a5a8a 50%, #1a3a5a 75%);
  background-size: 200% 100%;
  animation: skel-shimmer 1.4s ease-in-out infinite;
  border-radius: 3px;
}

.skel-img {
  width: 100%;
  height: 100%;
}

.skel-name {
  width: 70%;
  height: 8px;
}

.skel-price {
  width: 60%;
  height: 8px;
  margin-left: 4px;
}

.skel-btn {
  width: 80%;
  height: 14px;
  border-radius: 4px;
}

/* ── Status ──────────────────────────────────────────────────── */
.cmart-status {
  grid-column: 1 / -1;
  text-align: center;
  color: #336699;
  font-size: 2rem;
  padding: 20px;
}

/* ── Card contents ───────────────────────────────────────────── */
:deep(.sc) {
  cursor: default;
}

.card-middle-row {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.rarity-badge {
  position: absolute;
  right: 0;
  font-size: 0.55rem;
  font-weight: bold;
  padding: 1px 3px;
  border-radius: 3px;
  white-space: nowrap;
  flex-shrink: 0;
  line-height: 1.2;
}

.card-header-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  cursor: pointer;
}

.card-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  transform: scale(var(--img-scale));
}

.owned-badge {
  position: absolute;
  top: 4px;
  right: 4px;
  font-size: 0.5rem;
  font-weight: bold;
  padding: 1px 4px;
  border-radius: 3px;
  line-height: 1.4;
  pointer-events: none;
}

.owned-badge--owned {
  background: #16a34a;
  color: #fff;
}

.owned-badge--unowned {
  background: rgba(0, 0, 0, 0.55);
  color: rgba(255, 255, 255, 0.75);
}

.going-fast-badge {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 34px;
  height: 34px;
  object-fit: contain;
  pointer-events: none;
}

.card-name {
  font-size: 0.8rem;
  line-height: 1;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
  max-width: calc(100% - 24px);
}

.card-price {
  font-size: 0.8rem;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1;
  padding: 0 2px;
  width: 100%;
  text-align: center;
}

.card-price-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
}

.card-daily-count {
  font-size: 0.65rem;
  color: #fff;
  opacity: 0.85;
  white-space: nowrap;
  line-height: 1;
}

.card-buy--limit {
  font-size: 0.6rem;
  white-space: normal;
  line-height: 1.05;
}

.card-sold-out {
  font-size: 0.8rem;
  font-weight: bold;
  color: #ffaaaa;
  white-space: nowrap;
  width: 100%;
  text-align: center;
  line-height: 1;
}

.card-buy {
  width: 100%;
  height: 100%;
  padding: 0;
  font-size: 0.8rem;
  border-radius: 4px;
}

.card-countdown {
  width: 100%;
  height: 100%;
  padding: 0;
  font-size: 0.7rem;
  font-weight: bold;
  border-radius: 4px;
  border: 1px solid #1a4a7a;
  background: rgba(0, 0, 0, 0.25);
  color: rgba(255, 255, 255, 0.75);
  cursor: default;
  white-space: nowrap;
}
</style>
