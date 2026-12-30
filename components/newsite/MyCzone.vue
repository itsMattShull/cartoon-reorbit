<template>
  <div class="myczone">

    <!-- ── Henry Orbit's Recyclon — the Official account's own cZone page doubles as the
         Recyclon display (see server/api/czone/[username].get.js's own "derived zone-0 view"
         comment): this header names what zone 1 actually shows, since nothing else on the page
         would otherwise explain why a grid of seemingly-random cToons sits there. ── -->
    <h2 v-if="viewedOwner?.isReOrbitRecyclon" ref="recyclonHeaderEl" class="cz-recyclon-header">Recyclon</h2>

    <!-- ── Frame: wraps topbar+canvas+bottombar as one unit so the cMoon-affinity border/glow
         can style the whole cZone container, not just the canvas's own edge. The two cosmetics
         render very differently: GLOW is still a purely additive INSET box-shadow ring on an
         ::after pseudo-element — painted entirely inside this element's existing box, so a
         glowing cZone is pixel-for-pixel the same size as one without, recalcScale() needs no
         reserve for it, and it can never be clipped by an ancestor's overflow:hidden. BORDER
         instead RECOLORS cz-topbar's and cz-bottombar's own existing backgrounds directly (no
         extra height added above the topbar or below the bottombar — they keep their normal
         size) and insets cz-canvas-outer horizontally only, letterboxed on the left/right by
         cz-frame's own background showing through in the gap — recalcScale() DOES reserve WIDTH
         for that inset (see the `scale`/recalcScale comments in the script), but not height.
         Border and glow are meant to be mutually exclusive (the equip endpoints each clear the
         other's field), so normally at most one of these two modifier classes is applied — each
         reads its OWN full set of custom properties (--cz-border-* / --cz-glow-*, see
         czFrameCosmeticStyle) rather than sharing one namespace. Every customizable value
         (color, thickness, glow radius, opacity, pulse speed) comes from the admin-authored
         CZoneEffect the owner's affinity level granted them — see prisma/schema.prisma's
         CZoneEffect model and server/utils/czoneEffect.js. ── -->
    <div
      class="cz-frame"
      ref="frameEl"
      :class="{ 'cz-frame--bordered': displayedBorder, 'cz-frame--glowing': displayedGlow }"
      :style="czFrameCosmeticStyle"
    >

    <!-- ── Top bar ─────────────────────────────────────────── -->
    <div class="cz-topbar" ref="topbarEl">
      <div class="cz-topbar-left">
        <OrangeButton v-if="canEditZone" @click="toggleBuild">
          {{ cz.buildMode ? 'Exit Build' : 'Build' }}
        </OrangeButton>
        <NuxtLink v-else-if="viewedUsername" :to="`/trade?username=${encodeURIComponent(viewedUsername)}`" style="text-decoration:none;display:contents;">
          <OrangeButton>Trade</OrangeButton>
        </NuxtLink>
        <template v-if="!isOwnZone && viewedUsername">
          <OrangeButton class="cz-wl-btn" @click="openWishlistModal">
            Wishlist ({{ wishlistCountDisplay }})
          </OrangeButton>
          <OrangeButton class="cz-wl-btn" @click="openTradeListModal">
            Trade List ({{ tradeListCountDisplay }})
          </OrangeButton>
        </template>
        <OrangeButton v-if="viewedOwner?.isReOrbitRecyclon" class="cz-wl-btn" :disabled="emptyPending" @click="emptyRecyclon">
          {{ emptyPending ? 'Emptying…' : 'Empty' }}
        </OrangeButton>
        <template v-for="(zone, i) in cz.zones" :key="i">
          <button
            v-if="!zoneLoading && (cz.buildMode || zone.toons.length > 0)"
            class="cz-zone-tab" :class="{ active: cz.activeZone === i }"
            @click="cz.activeZone = i"
          >{{ i + 1 }}</button>
        </template>

        <GreenButton v-if="!isOwnZone" v-show="!cz.buildMode" class="cz-myczone-btn" @click="goToMyCzone">My cZone</GreenButton>
      </div>
      <div class="cz-topbar-right" ref="topbarRightEl">
        <!-- "cZone Options" — replaces the old standalone Art Mode button. Art Mode (any
             viewer) always shows; the Border/Glow pickers (formerly their own topbar buttons,
             see cz-cosmetic-option below) only show for the owner, and only when they own at
             least one of that cosmetic — same conditions as before, just relocated here. -->
        <div class="cz-options" v-show="!cz.buildMode">
          <button
            type="button"
            class="cz-options-btn"
            :class="{ active: optionsOpen }"
            :aria-expanded="optionsOpen ? 'true' : 'false'"
            @click="optionsOpen = !optionsOpen"
          >
            <span class="cz-options-icon">⚙️</span>
            <span class="cz-options-label-text">cZone Options</span>
          </button>
          <div v-if="optionsOpen" class="cz-options-panel">
            <button
              type="button"
              class="cz-options-toggle"
              :class="{ active: artMode }"
              :aria-pressed="artMode ? 'true' : 'false'"
              @click="artMode = !artMode"
            >
              🎨 Art Mode: {{ artMode ? 'On' : 'Off' }}
            </button>

            <template v-if="isOwnZone && ownedBorders.length">
              <div class="cz-options-label">🔲 Border (Zone {{ cz.activeZone + 1 }}): {{ displayedBorder ? displayedBorder.name : 'None' }}</div>
              <div class="cz-options-choices">
                <button
                  type="button"
                  class="cz-cosmetic-option"
                  :class="{ active: !activeZoneBorderCMoonId }"
                  @click="setBorder(null)"
                >None</button>
                <button
                  v-for="b in ownedBorders" :key="b.cMoonId"
                  type="button"
                  class="cz-cosmetic-option"
                  :class="{ active: activeZoneBorderCMoonId === b.cMoonId }"
                  :style="{ '--cz-border-color': b.color }"
                  @click="setBorder(b.cMoonId)"
                >{{ b.name }}</button>
              </div>
            </template>

            <template v-if="isOwnZone && ownedGlows.length">
              <div class="cz-options-label">✨ Glow (Zone {{ cz.activeZone + 1 }}): {{ displayedGlow ? displayedGlow.name : 'None' }}</div>
              <div class="cz-options-choices">
                <button
                  type="button"
                  class="cz-cosmetic-option"
                  :class="{ active: !activeZoneGlowCMoonId }"
                  @click="setGlow(null)"
                >None</button>
                <button
                  v-for="g in ownedGlows" :key="g.cMoonId"
                  type="button"
                  class="cz-cosmetic-option"
                  :class="{ active: activeZoneGlowCMoonId === g.cMoonId }"
                  :style="{ '--cz-border-color': g.color }"
                  @click="setGlow(g.cMoonId)"
                >{{ g.name }}</button>
              </div>
            </template>

            <template v-if="isOwnZone && cz.zones.length > 1">
              <div class="cz-options-label">📌 Main cZone: {{ cz.mainZoneIndex + 1 }}</div>
              <div class="cz-options-choices">
                <button
                  v-for="(zone, i) in cz.zones" :key="i"
                  type="button"
                  class="cz-cosmetic-option"
                  :class="{ active: cz.mainZoneIndex === i }"
                  @click="setMainZone(i)"
                >{{ i + 1 }}</button>
              </div>
            </template>

            <!-- Cross-cZone navigation, not a viewing/customizing toggle for THIS zone like the
                 options above — still lives here since it's the one menu every viewer already
                 has open, rather than adding a second trigger elsewhere in the topbar. -->
            <button
              type="button"
              class="cz-options-toggle"
              @click="openFavoritesModal"
            >
              ⭐ Favorites
            </button>
          </div>
        </div>
        <div v-if="viewedUsername" v-show="!cz.buildMode" class="cz-fav-wrap">
          <button
            v-if="!isOwnZone"
            type="button"
            class="cz-fav-star"
            :class="{ active: isFavorited }"
            :aria-pressed="isFavorited ? 'true' : 'false'"
            :disabled="isTogglingFavorite"
            :title="isFavorited ? 'Remove from Favorites' : 'Add to Favorites'"
            @click="toggleFavorite"
          >{{ isFavorited ? '★' : '☆' }}</button>
          <span v-else class="cz-fav-star cz-fav-star--readonly" aria-hidden="true">☆</span>
          <span
            class="cz-fav-count"
            :title="`Favorited by ${favoriteCount} ${favoriteCount === 1 ? 'player' : 'players'}`"
            :aria-label="`Favorited by ${favoriteCount} ${favoriteCount === 1 ? 'player' : 'players'}`"
          >{{ favoriteCount }}</span>
        </div>
        <div class="cz-owner-info" v-if="zoneLoading || viewedOwner">
          <template v-if="zoneLoading">
            <div class="cz-owner-avatar cz-skeleton cz-skeleton-avatar"></div>
            <div class="cz-owner-label">
              <div class="cz-skeleton cz-skeleton-line cz-skeleton-username"></div>
              <div class="cz-skeleton cz-skeleton-line cz-skeleton-lastseen"></div>
            </div>
          </template>
          <template v-else>
            <img
              :src="`/avatars/${viewedOwner.avatar || 'default.png'}`"
              class="cz-owner-avatar"
            />
            <div class="cz-owner-label" ref="ownerLabelEl">
              <div>
                <span class="cz-owner-prefix">Owner</span> {{ viewedOwner.username }}
                <span v-if="viewedOwner.cMoonRankName" ref="ownerCMoonRankEl" class="cz-owner-cmoon-rank"> · {{ viewedOwner.cMoonRankName }}</span>
                <span
                  v-if="viewedOwner.prestigeLevel > 0"
                  class="cz-owner-prestige-badge"
                  :title="`Prestige ${viewedOwner.prestigeLevel} — has ascended ${viewedOwner.prestigeLevel} time${viewedOwner.prestigeLevel === 1 ? '' : 's'}`"
                >✦ Prestige {{ viewedOwner.prestigeLevel }}</span>
              </div>
              <div v-if="lastOnlineText || viewedOwner.cMoon" class="cz-owner-lastseen">
                <span v-if="lastOnlineText">{{ lastOnlineText }}</span>
                <span v-if="lastOnlineText && viewedOwner.cMoon"> · </span>
                <NuxtLink
                  v-if="viewedOwner.cMoon"
                  :to="`/cmoon/${viewedOwner.cMoon.id}`"
                  class="cz-owner-cmoon-link"
                >
                  <img
                    v-if="viewedOwner.cMoon.avatarPath"
                    :src="viewedOwner.cMoon.avatarPath"
                    class="cz-owner-cmoon-avatar"
                    alt=""
                  />
                  <span class="cz-owner-cmoon" :style="cMoonPillStyle(viewedOwner.cMoon.color)">{{ viewedOwner.cMoon.name }}</span>
                </NuxtLink>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- ── Canvas: outer reserves scaled layout, inner holds the 800×600 transform ──
         The cMoon-affinity border color itself now lives on cz-frame (the wrapper around
         topbar+canvas+bottombar, above), not here — see that div's comment for why. This outer
         box just reserves the scaled canvas footprint in layout flow. -->
    <div
      class="cz-canvas-outer"
      :style="outerScaleStyle"
    >
      <div class="cz-canvas-inner" :style="innerScaleStyle">
        <div
          class="cz-canvas"
          ref="canvasEl"
          :style="canvasStyle"
          @contextmenu.prevent="onContextMenu"
          @mousedown="onCanvasMouseDown"
          @touchstart="onCanvasTouchStart"
        >
          <div
            v-for="(toon, toonIdx) in currentZone.toons" :key="toon.id"
            class="cz-item"
            :class="{ 'is-dragging': isToonDragging(toon), 'is-viewable': !cz.buildMode, 'is-build': cz.buildMode, 'is-long-pressing': longPressToon?.toon?.id === toon.id, 'is-selected': selectedToonIds.has(toon.id), 'is-highlighted': toon.id === highlightedToonId }"
            :style="{ left: toon.x + 'px', top: toon.y + 'px', width: toonW(toon) + 'px', height: toonH(toon) + 'px' }"
            @click.stop="onToonClick(toon)"
            @mousedown="cz.buildMode && onItemMouseDown(toon, $event)"
            @touchstart="cz.buildMode && onItemTouchStart(toon, $event)"
            @contextmenu.prevent.stop="cz.buildMode && removeToon(toon)"
          >

            <!-- Original gToons render as the round card, centered inside the same placement box so the
                 saved size / position / rotation / layering all keep working. Static (no ambient loops). -->
            <div v-if="toon.isOgGtoon" class="cz-item-og" :title="toon.name">
              <GtoonCard
                :image-url="toon.assetPath"
                :value="toon.gtoonValue ?? 0"
                :color="toon.gtoonColor || 'SILVER'"
                :card-style="toon.gtoonCardStyle"
                :seed="String(toon.ctoonId || toon.name || '')"
                :alt="toon.name"
                effects="static"
              />
            </div>
            <img
              v-else
              :src="toon.assetPath" :alt="toon.name"
              class="cz-item-img"
              :title="toon.name"
              draggable="false"
              @load="e => onToonImgLoad(e, toon)"
            />
            <SecondEditionOverlay v-if="!cz.buildMode" :ctoon="toon" :respect-art-mode="true" />
            <div v-if="cz.buildMode" class="cz-item-btns" @mousedown.stop @touchstart.stop>
              <button
                v-if="!toon.locked"
                class="cz-bring-front-btn"
                title="Bring to front"
                @click.stop="bringToFrontToon(toonIdx)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M7 17h10M9 13h6M12 6v7M9 9l3-3 3 3" />
                </svg>
              </button>
              <button
                v-if="!toon.locked"
                class="cz-size-cycle-btn"
                :title="`Size: ${toon.sizeScale === 0.5 ? '50%' : toon.sizeScale === 2 ? '200%' : '100%'} — click to cycle`"
                @click.stop="cycleToonSize(toonIdx)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
              </button>
              <!-- Protects a carefully-placed toon from an accidental drag, scale-cycle, or
                   right-click/long-press delete while building — see onItemMouseDown,
                   onItemTouchStart, removeToon and onContextMenu's own guards. Always visible
                   (unlike the two buttons above, which only make sense on an unlocked toon) so
                   a locked toon can always be unlocked again. -->
              <button
                class="cz-lock-toggle-btn"
                :class="{ 'cz-lock-toggle-btn--on': toon.locked }"
                :title="toon.locked ? 'Unlock position' : 'Lock position — prevents moving, scaling or deleting'"
                @click.stop="toggleToonLock(toonIdx)"
              >
                <LockIcon :locked="!!toon.locked" :filled="!!toon.locked" />
              </button>
            </div>
          </div>

          <!-- ── Build-mode multi-select rubber-band box (desktop only) ── -->
          <div
            v-if="selectionBox"
            class="cz-selection-box"
            :style="selectionBoxStyle"
          ></div>

          <!-- ── cZone Search items (zone 0 only, visitor only) ── -->
          <template v-if="!cz.buildMode && cz.activeZone === 0 && !zoneLoading">
            <button
              v-for="item in czoneSearchItems"
              :key="item.key"
              type="button"
              class="czone-search-ctoon"
              :class="{ 'opacity-70 cursor-wait': item.isCapturing }"
              :style="{ position: 'absolute', top: item.y + 'px', left: item.x + 'px', width: item.size + 'px', height: item.size + 'px', zIndex: 60 }"
              @click="captureCzoneSearchItem(item)"
            >
              <CtoonImage :ctoon="item" :alt="item.name" class="czone-search-image" loading="lazy" />
            </button>
          </template>
        </div>
      </div>
    </div>

    <!-- ── Bottom bar ──────────────────────────────────────── -->
    <div class="cz-bottombar">
      <div class="cz-build-hint">
        <template v-if="cz.buildMode">
          <span class="cz-build-hint-desktop">Drag cToons from sidebar · Right-click canvas to remove</span>
          <span class="cz-build-hint-mobile">Tap sidebar to add · Hold 2s to remove</span>
        </template>
        <!-- Opens as a modal (Teleport, below) rather than an inline dropdown: this row sits at
             the very bottom of cz-frame's own overflow:hidden box, so a suggestion list anchored
             to it has nowhere to open into without being clipped. A modal sidesteps that
             entirely and reuses the same overlay pattern as the Wishlist/Trade List modals. -->
        <button
          v-else
          type="button"
          class="cz-search-btn"
          title="Search cZones by username"
          @click="openCzoneSearchModal"
        >
          <span class="cz-search-btn-icon">🔍</span>
          <span class="cz-search-btn-label">Search cZones</span>
        </button>
      </div>
      <div v-show="!cz.buildMode" class="cz-nav-buttons">
        <img src="/images/newsite/ten_left.gif"  class="cz-nav-btn" title="Previous 10" draggable="false" @click="navigate('previous10')" />
        <img src="/images/newsite/one_left.gif"  class="cz-nav-btn" title="Previous"    draggable="false" @click="navigate('previous')"   />
        <img src="/images/newsite/rand.gif"      class="cz-nav-btn" title="Random"      draggable="false" @click="navigate('random')"     />
        <img src="/images/newsite/one_right.gif" class="cz-nav-btn" title="Next"        draggable="false" @click="navigate('next')"        />
        <img src="/images/newsite/ten_right.gif" class="cz-nav-btn" title="Next 10"     draggable="false" @click="navigate('next10')"     />
      </div>
    </div>

    </div> <!-- /.cz-frame -->

    <!-- ── Ghost (global, for cross-component drag) ─────────── -->
    <Teleport to="body">
      <img
        v-if="cz.activeDrag"
        :src="cz.activeDrag.ctoon.assetPath"
        class="cz-ghost-global"
        :style="{ left: cz.ghostX + 'px', top: cz.ghostY + 'px' }"
        draggable="false"
      />

      <!-- ── cZone Search: capture modal ── -->
      <transition name="cz-fade">
        <div
          v-if="captureModalVisible"
          class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          @click.self="closeCaptureModal"
        >
          <div class="relative bg-white rounded-lg shadow-lg w-full max-w-md max-h-[90vh] flex flex-col text-gray-800">
            <div class="px-4 py-3 border-b flex items-center justify-between flex-shrink-0">
              <h2 class="text-lg font-semibold">cToon Captured</h2>
              <button class="text-gray-500 hover:text-black" @click="closeCaptureModal">✕</button>
            </div>
            <div class="p-4 overflow-y-auto flex-1">
              <div v-if="capturedCtoon" class="space-y-4">
                <CtoonImage
                  :ctoon="capturedCtoon"
                  :alt="capturedCtoon.name || 'Captured cToon'"
                  class="w-full max-h-56 object-contain rounded"
                  loading="lazy" />
                <div class="space-y-1">
                  <p class="font-semibold text-base">You've captured {{ capturedCtoon.captureCount.toLocaleString() }} {{ capturedCtoon.name }}s</p>
                  <p class="text-sm text-gray-600">You now own {{ capturedCtoon.ownedCount.toLocaleString() }} {{ capturedCtoon.name }}s</p>
                </div>
                <div class="space-y-1 text-sm">
                  <div><span class="text-gray-500">Rarity:</span> <span class="font-medium">{{ capturedCtoon.rarity || '—' }}</span></div>
                  <div><span class="text-gray-500">Series:</span> <span class="font-medium">{{ capturedCtoon.series || '—' }}</span></div>
                  <div><span class="text-gray-500">Set:</span> <span class="font-medium">{{ capturedCtoon.set || '—' }}</span></div>
                </div>
              </div>
            </div>
            <div class="px-4 py-3 border-t flex justify-end gap-2 flex-shrink-0">
              <button class="px-4 py-2 rounded bg-indigo-600 text-white hover:bg-indigo-700" @click="closeCaptureModal">Close</button>
            </div>
          </div>
        </div>
      </transition>

      <!-- ── Wishlist modal ── -->
      <transition name="cz-fade">
        <div v-if="wishlistModalVisible" class="cz-modal-overlay" @click.self="closeWishlistModal">
          <div class="cz-modal">
            <div class="cz-modal-header">
              <span>🎁 {{ viewedOwner?.username }}'s Wishlist</span>
              <button class="cz-modal-close" @click="closeWishlistModal">✕</button>
            </div>
            <div class="cz-modal-body">
              <div v-if="isLoadingWishlist" class="cz-modal-loading">Loading…</div>
              <div v-else-if="!wishlistItems.length" class="cz-modal-empty">No cToons on their wishlist.</div>
              <div v-else class="cz-wl-grid">
                <div v-for="item in wishlistItems" :key="item.id" class="cz-wl-card">
                  <CtoonImage
                    :ctoon="item.ctoon" :alt="item.ctoon.name"
                    class="cz-wl-img cz-wl-img--clickable"
                    @click="openCtoonModal({ ctoonId: item.ctoon.id, assetPath: item.ctoon.assetPath, name: item.ctoon.name, context: { source: 'czone', isOwner: isOwnZone, username: viewedUsername || '' } })" />
                  <p class="cz-wl-name">{{ item.ctoon.name }}</p>
                  <p class="cz-wl-pts">Offer: {{ item.offeredPoints.toLocaleString() }} pts</p>
                  <p class="cz-wl-owned">
                    You own: {{ item.viewerOwnedCount || 0 }} {{ (item.viewerOwnedCount || 0) === 1 ? 'copy' : 'copies' }}
                  </p>
                  <p v-if="(item.viewerOwnedCount || 0) > 0 && item.viewerTradeMintNumber != null" class="cz-wl-mint">
                    Send your highest mint: #{{ item.viewerTradeMintNumber }}
                  </p>
                  <p v-else-if="(item.viewerOwnedCount || 0) > 0" class="cz-wl-mint">
                    Highest mint to trade: none (newest copy sent)
                  </p>
                  <p v-else class="cz-wl-mint cz-wl-mint--disabled">
                    Trade disabled: you do not own this cToon.
                  </p>
                  <button
                    class="cz-wl-trade-btn"
                    :class="{ 'cz-wl-trade-btn--confirm': wishlistConfirmingId === item.id }"
                    :disabled="!item.hasEnough || !(item.viewerOwnedCount || 0) || isProcessingWishlistTrade"
                    @click="onWishlistTradeClick(item)"
                  >
                    {{ wishlistConfirmingId === item.id ? 'Confirm Trade?' : `Trade for ${item.offeredPoints.toLocaleString()} pts` }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </transition>

      <!-- ── Trade list modal ── -->
      <transition name="cz-fade">
        <div v-if="tradeListModalVisible" class="cz-modal-overlay" @click.self="closeTradeListModal">
          <div class="cz-modal">
            <div class="cz-modal-header">
              <span>{{ viewedOwner?.username }}'s Trade List</span>
              <button class="cz-modal-close" @click="closeTradeListModal">✕</button>
            </div>
            <div class="cz-modal-body">
              <div v-if="isLoadingTradeList" class="cz-modal-loading">Loading…</div>
              <div v-else-if="!tradeListItems.length" class="cz-modal-empty">No cToons on their trade list.</div>
              <div v-else>
                <p class="cz-tl-hint">Click a cToon to start a trade.</p>
                <div class="cz-wl-grid">
                  <div
                    v-for="item in tradeListItems"
                    :key="item.userCtoonId"
                    class="cz-wl-card cz-wl-card--clickable"
                    @click="goToTradeWithCtoon(item)"
                  >
                    <CtoonImage :ctoon="item" :alt="item.name" class="cz-wl-img" />
                    <p class="cz-wl-name">{{ item.name }}</p>
                    <p class="cz-wl-pts">{{ item.rarity }}</p>
                    <p class="cz-wl-owned">Mint #{{ item.mintNumber ?? 'N/A' }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </transition>

      <!-- ── Favorite cZones modal ── -->
      <transition name="cz-fade">
        <div v-if="favoritesModalVisible" class="cz-modal-overlay" @click.self="closeFavoritesModal">
          <div class="cz-modal">
            <div class="cz-modal-header">
              <span>⭐ Favorite cZones</span>
              <button class="cz-modal-close" @click="closeFavoritesModal">✕</button>
            </div>
            <div class="cz-modal-body">
              <div v-if="isLoadingFavorites" class="cz-modal-loading">Loading…</div>
              <div v-else-if="!favoriteCzones.length" class="cz-modal-empty">No favorited cZones yet.</div>
              <div v-else class="cz-fav-list">
                <div v-for="fav in favoriteCzones" :key="fav.username" class="cz-fav-row">
                  <button type="button" class="cz-fav-row-link" @click="goToFavoritedCzone(fav.username)">
                    <img :src="`/avatars/${fav.avatar || 'default.png'}`" class="cz-fav-avatar" />
                    <span class="cz-fav-username">{{ fav.username }}</span>
                  </button>
                  <button
                    type="button"
                    class="cz-fav-remove"
                    title="Remove from Favorites"
                    @click="removeFavorite(fav.username)"
                  >★</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </transition>

      <!-- ── cZone search modal ── -->
      <transition name="cz-fade">
        <div v-if="czoneSearchModalVisible" class="cz-modal-overlay" @click.self="closeCzoneSearchModal">
          <div class="cz-modal cz-search-modal">
            <div class="cz-modal-header">
              <span>🔍 Search cZones</span>
              <button class="cz-modal-close" @click="closeCzoneSearchModal">✕</button>
            </div>
            <div class="cz-modal-body">
              <input
                ref="czoneSearchInputRef"
                v-model.trim="czoneSearchQuery"
                @input="onCzoneSearchInput"
                @keydown="onCzoneSearchKeydown"
                type="text"
                placeholder="Type a username…"
                autocomplete="off"
                class="cz-search-input"
              />
              <div class="cz-search-results">
                <div v-if="isCzoneSearching" class="cz-modal-loading">Searching…</div>
                <template v-else-if="czoneSearchResults.length">
                  <button
                    v-for="(u, idx) in czoneSearchResults"
                    :key="u.username"
                    type="button"
                    :class="['cz-search-result', { highlighted: czoneSearchHighlighted === idx }]"
                    @mouseenter="czoneSearchHighlighted = idx"
                    @click="goToSearchedCzone(u.username)"
                  >
                    <img :src="`/avatars/${u.avatar || 'default.png'}`" class="cz-fav-avatar" />
                    <span class="cz-fav-username">{{ u.username }}</span>
                    <span v-if="u.isBooster" class="cz-search-booster-tag">Booster</span>
                  </button>
                </template>
                <div v-else-if="czoneSearchQuery.length >= CZONE_SEARCH_MIN_CHARS" class="cz-modal-empty">No matches.</div>
              </div>
            </div>
          </div>
        </div>
      </transition>

      <!-- ── cZone Search: toast ── -->
      <transition name="cz-fade">
        <div v-if="searchToast.visible" class="cz-search-toast" :class="searchToast.type">
          {{ searchToast.message }}
        </div>
      </transition>

      <!-- ── Glitch / Matrix Effect Overlay ── -->
      <div v-if="glitchActive" class="czone-glitch-overlay" :class="`czone-glitch-phase-${glitchPhase}`">
        <!-- Phase 1: scan-line overlay (TV jitter via html class) -->
        <div v-if="glitchPhase === 1" class="czone-glitch-scanlines"></div>

        <!-- Phase 2 & 3: canvas for TV snow → matrix rain -->
        <canvas v-if="glitchPhase >= 2" ref="matrixCanvas" class="czone-matrix-canvas"></canvas>

        <!-- Phase 3: cToon floats on top of matrix, click to capture -->
        <transition name="cz-fade">
          <div v-if="glitchPhase === 3 && glitchItem" class="czone-glitch-ctoon-wrapper">
            <button
              class="czone-glitch-ctoon-btn"
              :class="{ 'opacity-60 cursor-wait': glitchItem.isCapturing }"
              @click="captureGlitchItem"
              type="button"
            >
              <img
                :src="glitchItem.assetPath"
                :alt="glitchItem.name"
                class="czone-glitch-ctoon-img"
                draggable="false"
              />
              <div class="czone-glitch-ctoon-label">{{ glitchItem.name }}</div>
            </button>
          </div>
        </transition>
      </div>
    </Teleport>

  </div>
</template>

<script setup>
import GtoonCard from '@/components/GtoonCard.vue'
import CtoonImage from '@/components/CtoonImage.vue'
// ── Canvas size variables ─────────────────────────────────────
const TOON_SIZE        = 80    // default toon size in px when dropped
const TOPBAR_H         = 34    // top bar's CSS min-height (bare-minimum, short-content baseline)
const BOTTOMBAR_H      = 35    // bottom bar height in px
const CANVAS_W         = 800   // design-space canvas width
const CANVAS_H         = 600   // design-space canvas height
// cMoon border/glow cosmetics (see .cz-frame below): GLOW is still an INSET box-shadow ring,
// painted entirely inside cz-frame's own existing box, never adding to its width or height, so a
// glowing cZone uses the exact same scale formula below and renders at the exact same size as an
// unaffiliated one. BORDER recolors cz-topbar's/cz-bottombar's own backgrounds in place (no size
// change there) and insets cz-canvas-outer horizontally only — so recalcScale() DOES reserve
// WIDTH for it (borderPx below), but never height, for BORDER same as GLOW.
//
// Desktop only (see recalcScale below): this component renders inside newsite-template.vue's
// fixed retro chrome there — .main-content is a hardcoded 800×682 box (--main-content-width /
// --main-content-height) with `overflow: hidden` and no spare pixels budgeted around it, and
// under box-sizing: border-box its own 4px border shrinks the actual content area by 2× that on
// top. The topbar's real rendered height also varies with content (owner-info's rank/cMoon-pill
// line, the border/glow equip buttons, ...) and can exceed TOPBAR_H's bare CSS min-height —
// recalcScale() measures it via topbarEl instead of assuming the minimum, so the canvas is
// always scaled down just enough that topbar + canvas + bottombar together still fit inside this
// fixed box. Skipping this on width alone (as a plain width-based scale formula does) let a
// taller-than-assumed topbar push the bottombar — and this frame's own border/glow overlay,
// sized to match — past the chrome's fixed bottom edge, silently clipped off by its
// overflow:hidden with no visible bottom edge at all.
const DESKTOP_CHROME_H       = 682
const MAIN_CONTENT_BORDER_PX = 4   // matches --main-content-border-thickness
const MOBILE_BREAKPOINT      = 768 // matches newsite-template.vue's own isMobile media query
const SIZE_CYCLE       = [1, 0.5, 2]  // sizeScale cycle: default → half → double
const SEARCH_TOON_SIZE = 140   // cZone search toon size in px

function toonW(t) { return (t.width  || TOON_SIZE) * (t.sizeScale || 1) }
function toonH(t) { return (t.height || TOON_SIZE) * (t.sizeScale || 1) }

// Design-space canvas dimensions (used for clamping toon positions)
function canvasW() { return CANVAS_W }
function canvasH() { return CANVAS_H }

const { user, fetchSelf } = useAuth()
const cz = useNewSiteCzoneState()

// cMoon affinity border — the catalog of cMoons the caller has EARNED a border for (see
// /api/auth/me's ownedBorders; unaffected by zone scoping, it's just "what can be picked from").
// Which one is actually equipped is a PER-ZONE choice now (see displayedBorder/
// activeZoneBorderCMoonId below) — a player can show a different border (or none) on each cZone
// zone instead of one account-wide pick.
const ownedBorders = computed(() => user.value?.ownedBorders || [])
// This zone's (cz.value.activeZone's) own effective border/glow cMoonId — its explicit pick if
// it has one, else the account-wide default (see server/utils/czoneZoneCosmetic.js), as already
// resolved server-side into each zone's own borderCMoonId/glowCMoonId by loadZone. Drives the
// "cZone Options" picker's active-checkbox state below.
const activeZoneBorderCMoonId = computed(() => cz.value.zones?.[cz.value.activeZone]?.borderCMoonId ?? null)
const activeZoneGlowCMoonId = computed(() => cz.value.zones?.[cz.value.activeZone]?.glowCMoonId ?? null)

// Both border/glow pickers now live inside the shared "cZone Options" panel (see optionsOpen
// below) instead of their own dropdowns, so selecting either one closes that whole panel. Scoped
// to whichever zone tab is currently active — equipping only ever changes THAT zone's own
// cosmetic, never every zone at once.
async function setBorder(cMoonId) {
  optionsOpen.value = false
  try {
    await $fetch('/api/czone/border', { method: 'POST', body: { cMoonId, zoneIndex: cz.value.activeZone } })
    if (viewedUsername.value === user.value?.username) await loadZone(viewedUsername.value, { keepActiveZone: true })
  } catch {}
}

// cMoon affinity glow — same shape as the border above, against the separate /api/czone/glow
// endpoint. Mutually exclusive with the border at equip time (enforced server-side by both
// endpoints, each clearing the other's field for the same zone), so displayedBorder and
// displayedGlow below are never both non-null for the same zone.
const ownedGlows = computed(() => user.value?.ownedGlows || [])

async function setGlow(cMoonId) {
  optionsOpen.value = false
  try {
    await $fetch('/api/czone/glow', { method: 'POST', body: { cMoonId, zoneIndex: cz.value.activeZone } })
    if (viewedUsername.value === user.value?.username) await loadZone(viewedUsername.value, { keepActiveZone: true })
  } catch {}
}

// Which zone (by index) opens first for anyone loading this cZone — see
// User.mainZoneIndex's own schema comment. Same picker shape as setBorder/setGlow above:
// close the panel, persist, then reload so the view jumps to the new choice immediately.
async function setMainZone(index) {
  optionsOpen.value = false
  try {
    await $fetch('/api/czone/main-zone', { method: 'POST', body: { index } })
    await fetchSelf({ force: true })
    if (viewedUsername.value === user.value?.username) await loadZone(viewedUsername.value)
  } catch {}
}
const { open: openCtoonModal, holidaySignal, holidayRedeem, recycleSignal } = useCtoonModal()
const { mobileSidebarCollapsed } = useNewsiteLayout()
const route  = useRoute()
const router = useRouter()

const viewedOwner = ref(null)   // { username, avatar, border, ... } of the displayed zone owner
const viewedUsername = ref(null)   // username whose zone is currently displayed

// Each zone carries its OWN effective border/glow now (resolved server-side — see
// server/utils/czoneZoneCosmetic.js's resolveZoneCosmeticStyles), so the frame always just shows
// whichever zone tab is currently active, for owner and visitor alike — no more owner/visitor
// split needed here.
const displayedBorder = computed(() => cz.value.zones?.[cz.value.activeZone]?.border || null)

// Same idea as displayedBorder above, for the alternative glow cosmetic. Mutually exclusive
// with it — never rely on the template to enforce that, since it's already guaranteed by the
// data (equip endpoints keep the two equipped-cMoonId fields from ever both being set for the
// same zone).
const displayedGlow = computed(() => cz.value.zones?.[cz.value.activeZone]?.glow || null)

// Drives every customizable knob on the .cz-frame cosmetic (see its CSS below) via CSS custom
// properties — separate --cz-border-*/--cz-glow-* namespaces (not one shared set) so an
// unexpectedly-still-set border value can't bleed into the glow's rendering, or vice versa, if
// the two were ever both active (not possible through the current equip flow, which keeps them
// mutually exclusive server-side). `-light` is a brightened tint of the same base color (see
// utils/cmoonColor.js#lightenHex) used for GLOW's rim-highlight/shimmer layers only now — BORDER
// is a flat matte fill with no bevel, so it has no `-light` variant. --cz-border-color bakes the
// admin-set opacity into the color itself as an alpha channel (hexToRgba, also in
// utils/cmoonColor.js) rather than a separate --cz-border-opacity var: unlike GLOW's ring (an
// overlay on its own ::after pseudo-element, where CSS `opacity` only ever fades that pseudo-
// element), BORDER's color is read directly by cz-topbar's/cz-bottombar's own backgrounds and by
// cz-frame's own base fill (which shows through the canvas's side inset) — CSS `opacity` on any
// of those would fade their real children too, not just the color itself.
// px()/numOrUndef() guard against a non-finite value (e.g. session data cached from before this
// field existed) turning into the literal string "undefinedpx" — CSS var() fallbacks only kick in
// when a property is entirely UNSET, not when it holds a garbage string like that, so an
// unguarded bad value would make the whole box-shadow/animation silently vanish rather than
// falling back to anything visible.
function px(n) { return Number.isFinite(n) ? `${n}px` : undefined }
function numOrUndef(n) { return Number.isFinite(n) ? n : undefined }
const czFrameCosmeticStyle = computed(() => ({
  ...(displayedBorder.value ? {
    '--cz-border-color': hexToRgba(displayedBorder.value.color, numOrUndef(displayedBorder.value.opacity) ?? 1),
    '--cz-border-thickness': px(displayedBorder.value.thickness),
  } : {}),
  ...(displayedGlow.value ? {
    '--cz-glow-color': displayedGlow.value.color,
    '--cz-glow-color-light': lightenHex(displayedGlow.value.color, 0.55),
    '--cz-glow-thickness': px(displayedGlow.value.thickness),
    '--cz-glow-radius': px(displayedGlow.value.glowRadius),
    '--cz-glow-opacity': numOrUndef(displayedGlow.value.opacity),
    '--cz-glow-speed': Number.isFinite(displayedGlow.value.speed) ? `${displayedGlow.value.speed}s` : undefined,
  } : {}),
}))

// cz-topbar-right (cZone Options / favorite star / owner-info) is flex-shrink: 0 — unlike
// cz-topbar-left, which guarantees it's never clipped by wrapping to a second line instead of
// overflowing (see that rule's own comment), cz-topbar-right just keeps its full natural width
// forever. cz-topbar itself is NOT inside the 800x600 transform-scaled canvas below it (that
// transform only applies to cz-canvas-outer/inner) — it renders at myczone's own fluid width
// (100%, capped at 800px), which on a phone is the phone's actual narrow viewport width. A long
// cMoon rank name (e.g. "Toon Collector First Class") next to a long username can easily push
// cz-topbar-right's natural width past that, and the excess is silently sliced off by cz-frame's
// own overflow: hidden — not an ellipsis, not a wrap, just cut-off pixels.
//
// Fixed with a two-tier shrink, both driven by the same measurement loop (scrollWidth vs.
// clientWidth on cz-topbar, not a guessed-at fixed breakpoint, so this holds for every real
// combination of username length, rank name length, and viewport width, not just the ones
// tested):
//   1. Shrink ONLY the rank text's own font-size first (cMoonRankScale) — the piece named in the
//      original report, and the one whose length varies most from one player to the next.
//   2. If cz-topbar can still be overflowing even with the rank text shrunk as far as tier 1
//      allows (confirmed while building this: on a ~390px-wide phone, "OWNER CyberLionOverlord"
//      alone, with NO rank text at all, already overflows a narrow enough topbar on its own — a
//      length of username this app actually allows, not a contrived one), fall back to also
//      shrinking the WHOLE owner-info label (ownerLabelScale) — username, avatar-adjacent text,
//      last-seen line, cMoon pill, everything — until the overflow is actually gone. This tier
//      only ever engages once tier 1 has done everything USEFUL it can; the common case (a
//      short-to-medium username) never reaches it and cz-owner-label renders at its normal full
//      size.
// Each tier also bails out of ITSELF early if a pass didn't actually reduce cz-topbar's measured
// overflow (not just "the math says a smaller number"), handing off to the next tier immediately
// instead of wastefully shrinking something that isn't the actual bottleneck — .cz-owner-label's
// rendered width is the WIDER of its two lines (username+rank, or last-seen+cMoon pill), so if the
// second line is the wider one, shrinking the rank alone (tier 1) does nothing to relieve overflow
// and would otherwise still burn its whole budget for no benefit before tier 2 ever got a chance.
//
// Not a mathematically absolute guarantee against every conceivable combination: the avatar
// images, the cZone Options button, and the favorite star are all fixed pixel sizes that neither
// tier scales, so an extreme enough combination (a very long username AND a very long admin-
// authored rank name AND a very narrow viewport, all three at once) could theoretically still
// leave a sliver of overflow even at both floors. Every case actually tested — including the
// original report's real username and a real, unusually long rank name, at a realistic ~390px
// phone width — resolves to exactly zero overflow well before either floor is a concern.
//
// font-size (not transform: scale) is essential for both tiers: a transform doesn't change an
// element's layout box, so shrinking via transform would leave cz-topbar's scrollWidth completely
// unchanged — this measurement loop needs the shrink to actually show up in layout to know it
// worked, and to know when to stop. These consts/refs are declared here, BEFORE recalcScale below
// (which calls into recalcOwnerRankScale), specifically so they're initialized before that
// function can ever run — recalcScale is invoked once synchronously at the bottom of this block
// (`if (process.client) recalcScale()`), and declaring these any later would throw
// "Cannot access before initialization" on every client render.
const cMoonRankScale = ref(1)
const ownerLabelScale = ref(1)
const ownerCMoonRankEl = ref(null) // ref on .cz-owner-cmoon-rank (see template) — null whenever
                                    // the viewed owner has no cMoon rank at all (v-if'd out); tier
                                    // 1 handles that by immediately deferring to tier 2, see below
const ownerLabelEl = ref(null)     // ref on .cz-owner-label (see template)
// Both floors keep tier 1 (rank only) from shrinking the rank text into practical invisibility
// before tier 2 (whole label) ever gets a chance to help — an early build of this fix let tier 1
// run all the way down to 0.1 first, which "worked" (truly zero overflow) but did it by shrinking
// "Toon Collector First Class" down to a sliver of a pixel, defeating the point of showing a rank
// at all. 0.65 keeps the rank legibly smaller-but-readable, and lets tier 2 pick up whatever's
// still needed (confirmed on a real long-username case: rank alone often can't fully resolve the
// overflow no matter how far it shrinks, since a long username/avatar/other topbar-right content
// can already be too wide even with ZERO rank text — this isn't a fallback for a rare edge case).
const OWNER_RANK_MIN_SCALE = 0.65
const OWNER_LABEL_MIN_SCALE = 0.5  // shrinking the WHOLE label (not just the rank) is the
                                    // last-resort tier, so its floor stays a bit more conservative
const OWNER_RANK_MAX_SHRINK_PASSES = 6

// Bumped at the start of every recalcOwnerRankScale() call and captured by each shrink chain it
// schedules. Two triggers can fire in the same tick (e.g. the username/rank watch and the
// zoneLoading watch both firing off the same load completing) — without this, their two chains
// would interleave: each reads/writes the same cMoonRankScale/ownerLabelScale refs directly, so a
// stale chain's pass would compound onto a newer chain's already-shrunk scale (ratio applied
// twice) instead of measuring fresh from the reset. A chain that finds its generation stale
// simply stops; the newer chain (whose reset ran after the older one's, per JS's synchronous
// call order within recalcOwnerRankScale) is the one left to actually converge.
let ownerRankScaleGeneration = 0

function recalcOwnerRankScale() {
  if (typeof window === 'undefined') return
  const generation = ++ownerRankScaleGeneration
  // Deliberately does NOT require ownerCMoonRankEl here — a viewed owner with no cMoon rank at
  // all never renders that span (v-if), and requiring it here would skip tier 2 entirely for
  // that owner even when their username alone overflows, leaving them clipped forever.
  if (!topbarEl.value || !ownerLabelEl.value) {
    cMoonRankScale.value = 1
    ownerLabelScale.value = 1
    return
  }
  // Reset both to full size first: scrollWidth must reflect THIS username/rank name's true
  // natural width, not whatever scale a previously-viewed (possibly longer) one left applied —
  // otherwise a shorter combination could stay wrongly shrunk after navigating from a cZone whose
  // owner had a longer one.
  cMoonRankScale.value = 1
  ownerLabelScale.value = 1
  nextTick(() => shrinkOwnerRankToFit(generation, 0, undefined))
}

// previousOverflow is the overflow measured just BEFORE the shrink that led to this call — undefined
// on the very first pass (nothing to compare against yet). Comparing it against this pass's fresh
// measurement is what lets this bail out into tier 2 the moment shrinking the rank text stops
// actually helping, rather than only stopping once it's out of its own font-size budget.
function shrinkOwnerRankToFit(generation, pass, previousOverflow) {
  if (generation !== ownerRankScaleGeneration) return // superseded by a newer recalcOwnerRankScale()
  const topbar = topbarEl.value
  const rankEl = ownerCMoonRankEl.value
  if (!topbar || !rankEl) { nextTick(() => shrinkOwnerLabelToFit(generation, 0, undefined)); return }
  const overflow = topbar.scrollWidth - topbar.clientWidth
  if (overflow <= 0) return
  if (previousOverflow !== undefined && overflow >= previousOverflow) {
    // The last shrink didn't actually reduce cz-topbar's overflow — the OTHER line in the label
    // (last-seen + cMoon pill) is the wider, unaffected bottleneck. Stop spending tier 1's budget
    // on something that isn't helping and let tier 2 (which affects both lines) take over.
    nextTick(() => shrinkOwnerLabelToFit(generation, 0, undefined))
    return
  }
  if (pass >= OWNER_RANK_MAX_SHRINK_PASSES || cMoonRankScale.value <= OWNER_RANK_MIN_SCALE) {
    nextTick(() => shrinkOwnerLabelToFit(generation, 0, undefined))
    return
  }

  const rankWidth = rankEl.getBoundingClientRect().width
  if (rankWidth <= 0) { nextTick(() => shrinkOwnerLabelToFit(generation, 0, undefined)); return }

  // ratio is relative to the rank element's CURRENT (possibly already-shrunk) width, so each pass
  // multiplies the running scale rather than recomputing it from the original full size — needed
  // because font-size-to-rendered-width isn't perfectly linear (kerning, sub-pixel rounding), so
  // one estimate can occasionally leave a sliver of overflow that a second pass then corrects.
  const targetWidth = Math.max(rankWidth - overflow, 0)
  const ratio = targetWidth / rankWidth
  const nextScale = Math.max(OWNER_RANK_MIN_SCALE, Math.min(cMoonRankScale.value, cMoonRankScale.value * ratio))
  if (nextScale >= cMoonRankScale.value) {
    // No more progress possible from this tier — move on to tier 2 rather than looping forever.
    nextTick(() => shrinkOwnerLabelToFit(generation, 0, undefined))
    return
  }
  cMoonRankScale.value = nextScale
  nextTick(() => shrinkOwnerRankToFit(generation, pass + 1, overflow))
}

// Tier 2 (see this block's own header comment): only ever runs once tier 1 has exhausted what
// shrinking the rank text alone can usefully do. Same convergence approach (including the
// previousOverflow "did that actually help" check), applied to the whole label.
function shrinkOwnerLabelToFit(generation, pass, previousOverflow) {
  if (generation !== ownerRankScaleGeneration) return // superseded by a newer recalcOwnerRankScale()
  const topbar = topbarEl.value
  const labelEl = ownerLabelEl.value
  if (!topbar || !labelEl) return
  const overflow = topbar.scrollWidth - topbar.clientWidth
  if (overflow <= 0) return
  if (previousOverflow !== undefined && overflow >= previousOverflow) return // no more progress possible
  if (pass >= OWNER_RANK_MAX_SHRINK_PASSES || ownerLabelScale.value <= OWNER_LABEL_MIN_SCALE) return

  const labelWidth = labelEl.getBoundingClientRect().width
  if (labelWidth <= 0) return

  const targetWidth = Math.max(labelWidth - overflow, 0)
  const ratio = targetWidth / labelWidth
  const nextScale = Math.max(OWNER_LABEL_MIN_SCALE, Math.min(ownerLabelScale.value, ownerLabelScale.value * ratio))
  if (nextScale >= ownerLabelScale.value) return
  ownerLabelScale.value = nextScale
  nextTick(() => shrinkOwnerLabelToFit(generation, pass + 1, overflow))
}

// ── Scale logic (mirrors pages/czone/[username].vue) ──────────
// A glowing cZone (or one with neither cosmetic) uses the exact same formula/size as any other —
// see the comment above CANVAS_W/CANVAS_H. A BORDERED one reserves borderPx on its WIDTH only
// (left+right inset around cz-canvas-outer) — never height, since BORDER no longer adds any
// vertical space: cz-topbar/cz-bottombar just recolor their own existing backgrounds in place.
// Computed fresh on each call rather than cached in its own ref: recalcScale() already re-runs on
// every resize/content change that could affect it, and this is the one spot that needs the
// value, so a second reactive source to keep in sync would be pure overhead.
const scale = ref(1)
// Real DOM ref on .cz-topbar (see template), measured by recalcScale() below instead of assumed
// — the topbar's rendered height is content-dependent (owner-info's rank/cMoon-pill line, the
// border/glow equip buttons, ...) and a fixed assumption here previously undershot on real
// cZones, under-reserving the height budget and clipping the bottombar (and this frame's own
// border/glow overlay) off the bottom of the fixed chrome. offsetHeight falls back to TOPBAR_H
// before the DOM ref exists (first script-setup-time call, pre-mount) — recalcScale() re-runs
// from onMounted and on every subsequent resize once the ResizeObserver below is attached, so
// this self-corrects to the true height immediately after.
const topbarEl = ref(null)
// Real DOM ref on .cz-recyclon-header (see template) — that header renders OUTSIDE cz-frame, as
// this component's own first child, so recalcScale() (which only measures topbarEl/cz-frame)
// never knew it was there and never reserved height for it. On desktop, newsite-template.vue's
// .main-content is a fixed-height overflow:hidden box (see DESKTOP_CHROME_H below) shared by BOTH
// this header and cz-frame — so this header's real rendered height (plus its own margin-bottom,
// not included in offsetHeight) must come out of that same fixed budget, or cz-frame ends up
// exactly that much taller than the space actually left for it, silently clipping its own bottom
// edge — cz-bottombar (and the nav buttons in it) — off the Official account's own cZone, the one
// page where this header shows at all. Only non-null while viewedOwner.isReOrbitRecyclon is true.
const recyclonHeaderEl = ref(null)
// Ref on .cz-topbar-right specifically (see template) — observed by its own ResizeObserver
// (see onMounted below) alongside topbarEl, so recalcOwnerRankScale re-runs whenever THIS
// element's own natural width changes: the cZone Options button or favorite star
// appearing/disappearing, or the cMoon pill's text changing — none of which change cz-topbar's
// own HEIGHT, so the pre-existing topbarEl-only observer wouldn't have caught them on its own.
// Only effective above the @media (max-width: 768px) breakpoint, though: below it,
// .cz-topbar-right is CSS-pinned to width:100%, so its own box size no longer reflects its
// content and this observer won't fire for these same changes — the buildMode watch below
// covers the build-mode-toggle case on mobile too.
const topbarRightEl = ref(null)
// Real DOM ref on .cz-frame (see template), used only to measure how much width is actually
// available for BORDER's left/right inset. A window.innerWidth-based guess (like the `w` formula
// below) only holds on MOBILE, where .main-content goes fluid with the viewport — on DESKTOP,
// newsite-template.vue's .main-content is a FIXED CANVAS_W-wide box regardless of how wide the
// browser window is (see --main-content-width there), and on top of that the whole chrome can
// itself be transform-scaled down by a separate site-wide fit (utils/siteScale.js) that has
// nothing to do with window.innerWidth either. Measuring cz-frame's own rendered width sidesteps
// needing to know about either of those — same reasoning topbarEl above exists for height.
const frameEl = ref(null)
function recalcScale() {
  if (typeof window === 'undefined') return
  const gutter = 32 // account for page padding / scrollbar
  // Only BORDER reserves space (see the comment above `scale`) — GLOW stays a zero-layout-impact
  // overlay. Left+right only: the matte insets cz-canvas-outer horizontally, never vertically.
  const borderPx = displayedBorder.value?.thickness || 0
  const w = window.innerWidth || document.documentElement?.clientWidth || CANVAS_W
  let s = Math.min(1, Math.max(0.1, (w - gutter - borderPx * 2) / CANVAS_W))

  // Belt-and-suspenders with the frameEl-based clamp right below: on a genuinely fluid-width
  // mobile viewport the formula above already gets this right, so the clamp below is normally a
  // no-op there (frameEl's measured width agrees). It only end up doing real work on desktop,
  // where `w` (window.innerWidth) hugely overstates the actually-available width — without it,
  // (w - gutter - borderPx*2)/CANVAS_W is practically always >= 1 and the border's inset would
  // silently have zero effect on desktop no matter how large its thickness was set.
  if (borderPx > 0 && frameEl.value) {
    const frameW = frameEl.value.getBoundingClientRect().width
    if (frameW > 0) {
      s = Math.min(s, Math.max(0.1, (frameW - borderPx * 2) / CANVAS_W))
    }
  }

  // Also cap by HEIGHT so topbar + canvas + bottombar never exceed newsite-template.vue's fixed
  // overflow: hidden chrome, regardless of how the width-based scale above came out. Skipped on
  // mobile, where .main-content switches to a fluid height: auto with no such fixed budget. No
  // borderPx term here — BORDER never consumes vertical space (see the comment above `scale`).
  if (w > MOBILE_BREAKPOINT) {
    const topbarH = topbarEl.value?.offsetHeight || TOPBAR_H
    // +8 matches .cz-recyclon-header's own margin-bottom (not included in offsetHeight) — see
    // recyclonHeaderEl's own comment above for why this has to come out of the same fixed budget.
    const recyclonHeaderH = recyclonHeaderEl.value ? recyclonHeaderEl.value.offsetHeight + 8 : 0
    const availableContentH = DESKTOP_CHROME_H - MAIN_CONTENT_BORDER_PX * 2 - recyclonHeaderH
    const availableCanvasH = availableContentH - topbarH - BOTTOMBAR_H
    const heightCeiling = Math.max(0.1, availableCanvasH / CANVAS_H)
    s = Math.min(s, heightCeiling)
  }
  scale.value = s
  recalcOwnerRankScale()
}

// Equipping/unequipping a border, or an admin changing its thickness live, changes borderPx
// above — neither triggers a window resize or any of the ResizeObservers below on its own, so
// this needs its own explicit trigger (the same reasoning as the username/rank watch further
// down, for the same recalcScale/recalcOwnerRankScale pair).
watch(() => displayedBorder.value?.thickness, () => recalcScale())

// Set the correct scale immediately on the client to avoid a post-hydration
// layout flash where the canvas briefly renders at full 800px width.
if (process.client) recalcScale()

// window resize fires on mobile for reasons that don't change layout at all (the address bar
// hiding/showing while scrolling can fire it repeatedly, sometimes several times a second) —
// recalcScale (and the recalcOwnerRankScale it chains into) does real getBoundingClientRect
// reads and up to a dozen font-size writes when there's actual overflow to resolve, so this
// wrapper — used ONLY for the window resize listener below, not for the ResizeObservers or the
// content watch, all of which already only fire on a genuine, meaningful change — skips the
// whole recalculation when the width it actually cares about hasn't moved.
let lastWindowWidthForResize = null
function handleWindowResize() {
  const w = window.innerWidth || document.documentElement?.clientWidth || CANVAS_W
  if (w === lastWindowWidthForResize) return
  lastWindowWidthForResize = w
  recalcScale()
}

// Belt-and-suspenders alongside the topbarRightEl ResizeObserver above: a username/rank name
// change is the single most common trigger for this whole fix, so it gets its own direct,
// explicit watcher rather than relying solely on the observer noticing the resulting width change.
watch(() => [viewedOwner.value?.username, viewedOwner.value?.cMoonRankName], () => {
  nextTick(() => recalcOwnerRankScale())
})

// The "Recyclon" header (see recyclonHeaderEl's own comment) only exists in the DOM once
// viewedOwner.isReOrbitRecyclon flips true/false from loadZone()'s async fetch — well after
// onMounted's own ResizeObserver setup already ran and found recyclonHeaderEl.value still null.
// nextTick so the v-if has actually (un)mounted the element before recalcScale() tries to measure
// it, and re-observe it here (ResizeObserver.observe on an already-observed target is a no-op) so
// a later reflow of this same header (font load, zoom) keeps the height budget correct too.
watch(() => viewedOwner.value?.isReOrbitRecyclon, () => {
  nextTick(() => {
    recalcScale()
    if (recyclonHeaderEl.value && topbarResizeObserver) topbarResizeObserver.observe(recyclonHeaderEl.value)
  })
})

// Explicit trigger for the one topbarRightEl-content-change case its ResizeObserver can miss on
// mobile (see comment above topbarRightEl): build mode toggles the cZone Options / My cZone
// buttons' visibility without changing .cz-topbar-right's own box width there, since it's
// CSS-pinned to width:100% at that breakpoint.
watch(() => cz.value.buildMode, () => {
  nextTick(() => recalcOwnerRankScale())
})

// Keeps recalcScale()'s height budget correct as the topbar's own rendered height changes for
// ANY reason — owner-info gaining/losing its rank line, the border/glow picker opening, a font
// finishing its load — without hardcoding or enumerating those cases. (dis)connected alongside
// the resize listener in onMounted/onUnmounted.
let topbarResizeObserver = null

// Outer box reserves the scaled visual footprint in layout flow
const outerScaleStyle = computed(() => ({
  width:    `${CANVAS_W * scale.value}px`,
  height:   `${CANVAS_H * scale.value}px`,
  position: 'relative',
  overflow: 'hidden',
  margin:   '0 auto',
}))

// Inner keeps the true 800×600 layout, visually scaled via transform
const innerScaleStyle = computed(() => ({
  transform:       `scale(${scale.value})`,
  transformOrigin: 'top left',
  width:           `${CANVAS_W}px`,
  height:          `${CANVAS_H}px`,
}))

const canvasEl       = ref(null)

// Art Mode: hides the Second Edition overlay icon for this viewer only. Off by
// default; resets to off whenever the viewed cZone/user changes.
const artMode = useArtMode()
watch(viewedUsername, () => { artMode.value = false; optionsOpen.value = false })

// "cZone Options" dropdown — houses Art Mode (any viewer) plus, for the owner, the Border/Glow
// pickers that used to be their own separate topbar buttons. Closes on an outside click (see
// handleOptionsOutsideClick, registered in onMounted below) and whenever build mode is entered,
// since the panel's controls (all viewer-facing cosmetics) don't apply while editing the zone.
const optionsOpen = ref(false)
watch(() => cz.value.buildMode, (building) => { if (building) optionsOpen.value = false })
function handleOptionsOutsideClick(e) {
  if (!e.target.closest('.cz-options')) optionsOpen.value = false
}

// Bumped on every build-mode entry/exit so a slow collection fetch from a previous entry can't
// overwrite (or clear the loading flag of) a newer one.
let buildSession = 0

// True while a zone is being fetched – drives skeleton placeholders in the topbar
const zoneLoading = ref(false)
// The skeleton branch above doesn't set ownerLabelEl/ownerCMoonRankEl, so
// recalcOwnerRankScale() resets both scales to 1 while it's showing (see its own guard). If the
// same username reloads (e.g. a holiday redeem refresh) neither the username nor the rank name
// necessarily changes when loading finishes, so the watch below (keyed on those values) and the
// ResizeObservers (which may see no size change between skeleton and real content) can both stay
// silent — re-trigger explicitly once real content is back.
watch(zoneLoading, (loading) => {
  if (!loading) nextTick(() => recalcOwnerRankScale())
})

// Local drag: repositioning toons already on the canvas
// Single-toon drag: { toon, offsetX, offsetY }
// Multi-toon drag (desktop, build mode, multiple selected): { group: [{ toon, offsetX, offsetY }] }
const localDrag = ref(null)

// ── Multi-select (build mode, desktop only) ────────────────────
// Rubber-band drag-select on the canvas background: mousedown-drag on empty canvas draws a
// selection box, and every toon it overlaps on mouseup becomes selected. Clicking the
// background without dragging (a zero-size box) clears the selection instead — the same
// mousedown-clear-then-repopulate-on-up flow naturally covers both cases. Desktop only per
// isDesktop(): mobile's build mode already uses press-and-drag for single-toon repositioning
// and long-press-to-remove, so a background drag there is reserved for that instead.
const selectedToonIds = ref(new Set())
const selectionBox = ref(null)  // { startX, startY, curX, curY } in canvas (design-space) coords

function isDesktop() {
  return typeof window !== 'undefined' && window.innerWidth > MOBILE_BREAKPOINT
}

function isToonDragging(toon) {
  if (localDrag.value?.toon?.id === toon.id) return true
  return !!localDrag.value?.group?.some(g => g.toon.id === toon.id)
}

const selectionBoxStyle = computed(() => {
  const b = selectionBox.value
  if (!b) return {}
  const left = Math.min(b.startX, b.curX)
  const top  = Math.min(b.startY, b.curY)
  return {
    left:   `${left}px`,
    top:    `${top}px`,
    width:  `${Math.abs(b.curX - b.startX)}px`,
    height: `${Math.abs(b.curY - b.startY)}px`,
  }
})

// Clear selection whenever build mode exits or the active zone changes — selected toons belong
// to a specific zone's array, and stale ids from a previous zone/mode would just never match.
watch(() => cz.value.buildMode, (building) => { if (!building) { selectedToonIds.value = new Set(); selectionBox.value = null } })
watch(() => cz.value.activeZone, () => { selectedToonIds.value = new Set(); selectionBox.value = null })

// Long-press (mobile): hold 2s on a canvas toon to remove it
const LONG_PRESS_DURATION  = 2000
const LONG_PRESS_MOVE_THRESHOLD = 10
const longPressTimer  = ref(null)
const longPressToon   = ref(null)  // { toon, toons, startClientX, startClientY }

function cancelLongPress() {
  if (longPressTimer.value) { clearTimeout(longPressTimer.value); longPressTimer.value = null }
  longPressToon.value = null
}

// ── cZone Search state ────────────────────────────────────────
const czoneSearchItems  = ref([])
const captureModalVisible = ref(false)
const capturedCtoon       = ref(null)
const searchToast         = reactive({ visible: false, message: '', type: 'success' })
let   searchToastTimer    = null

// ── Glitch / Matrix Effect state ─────────────────────────────
// Phase 0 = off | 1 = TV jitter | 2 = TV snow | 3 = matrix + cToon on top
const glitchActive = ref(false)
const glitchPhase  = ref(0)
const glitchItem   = ref(null)
const matrixCanvas = ref(null)
let   glitchTimers   = []
let   matrixAnimFrame = null
let   matrixDrawMode  = 'snow' // 'snow' | 'matrix'

const MATRIX_CODE_LINES = [
  'import { defineEventHandler, createError } from "h3"',
  'import { prisma as db } from "@/server/prisma"',
  'import { redis } from "@/server/utils/redis"',
  'export default defineEventHandler(async (event) => {',
  '  const userId = event.context.userId',
  '  if (!userId) throw createError({ statusCode: 401 })',
  '  const appearance = await db.cZoneSearchAppearance.findUnique({',
  '    where: { id: appearanceId },',
  '    include: { ctoon: true, cZoneSearch: true }',
  '  })',
  '  if (!appearance) throw createError({ statusCode: 404 })',
  '  const prizePool = search.prizePool.filter(row => {',
  '    if (!row?.ctoon) return false',
  '    if (row.glitchEffect) triggerGlitchSequence()',
  '    return clampPercent(row.chancePercent) > 0',
  '  })',
  '  const chosen = pickWeighted(eligiblePool)',
  '  await db.cZoneSearchAppearance.createMany({ data: toCreate })',
  '  const job = await mintQueue.add("mintCtoon", { userId, ctoonId })',
  '  await job.waitUntilFinished(queueEvents)',
  '  return { items, glitchEffect: chosen.glitchEffect }',
  '})',
  'function startGlitchEffect(item) {',
  '  glitchPhase.value = 1',
  '  document.documentElement.classList.add("czone-tv-glitch")',
  '  setTimeout(() => { glitchPhase.value = 2 }, 3000)',
  '  setTimeout(() => { glitchPhase.value = 3 }, 6000)',
  '}',
  'const czoneSearchItems = ref([])',
  'const glitchActive = ref(false)',
  'async function captureCzoneSearchItem(item) {',
  '  const res = await $fetch("/api/czone/searches/capture", {',
  '    method: "POST", body: { appearanceId: item.appearanceId }',
  '  })',
  '  czoneSearchItems.value = czoneSearchItems.value',
  '    .filter(i => i.appearanceId !== item.appearanceId)',
  '  if (item.glitchEffect) stopGlitchEffect()',
  '}',
  'model CZoneSearchPrize {',
  '  id            String  @id @default(uuid())',
  '  cZoneSearchId String',
  '  ctoonId       String',
  '  chancePercent Float   @default(0)',
  '  glitchEffect  Boolean @default(false)',
  '  cZoneSearch CZoneSearch @relation(fields: [cZoneSearchId])',
  '  ctoon       Ctoon       @relation(fields: [ctoonId])',
  '}',
  'function randomSearchPosition(size) {',
  '  const maxX = Math.max(0, CANVAS_W - size)',
  '  const maxY = Math.max(0, CANVAS_H - size)',
  '  return {',
  '    x: Math.floor(Math.random() * (maxX + 1)),',
  '    y: Math.floor(Math.random() * (maxY + 1))',
  '  }',
  '}',
]

function startGlitchEffect(item) {
  if (!process.client) return
  if (glitchActive.value) stopGlitchEffect()
  glitchItem.value  = item
  glitchPhase.value = 1
  glitchActive.value = true
  document.documentElement.classList.add('czone-tv-glitch')

  // Phase 1 → 2: after 3s switch to TV snow
  glitchTimers.push(setTimeout(() => {
    glitchPhase.value = 2
    document.documentElement.classList.remove('czone-tv-glitch')
    nextTick(() => startMatrixCanvas('snow'))

    // Phase 2 → matrix: after 2.5s start fading to matrix rain
    glitchTimers.push(setTimeout(() => {
      matrixDrawMode = 'matrix'

      // Phase 3: after 0.5s more show the cToon on top
      glitchTimers.push(setTimeout(() => {
        glitchPhase.value = 3
      }, 500))
    }, 2500))
  }, 3000))
}

function stopGlitchEffect() {
  for (const t of glitchTimers) clearTimeout(t)
  glitchTimers = []
  glitchPhase.value  = 0
  glitchActive.value = false
  glitchItem.value   = null
  matrixDrawMode     = 'snow'
  stopMatrixCanvas()
  if (process.client) {
    document.documentElement.classList.remove('czone-tv-glitch')
  }
}

function startMatrixCanvas(mode) {
  const canvas = matrixCanvas.value
  if (!canvas) return
  matrixDrawMode = mode

  canvas.width  = window.innerWidth
  canvas.height = window.innerHeight
  const ctx = canvas.getContext('2d')

  // Matrix rain columns
  const fontSize = 14
  const cols  = Math.floor(canvas.width / fontSize)
  const drops = new Array(cols).fill(0).map(() => Math.random() * -(canvas.height / fontSize))

  // Characters used in the falling rain
  const rainChars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ{}[]()<>=+/-_|\\!@#$%^&*;:,.?'

  // Scrolling code overlay
  let codeY = canvas.height
  const codeLineH = 20
  const codeFontSize = 13

  function draw() {
    if (matrixDrawMode === 'snow') {
      // TV static noise – draw at ¼ resolution then scale for performance
      const sw = Math.ceil(canvas.width / 4)
      const sh = Math.ceil(canvas.height / 4)
      const imageData = ctx.createImageData(sw, sh)
      const data = imageData.data
      for (let i = 0; i < data.length; i += 4) {
        const v = Math.random() > 0.5 ? 255 : 0
        data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255
      }
      // Draw small then scale up via drawImage
      const offscreen = document.createElement('canvas')
      offscreen.width  = sw
      offscreen.height = sh
      offscreen.getContext('2d').putImageData(imageData, 0, 0)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(offscreen, 0, 0, canvas.width, canvas.height)
    } else {
      // Matrix rain effect
      ctx.fillStyle = 'rgba(0, 0, 0, 0.05)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      ctx.font = `${fontSize}px monospace`
      for (let i = 0; i < drops.length; i++) {
        const char = rainChars[Math.floor(Math.random() * rainChars.length)]
        // Occasional bright white leader character
        ctx.fillStyle = drops[i] > 0 && Math.random() > 0.97 ? '#ccffcc' : '#00cc44'
        ctx.fillText(char, i * fontSize, drops[i] * fontSize)
        if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) drops[i] = 0
        drops[i] += 0.6
      }

      // Scrolling code block overlay
      codeY -= 1.2
      if (codeY + MATRIX_CODE_LINES.length * codeLineH < 0) {
        codeY = canvas.height + codeLineH
      }
      ctx.font = `${codeFontSize}px "Courier New", monospace`
      const codeX = Math.round(canvas.width * 0.08)
      for (let i = 0; i < MATRIX_CODE_LINES.length; i++) {
        const lineY = codeY + i * codeLineH
        if (lineY < -codeLineH || lineY > canvas.height + codeLineH) continue
        // Highlight the glitchEffect line in brighter green
        const isBright = MATRIX_CODE_LINES[i].includes('glitchEffect') || MATRIX_CODE_LINES[i].includes('triggerGlitch')
        ctx.fillStyle = isBright ? '#7fff7f' : '#00ff41'
        ctx.fillText(MATRIX_CODE_LINES[i], codeX, lineY)
      }
    }
    matrixAnimFrame = requestAnimationFrame(draw)
  }
  draw()
}

function stopMatrixCanvas() {
  if (matrixAnimFrame) {
    cancelAnimationFrame(matrixAnimFrame)
    matrixAnimFrame = null
  }
}

async function captureGlitchItem() {
  const item = glitchItem.value
  if (!item || item.isCapturing) return
  await captureCzoneSearchItem(item)
  stopGlitchEffect()
}

// ── Wishlist state ────────────────────────────────────────────
const wishlistModalVisible      = ref(false)
const wishlistItems             = ref([])
const isLoadingWishlist         = ref(false)
const wishlistCount             = ref(0)
const isLoadingWishlistCount    = ref(false)
const wishlistConfirmingId      = ref(null)
const isProcessingWishlistTrade = ref(false)
let   wishlistConfirmTimer      = null

// ── Trade list state ──────────────────────────────────────────
const tradeListModalVisible = ref(false)
const tradeListItems        = ref([])
const isLoadingTradeList    = ref(false)
const tradeListCount        = ref(0)

const wishlistCountDisplay = computed(() => {
  if (isLoadingWishlistCount.value) return '…'
  return String(wishlistCount.value)
})
const tradeListCountDisplay = computed(() => {
  if (isLoadingTradeList.value) return '…'
  return String(tradeListCount.value)
})

async function loadWishlistCount(username) {
  isLoadingWishlistCount.value = true
  try {
    const res = await $fetch(`/api/wishlist/users/${username}/count`)
    wishlistCount.value = Number(res?.count ?? 0)
  } catch {
    wishlistCount.value = 0
  } finally {
    isLoadingWishlistCount.value = false
  }
}

async function loadWishlistItems(username) {
  isLoadingWishlist.value = true
  try {
    wishlistItems.value = await $fetch(`/api/wishlist/users/${username}`)
    wishlistCount.value = wishlistItems.value.length
  } catch {
    wishlistItems.value = []
  } finally {
    isLoadingWishlist.value = false
  }
}

async function loadTradeListItems(username) {
  isLoadingTradeList.value = true
  try {
    tradeListItems.value = await $fetch(`/api/trade-list/users/${username}`)
    tradeListCount.value = tradeListItems.value.length
  } catch {
    tradeListItems.value = []
  } finally {
    isLoadingTradeList.value = false
  }
}

function openWishlistModal() {
  wishlistModalVisible.value = true
  if (viewedUsername.value) loadWishlistItems(viewedUsername.value)
}
function closeWishlistModal() {
  wishlistModalVisible.value = false
  wishlistConfirmingId.value = null
  if (wishlistConfirmTimer) { clearTimeout(wishlistConfirmTimer); wishlistConfirmTimer = null }
}

function openTradeListModal() {
  tradeListModalVisible.value = true
  if (viewedUsername.value && !tradeListItems.value.length) loadTradeListItems(viewedUsername.value)
}
function closeTradeListModal() {
  tradeListModalVisible.value = false
}

function onWishlistTradeClick(item) {
  if (!item.hasEnough || !(item.viewerOwnedCount || 0) || isProcessingWishlistTrade.value) return
  if (wishlistConfirmingId.value !== item.id) {
    wishlistConfirmingId.value = item.id
    if (wishlistConfirmTimer) clearTimeout(wishlistConfirmTimer)
    wishlistConfirmTimer = setTimeout(() => {
      wishlistConfirmingId.value = null
    }, 5000)
  } else {
    if (wishlistConfirmTimer) { clearTimeout(wishlistConfirmTimer); wishlistConfirmTimer = null }
    wishlistConfirmingId.value = null
    executeWishlistTrade(item)
  }
}

async function executeWishlistTrade(item) {
  isProcessingWishlistTrade.value = true
  try {
    wishlistItems.value = wishlistItems.value.filter(w => w.id !== item.id)
    wishlistCount.value = Math.max(0, wishlistCount.value - 1)
    await $fetch(`/api/wishlist/accept/${item.id}`, { method: 'POST', body: { wishlistItemId: item.id } })
    showSearchToast('Trade completed!', 'success')
    await fetchSelf({ force: true })
    if (wishlistModalVisible.value && viewedUsername.value) await loadWishlistItems(viewedUsername.value)
  } catch (err) {
    showSearchToast(err?.data?.message || 'Failed to complete trade.', 'error')
    if (viewedUsername.value) await loadWishlistItems(viewedUsername.value)
  } finally {
    isProcessingWishlistTrade.value = false
  }
}

function goToTradeWithCtoon(item) {
  closeTradeListModal()
  router.push(`/trade?username=${encodeURIComponent(viewedUsername.value)}&userCtoonId=${encodeURIComponent(item.userCtoonId)}`)
}

// ── Highlight jump (from CtoonInfoCard.vue's "Displayed in cZones" list) ──────
// ?highlightZone=&highlightItem= name a placement by its position in the SAME zone/item
// ordering server/api/czone/[username].get.js and the displayed-in endpoint both use — no
// id-matching needed. Consumed once per loadZone() call, then stripped from the URL so a
// reload/revisit doesn't re-trigger it.
const highlightedToonId = ref(null)
let highlightClearTimer = null
const HIGHLIGHT_MS = 2600

function applyHighlightFromQuery() {
  const zoneIdx = Number(route.query.highlightZone)
  const itemIdx = Number(route.query.highlightItem)
  if (!Number.isInteger(zoneIdx) || !Number.isInteger(itemIdx)) return

  // Strip the query params immediately regardless of whether the target still exists, so a
  // stale/invalid combination (the owner rearranged their zone since the list was shown) never
  // leaves the highlight params sitting in the URL to misfire again on a later reload.
  const { highlightZone, highlightItem, ...rest } = route.query
  router.replace({ query: rest })

  // Bounds-check BEFORE touching activeZone — a negative or now-out-of-range index (the owner
  // deleted a zone, or someone hand-edited the URL) must never land cz.value.activeZone on a
  // slot that doesn't exist: currentZone's own fallback (`?? { background: '', toons: [] }`)
  // would then show a blank zone with no tab reading as "active", a confusing dead end rather
  // than the harmless no-op this is supposed to be.
  const zones = cz.value.zones
  if (!Array.isArray(zones) || zoneIdx < 0 || zoneIdx >= zones.length) return
  const toon = zones[zoneIdx]?.toons?.[itemIdx]
  if (!toon) return

  cz.value.activeZone = zoneIdx

  if (highlightClearTimer) clearTimeout(highlightClearTimer)
  highlightedToonId.value = toon.id
  highlightClearTimer = setTimeout(() => {
    highlightedToonId.value = null
    highlightClearTimer = null
  }, HIGHLIGHT_MS)
}

// ── Favorite cZone (star toggle + list modal) ──────────────────
// Whether the CURRENTLY VIEWED cZone is favorited — seeded by loadZone()'s
// own response (server already computes it relative to the viewer) so the
// star's state is correct with no extra round-trip on first load.
const isFavorited        = ref(false)
const isTogglingFavorite = ref(false)
// Visible to every viewer (owner included) next to the star — seeded by loadZone()'s response
// the same way isFavorited is, and nudged optimistically by this viewer's own toggle below.
const favoriteCount      = ref(0)

async function toggleFavorite() {
  if (isOwnZone.value || !viewedUsername.value || isTogglingFavorite.value) return
  const username = viewedUsername.value
  const next = !isFavorited.value
  isFavorited.value = next // optimistic; reverted on failure below
  favoriteCount.value = Math.max(0, favoriteCount.value + (next ? 1 : -1))
  isTogglingFavorite.value = true
  try {
    await $fetch(`/api/czone/favorites/${encodeURIComponent(username)}`, { method: next ? 'POST' : 'DELETE' })
  } catch {
    isFavorited.value = !next
    favoriteCount.value = Math.max(0, favoriteCount.value + (next ? -1 : 1))
  } finally {
    isTogglingFavorite.value = false
  }
}

const favoritesModalVisible = ref(false)
const favoriteCzones        = ref([])
const isLoadingFavorites    = ref(false)

async function loadFavorites() {
  isLoadingFavorites.value = true
  try {
    const items = await $fetch('/api/czone/favorites')
    favoriteCzones.value = Array.isArray(items) ? items : []
  } catch {
    favoriteCzones.value = []
  } finally {
    isLoadingFavorites.value = false
  }
}

function openFavoritesModal() {
  optionsOpen.value = false
  favoritesModalVisible.value = true
  loadFavorites()
}
function closeFavoritesModal() {
  favoritesModalVisible.value = false
}

function goToFavoritedCzone(username) {
  closeFavoritesModal()
  router.push(`/czone/${encodeURIComponent(username)}`)
}

async function removeFavorite(username) {
  // Remove from the local list immediately — this is the modal the user is
  // looking at, not the star on a zone they're currently viewing, so there's
  // no separate source of truth to reconcile against on failure beyond a
  // silent reload.
  favoriteCzones.value = favoriteCzones.value.filter(f => f.username !== username)
  if (viewedUsername.value === username && isFavorited.value) {
    isFavorited.value = false
    favoriteCount.value = Math.max(0, favoriteCount.value - 1)
  }
  try {
    await $fetch(`/api/czone/favorites/${encodeURIComponent(username)}`, { method: 'DELETE' })
  } catch {
    await loadFavorites()
  }
}

// ── cZone search (username autocomplete) ───────────────────────
// Mirrors Trade.vue's own "Find User" autocomplete (debounce + per-query
// cache + keyboard nav against the same /api/users/search endpoint) rather
// than inventing a new pattern — see that component's onUserQueryInput /
// onUserKeydown for the original. Rendered inside a modal here instead of an
// inline dropdown: this control lives at the very bottom of cz-frame's own
// overflow:hidden box, with no room below (or, on the bottom bar, above) it
// for an anchored suggestion list to open into without being clipped.
const CZONE_SEARCH_MIN_CHARS  = 3
const CZONE_SEARCH_DEBOUNCE_MS = 250

const czoneSearchModalVisible = ref(false)
const czoneSearchQuery        = ref('')
const czoneSearchResults      = ref([])
const isCzoneSearching        = ref(false)
const czoneSearchHighlighted  = ref(-1)
const czoneSearchInputRef     = ref(null)
const czoneSearchCache        = new Map()
let   czoneSearchTimer        = null

function openCzoneSearchModal() {
  czoneSearchModalVisible.value = true
  czoneSearchQuery.value = ''
  czoneSearchResults.value = []
  czoneSearchHighlighted.value = -1
  nextTick(() => czoneSearchInputRef.value?.focus())
}
function closeCzoneSearchModal() {
  czoneSearchModalVisible.value = false
  clearTimeout(czoneSearchTimer)
}

function onCzoneSearchInput() {
  czoneSearchHighlighted.value = -1
  clearTimeout(czoneSearchTimer)
  const q = czoneSearchQuery.value || ''
  if (q.length < CZONE_SEARCH_MIN_CHARS) { czoneSearchResults.value = []; isCzoneSearching.value = false; return }
  czoneSearchTimer = setTimeout(async () => {
    const key = q.toLowerCase()
    try {
      isCzoneSearching.value = true
      if (czoneSearchCache.has(key)) { czoneSearchResults.value = czoneSearchCache.get(key); return }
      const res = await $fetch('/api/users/search', { params: { q, limit: 8 } })
      const items = Array.isArray(res) ? res : (res?.items || [])
      czoneSearchCache.set(key, items)
      czoneSearchResults.value = items
    } catch {
      czoneSearchResults.value = []
    } finally {
      isCzoneSearching.value = false
    }
  }, CZONE_SEARCH_DEBOUNCE_MS)
}

function onCzoneSearchKeydown(e) {
  const max = czoneSearchResults.value.length - 1
  if (e.key === 'ArrowDown') { e.preventDefault(); czoneSearchHighlighted.value = czoneSearchHighlighted.value < max ? czoneSearchHighlighted.value + 1 : 0 }
  else if (e.key === 'ArrowUp') { e.preventDefault(); czoneSearchHighlighted.value = czoneSearchHighlighted.value > 0 ? czoneSearchHighlighted.value - 1 : max }
  else if (e.key === 'Enter') {
    e.preventDefault()
    const item = czoneSearchResults.value[czoneSearchHighlighted.value >= 0 ? czoneSearchHighlighted.value : 0]
    if (item) goToSearchedCzone(item.username)
  } else if (e.key === 'Escape') closeCzoneSearchModal()
}

function goToSearchedCzone(username) {
  closeCzoneSearchModal()
  router.push(`/czone/${encodeURIComponent(username)}`)
}

const currentZone = computed(() => cz.value.zones?.[cz.value.activeZone] ?? { background: '', toons: [] })
const isOwnZone   = computed(() => !!user.value && viewedUsername.value === user.value.username)
// An admin can also edit the Official account's own cZone (background + non-zero zones' toon
// placement) straight from this page, since nobody ever logs in as it — see server/api/czone/
// [username].get.js's own isAdminEditable comment. Gates Build/save/clear the same way isOwnZone
// does everywhere else; personal cosmetics (borders/glows/main-zone) stay isOwnZone-only below,
// since those belong to whichever account is actually logged in, not whichever is being edited.
const canEditZone = computed(() => isOwnZone.value || !!viewedOwner.value?.isAdminEditable)

watch(holidaySignal, async () => {
  if (holidayRedeem.value?.reward?.name) {
    showSearchToast(`Opened! You received ${holidayRedeem.value.reward.name} 🎉`, 'success')
  }
  await loadZone(viewedUsername.value, { keepActiveZone: true })
})

// A recycled copy is removed from any cZone it was placed in server-side
// (recycle.post.js) — refetch so a placed copy doesn't visibly linger here until the next load,
// same reasoning as the holidaySignal watcher just above.
watch(recycleSignal, async () => {
  await loadZone(viewedUsername.value, { keepActiveZone: true })
})

const lastOnlineText = computed(() => {
  if (!viewedOwner.value?.lastActivity) return null
  const diffMs   = Date.now() - new Date(viewedOwner.value.lastActivity).getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
  if (diffDays < 1) return 'Last Online: Today!'
  return `Last Online: ${diffDays} day${diffDays === 1 ? '' : 's'}`
})

function bgUrl(v) {
  if (!v) return ''
  const s = String(v)
  if (/^(https?:)?\/\//.test(s) || s.startsWith('/')) return s
  return `/backgrounds/${s}`
}

const currentBg = computed(() => {
  const src = bgUrl(currentZone.value.background)
  return src ? `url('${src}')` : ''
})

const canvasStyle = computed(() => ({
  backgroundImage: currentBg.value,
}))

// ── Lifecycle ─────────────────────────────────────────────────
const czoneActions = useCzoneActions()

onMounted(() => {
  czoneActions.register(save, clearZone, () => loadZone(viewedUsername.value, { keepActiveZone: true }))
  recalcScale()
  window.addEventListener('resize',    handleWindowResize)
  window.addEventListener('mousemove', onGlobalMove)
  window.addEventListener('mouseup',   onGlobalUp)
  window.addEventListener('touchmove', onGlobalMove, { passive: false })
  window.addEventListener('touchend',  onGlobalUp)
  window.addEventListener('click',     handleOptionsOutsideClick)

  if (topbarEl.value && typeof ResizeObserver !== 'undefined') {
    topbarResizeObserver = new ResizeObserver(() => recalcScale())
    topbarResizeObserver.observe(topbarEl.value)
    // Also observe cz-topbar-right specifically (see that ref's own comment) — its own natural
    // width changing (a longer/shorter username or rank, the cZone Options button or favorite
    // star appearing/disappearing, the cMoon pill's text changing) doesn't necessarily change
    // topbarEl's HEIGHT, which is the only thing the observer above actually reacts to.
    if (topbarRightEl.value) topbarResizeObserver.observe(topbarRightEl.value)
    // And cz-frame itself (see frameEl's own comment) — its rendered WIDTH can change for
    // reasons that have nothing to do with a window resize at all: the sidebar collapsing/
    // expanding, or the separate site-wide scale fit (utils/siteScale.js) recomputing.
    if (frameEl.value) topbarResizeObserver.observe(frameEl.value)
  }
})

// cZone search request state. Declared here, before the immediate watcher below: that watcher
// can run loadZone() -> cancelCzoneSearchLoad() synchronously during setup, and reading a `let`
// before its declaration has executed throws "Cannot access '_searchLoadSeq' before
// initialization" (blank cZone when navigating in already signed in).
//  - _searchLoadSeq: bumped on every start/cancel; a response whose seq is stale is discarded.
//  - _searchInFlight: lets a duplicate trigger (loadZone + the activeZone watcher) reuse the
//    pending request instead of firing a second roll that would overwrite the first result.
let _searchLoadSeq = 0
let _searchInFlight = null // { username, promise }

// Load once the user is available (may not be ready at mount time)
watch(() => user.value?.username, async (loggedInUsername) => {
  if (loggedInUsername && !viewedUsername.value) {
    await loadZone(route.params.username || loggedInUsername)
  }
}, { immediate: true })

// Support URL navigation changes (e.g. when navigate() pushes a new /czone/:username)
watch(() => route.params.username, async (paramUsername) => {
  const target = paramUsername || user.value?.username
  if (target && target !== viewedUsername.value) await loadZone(target)
})


onUnmounted(() => {
  czoneActions.unregister()
  window.removeEventListener('resize',    handleWindowResize)
  window.removeEventListener('mousemove', onGlobalMove)
  window.removeEventListener('mouseup',   onGlobalUp)
  window.removeEventListener('touchmove', onGlobalMove)
  window.removeEventListener('touchend',  onGlobalUp)
  window.removeEventListener('click',     handleOptionsOutsideClick)
  topbarResizeObserver?.disconnect()
  topbarResizeObserver = null
  // clear any leftover drag state
  cancelLongPress()
  cz.value.activeDrag = null
  cz.value.buildMode  = false
  // cancel any pending dimension auto-save
  clearTimeout(_dimSaveTimer)
  if (highlightClearTimer) clearTimeout(highlightClearTimer)
  // stop any active glitch effect
  stopGlitchEffect()
})

// ── Data loading ──────────────────────────────────────────────
// `keepActiveZone`: refresh the zone data in place (e.g. after opening a holiday cToon from the
// modal) without yanking the viewer back to the main zone. Falls back to the main zone if the
// previously active index no longer exists in the reloaded data.
async function loadZone(username, { keepActiveZone = false } = {}) {
  const target = username ?? user.value?.username
  if (!target) return
  const previousZone = cz.value.activeZone
  const sameZone = keepActiveZone && target === viewedUsername.value
  // Set viewedUsername immediately so the Trade/Build button stays visible
  // (and stable in place) while the zone data loads.
  viewedUsername.value = target
  zoneLoading.value    = true
  isFavorited.value    = false
  favoriteCount.value  = 0
  // Drop the previous zone's search toon (and any in-flight search request) right away so it
  // can't linger over — or get applied to — the zone that's loading.
  cancelCzoneSearchLoad()
  try {
    const data = await $fetch(`/api/czone/${target}`)
    cz.value.zones         = data.cZone.zones
    cz.value.mainZoneIndex = data.cZone.mainZoneIndex ?? 0
    cz.value.activeZone    = sameZone && cz.value.zones?.[previousZone]
      ? previousZone
      : cz.value.mainZoneIndex
    viewedOwner.value     = { username: data.ownerName, avatar: data.avatar, lastActivity: data.lastActivity ?? null, cMoon: data.cMoon ?? null, cMoonRankName: data.cMoonRankName ?? null, border: data.border ?? null, glow: data.glow ?? null, isReOrbitRecyclon: !!data.isReOrbitRecyclon, isAdminEditable: !!data.isAdminEditable }
    cz.value.targetUsername = data.ownerName
    applyHighlightFromQuery()
    isFavorited.value      = !!data.isFavorited
    favoriteCount.value    = Number(data.favoriteCount) || 0
    loadCzoneSearchItems()
    eagerLoadMissingDimensions()

    if (user.value && data.ownerId && data.ownerId !== user.value.id) {
      $fetch('/api/points/visit', { method: 'POST', body: { zoneOwnerId: data.ownerId } }).catch(() => {})
      // Reset and reload counts for the new zone owner
      wishlistCount.value  = 0
      tradeListCount.value = 0
      wishlistItems.value  = []
      tradeListItems.value = []
      loadWishlistCount(target)
      loadTradeListItems(target)
    } else {
      // Own zone or no user — clear visitor state
      wishlistCount.value  = 0
      tradeListCount.value = 0
      wishlistItems.value  = []
      tradeListItems.value = []
    }
  } catch (e) {
    console.error('MyCzone: failed to load zone', e)
  } finally {
    zoneLoading.value = false
  }
}

// Reload search items when switching to zone 0; clear them on other zones
watch(() => cz.value.activeZone, (newZone) => {
  if (newZone === 0) {
    // No-ops if loadZone() already has this exact search request in flight.
    loadCzoneSearchItems()
  } else {
    cancelCzoneSearchLoad()
  }
})

async function navigate(type) {
  const from = viewedUsername.value ?? user.value?.username
  if (!from) return
  try {
    const { username } = await $fetch(`/api/czone/${from}/${type}`)
    router.push(`/czone/${username}`)
  } catch (e) {
    console.error('MyCzone: navigate failed', e)
  }
}

function goToMyCzone() {
  if (user.value?.username) {
    router.push(`/czone/${user.value.username}`)
  }
}

async function toggleBuild() {
  if (!canEditZone.value) return
  buildSession++
  if (cz.value.buildMode) {
    // Exit build mode: save first, then switch
    cz.value.buildMode = false
    cz.value.loadingCollection = false
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      mobileSidebarCollapsed.value = true
    }
    await save()
    // Land back on the owner's chosen main zone, not a "first non-empty" guess — see
    // User.mainZoneIndex's own schema comment. Only when the zone being left behind is empty,
    // so mid-edit navigation to a specific (possibly also-empty) zone isn't fought.
    if (cz.value.zones[cz.value.activeZone]?.toons.length === 0) {
      cz.value.activeZone = cz.value.mainZoneIndex
    }
  } else {
    // Enter build mode immediately and let the sidebar show skeleton tiles while the collection
    // loads, rather than blocking the click on the (heavy) collection request. The collection is
    // always re-fetched fresh, so a stale copy from a previous session is cleared first. Backgrounds
    // are NOT fetched here — CzoneEdit loads them the first time the Background tab is opened.
    const session = buildSession
    // viewedUsername when an admin is editing the Official account's cZone, the logged-in
    // user's own otherwise — these only ever differ in that one admin-editing case, since
    // Build was never reachable for anyone else's zone before canEditZone existed.
    const username = viewedUsername.value || user.value?.username
    cz.value.collection = []
    cz.value.backgrounds = []
    cz.value.loadingCollection = !!username
    cz.value.buildMode = true
    mobileSidebarCollapsed.value = false
    if (username) {
      // includeValue: the build sidebar's "sort by value" option (CzoneEdit.vue) needs each
      // item's estimated trade/auction value — the only one of this endpoint's four call sites
      // that does, so it's opt-in server-side (server/api/collection/[username].get.js) to keep
      // Trade.vue's own/partner collection fetches from paying for it.
      $fetch(`/api/collection/${username}`, { query: { includeValue: '1' } })
        .then(data => { if (session === buildSession) cz.value.collection = Array.isArray(data) ? data : [] })
        .catch(e => { console.error('MyCzone: failed to load collection', e) })
        .finally(() => { if (session === buildSession) cz.value.loadingCollection = false })
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────
function canvasRect() { return canvasEl.value?.getBoundingClientRect() }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)) }

function getCoords(e) {
  if (e.touches && e.touches.length > 0) return { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY }
  if (e.changedTouches && e.changedTouches.length > 0) return { clientX: e.changedTouches[0].clientX, clientY: e.changedTouches[0].clientY }
  return { clientX: e.clientX, clientY: e.clientY }
}

function toCanvasCoords(cx, cy) {
  const r = canvasRect()
  if (!r) return { x: 0, y: 0 }
  // Derived from the canvas's own on-screen rectangle rather than from `scale`,
  // because a pointer event's clientX/clientY are in visual pixels while `scale`
  // is only this component's own layout scale. The newsite shell wraps the page
  // in its own `transform: scale()`, so the two differ whenever the shell is
  // scaled down, and dividing by the wrong one drops every toon short of where
  // it was actually released — by 1/shellScale, growing with distance from the
  // transform origin. Same reasoning as pages/fruitsamurai.vue.
  const s = r.width > 0 ? r.width / CANVAS_W : (scale.value || 1)
  return { x: (cx - r.left) / s, y: (cy - r.top) / s }
}

function isOverCanvas(cx, cy) {
  const r = canvasRect()
  return r && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom
}

// ── Toon click: open info modal in view mode ──────────────────
function onToonClick(toon) {
  if (cz.value.buildMode || !toon.ctoonId) return
  openCtoonModal({
    ctoonId: toon.ctoonId,
    userCtoonId: isOwnZone.value ? toon.id : undefined,
    assetPath: toon.assetPath,
    name: toon.name,
    // Public, viewer-independent — every placement already carries it (see
    // server/api/czone/[username].get.js). Lets the info card show "Mint #X" even for a
    // non-owner view, where `toon.id` is a privacy-preserving synthetic token rather than a
    // real UserCtoonId and the server can't resolve a per-copy userCtoon from it at all.
    mintNumber: toon.mintNumber,
    context: { source: 'czone', isOwner: isOwnZone.value, username: viewedUsername.value || '' }
  })
}

// ── Item mousedown: reposition placed toon (desktop drag) ─────
// Dragging a toon that's part of the current multi-selection moves the whole selection
// together; dragging any other toon collapses the selection down to just that one (standard
// click-to-select-single behavior) so a plain drag never silently drags a stale group.
function onItemMouseDown(toon, e) {
  if (toon.locked) return
  const { x, y } = toCanvasCoords(e.clientX, e.clientY)
  if (isDesktop() && selectedToonIds.value.size > 1 && selectedToonIds.value.has(toon.id)) {
    const group = currentZone.value.toons
      // A locked toon never moves, even if it's part of the current selection — the rest of
      // the group still drags together.
      .filter(t => selectedToonIds.value.has(t.id) && !t.locked)
      .map(t => ({ toon: t, offsetX: x - t.x, offsetY: y - t.y }))
    localDrag.value = { group }
  } else {
    if (isDesktop() && cz.value.buildMode) selectedToonIds.value = new Set([toon.id])
    localDrag.value = { toon, offsetX: x - toon.x, offsetY: y - toon.y }
  }
  e.preventDefault()
  e.stopPropagation()
}

// ── Item touchstart: reposition placed toon (touch drag / long-press) ──
function onItemTouchStart(toon, e) {
  // Blocks both the drag-reposition path below AND the long-press-to-delete timer in one
  // guard — a locked toon can't be moved OR removed from a touch device.
  if (toon.locked) return
  const touch = e.touches[0]
  const { x, y } = toCanvasCoords(touch.clientX, touch.clientY)
  if (window.innerWidth <= 768) {
    // Mobile: start long-press timer; drag will begin only if finger moves
    longPressToon.value = { toon, toons: currentZone.value.toons, startClientX: touch.clientX, startClientY: touch.clientY, canvasX: x, canvasY: y }
    longPressTimer.value = setTimeout(() => {
      if (!longPressToon.value) return
      const { toon: lpt, toons: lptoons } = longPressToon.value
      const idx = lptoons.indexOf(lpt)
      if (idx !== -1) lptoons.splice(idx, 1)
      longPressToon.value = null
      longPressTimer.value = null
      localDrag.value = null
    }, LONG_PRESS_DURATION)
  } else {
    localDrag.value = { toon, offsetX: x - toon.x, offsetY: y - toon.y }
  }
  e.preventDefault()
  e.stopPropagation()
}

// ── Remove a specific toon (right-click on item) ──────────────
function removeToon(toon) {
  if (toon.locked) return
  const toons = currentZone.value.toons
  const idx = toons.indexOf(toon)
  if (idx !== -1) toons.splice(idx, 1)
}

// ── Canvas mousedown: start rubber-band multi-select (build mode, desktop only) ──
// Items' own @mousedown handlers stopPropagation, so this only ever fires for a genuine
// background click/drag. Clear the existing selection immediately — a plain click (zero-size
// box on mouseup) then just leaves it cleared, i.e. deselects.
function onCanvasMouseDown(e) {
  if (!cz.value.buildMode || !isDesktop() || e.button !== 0) return
  const { x, y } = toCanvasCoords(e.clientX, e.clientY)
  selectionBox.value = { startX: x, startY: y, curX: x, curY: y }
  selectedToonIds.value = new Set()
}

// ── Canvas touchstart: no-op (toon touch handled at item level) ─
function onCanvasTouchStart(e) {}

// ── Global move (mouse + touch) ───────────────────────────────
function onGlobalMove(e) {
  const { clientX, clientY } = getCoords(e)
  // Cancel long-press if finger moved beyond threshold; start drag instead
  if (longPressToon.value) {
    const dx = Math.abs(clientX - longPressToon.value.startClientX)
    const dy = Math.abs(clientY - longPressToon.value.startClientY)
    if (dx > LONG_PRESS_MOVE_THRESHOLD || dy > LONG_PRESS_MOVE_THRESHOLD) {
      const { toon, canvasX, canvasY } = longPressToon.value
      cancelLongPress()
      localDrag.value = { toon, offsetX: canvasX - toon.x, offsetY: canvasY - toon.y }
    }
  }
  if (cz.value.activeDrag || localDrag.value || selectionBox.value) {
    e.preventDefault()  // prevent page scroll during drag
  }
  if (cz.value.activeDrag) {
    cz.value.ghostX = clientX
    cz.value.ghostY = clientY
  }
  if (localDrag.value) {
    const { x, y } = toCanvasCoords(clientX, clientY)
    if (localDrag.value.group) {
      for (const g of localDrag.value.group) {
        g.toon.x = clamp(x - g.offsetX, 0, canvasW() - toonW(g.toon))
        g.toon.y = clamp(y - g.offsetY, 0, canvasH() - toonH(g.toon))
      }
    } else {
      const t = localDrag.value.toon
      t.x = clamp(x - localDrag.value.offsetX, 0, canvasW() - toonW(t))
      t.y = clamp(y - localDrag.value.offsetY, 0, canvasH() - toonH(t))
    }
  }
  if (selectionBox.value) {
    const { x, y } = toCanvasCoords(clientX, clientY)
    selectionBox.value.curX = x
    selectionBox.value.curY = y
  }
}

// ── Global up (mouse + touch) ─────────────────────────────────
function onGlobalUp(e) {
  cancelLongPress()
  const { clientX, clientY } = getCoords(e)
  if (cz.value.activeDrag && isOverCanvas(clientX, clientY)) {
    const { x, y } = toCanvasCoords(clientX, clientY)
    const c = cz.value.activeDrag.ctoon
    if (!currentZone.value.toons.some(t => t.id === c.id)) {
      const img = new Image()
      img.onload = () => {
        const w = img.naturalWidth
        const h = img.naturalHeight
        currentZone.value.toons.push({
          id: c.id, ctoonId: c.ctoonId, mintNumber: c.mintNumber,
          assetPath: c.assetPath, name: c.name,
          x: clamp(x - w / 2, 0, canvasW() - w),
          y: clamp(y - h / 2, 0, canvasH() - h),
          width: w, height: h,
          isSecondEdition: c.isSecondEdition,
          secondEditionOverlayX: c.secondEditionOverlayX,
          secondEditionOverlayY: c.secondEditionOverlayY,
          secondEditionOverlaySize: c.secondEditionOverlaySize,
        })
      }
      img.src = c.assetPath
    }
  }
  cz.value.activeDrag = null
  localDrag.value     = null

  if (selectionBox.value) {
    const b = selectionBox.value
    const minX = Math.min(b.startX, b.curX), maxX = Math.max(b.startX, b.curX)
    const minY = Math.min(b.startY, b.curY), maxY = Math.max(b.startY, b.curY)
    const newSel = new Set()
    for (const t of currentZone.value.toons) {
      const overlaps = t.x < maxX && t.x + toonW(t) > minX && t.y < maxY && t.y + toonH(t) > minY
      if (overlaps) newSel.add(t.id)
    }
    selectedToonIds.value = newSel
    selectionBox.value = null
  }
}

// ── Right-click: remove toon ──────────────────────────────────
function onContextMenu(e) {
  if (!cz.value.buildMode) return
  const { x, y } = toCanvasCoords(e.clientX, e.clientY)
  const toons = currentZone.value.toons
  for (let i = toons.length - 1; i >= 0; i--) {
    const t = toons[i]
    if (x >= t.x && x <= t.x + toonW(t) && y >= t.y && y <= t.y + toonH(t)) {
      // Skip past a locked toon rather than stopping the search — an unlocked toon stacked
      // underneath it at the same point should still be removable.
      if (t.locked) continue
      toons.splice(i, 1); return
    }
  }
}

// ── Bring toon to front (highest z-index = end of array) ─────
function bringToFrontToon(idx) {
  const toons = currentZone.value.toons
  if (idx < 0 || idx >= toons.length) return
  // Guarded here too, not just by hiding the button (v-if="!toon.locked") — a function-level
  // check is what every other lock-guarded action in this file uses, so this stays safe even if
  // a future caller reaches it some other way.
  if (toons[idx].locked) return
  const [toon] = toons.splice(idx, 1)
  toons.push(toon)
}

// ── Toggle position lock (prevents drag/scale/reorder/delete) ─
// A distinct concept from UserCtoon's own trade-lock (see CtoonInfoCard.vue's "Lock this
// copy") — this is about a placement's position on the canvas, not the copy's trade
// eligibility, and is plain per-placement JSON state in CZone.layoutData, same as sizeScale.
function toggleToonLock(idx) {
  const toon = currentZone.value.toons[idx]
  if (!toon) return
  toon.locked = !toon.locked
}

// ── Cycle toon display size (1× → 0.5× → 2× → 1× …) ─────────
function cycleToonSize(idx) {
  const toon = currentZone.value.toons[idx]
  if (!toon || toon.locked) return
  const cur = toon.sizeScale || 1
  const next = SIZE_CYCLE[(SIZE_CYCLE.indexOf(cur) + 1) % SIZE_CYCLE.length]
  toon.sizeScale = next
  // Re-clamp position so the toon never escapes canvas bounds after growing
  toon.x = clamp(toon.x, 0, canvasW() - toonW(toon))
  toon.y = clamp(toon.y, 0, canvasH() - toonH(toon))
}

// ── Populate toon dimensions from natural image size on load ──
function onToonImgLoad(e, toon) {
  if (!toon.width)  toon.width  = e.target.naturalWidth
  if (!toon.height) toon.height = e.target.naturalHeight
}

// ── Eagerly resolve missing toon dimensions on the client ─────
// The Vue template @load handler can miss cached images during SSR
// hydration (the event fires before Vue attaches the listener).
// We create throwaway Image objects so the load always completes,
// then reactively update any toons that lacked stored dimensions.
// If the viewer owns the zone we also schedule a background save
// so the dimensions are persisted and the flash never recurs.
let _dimSaveTimer = null
function eagerLoadMissingDimensions() {
  if (typeof window === 'undefined') return
  const zones = cz.value.zones
  let outstanding = 0
  let anyNew = false

  for (const zone of zones) {
    for (const toon of zone.toons) {
      if (toon.width && toon.height) continue
      outstanding++
      const img = new Image()
      img.onload = () => {
        if (!toon.width)  { toon.width  = img.naturalWidth;  anyNew = true }
        if (!toon.height) { toon.height = img.naturalHeight; anyNew = true }
        outstanding--
        if (outstanding === 0 && anyNew && isOwnZone.value && !cz.value.buildMode) {
          clearTimeout(_dimSaveTimer)
          _dimSaveTimer = setTimeout(() => save(), 1500)
        }
      }
      img.onerror = () => { outstanding-- }
      img.src = toon.assetPath
    }
  }
}

// ── ReOrbit Recyclon: Empty ──────────────────────────────────────
const emptyPending = ref(false)
async function emptyRecyclon() {
  if (emptyPending.value) return
  emptyPending.value = true
  try {
    const res = await $fetch('/api/czone/recyclon/empty', { method: 'POST' })
    showSearchToast('Emptied! ♻️')
    if (res?.soundPath) {
      try { new Audio(res.soundPath).play().catch(() => {}) } catch {}
    }
    await loadZone(viewedUsername.value, { keepActiveZone: true })
  } catch (err) {
    showSearchToast(err?.data?.statusMessage || err?.statusMessage || 'Could not empty.', 'error')
  } finally {
    emptyPending.value = false
  }
}

// ── cZone Search helpers ──────────────────────────────────────
function showSearchToast(message, type = 'success') {
  if (searchToastTimer) clearTimeout(searchToastTimer)
  searchToast.message = message
  searchToast.type    = type
  searchToast.visible = true
  searchToastTimer = setTimeout(() => { searchToast.visible = false }, 2500)
}

function randomSearchPosition(size) {
  const maxX = Math.max(0, CANVAS_W - size)
  const maxY = Math.max(0, CANVAS_H - size)
  return {
    x: Math.floor(Math.random() * (maxX + 1)),
    y: Math.floor(Math.random() * (maxY + 1))
  }
}

function buildSearchItems(items) {
  return items.map((entry) => {
    const size = SEARCH_TOON_SIZE
    const pos  = randomSearchPosition(size)
    return {
      appearanceId: entry.appearanceId,
      cZoneSearchId: entry.cZoneSearchId,
      ctoonId: entry.ctoon?.id,
      name: entry.ctoon?.name || 'cToon',
      assetPath: entry.ctoon?.assetPath,
      rarity: entry.ctoon?.rarity,
      series: entry.ctoon?.series,
      set: entry.ctoon?.set,
      glitchEffect: entry.glitchEffect || false,
      x: pos.x,
      y: pos.y,
      size,
      isCapturing: false,
      key: `search-${entry.appearanceId}`
    }
  }).filter(item => item.ctoonId && item.assetPath)
}

// Every search request is a fresh server-side roll (and writes new appearance rows), so a
// request must only ever be applied if it's still the latest one for the zone being viewed.
// See _searchLoadSeq / _searchInFlight, declared above the immediate user watcher.

function cancelCzoneSearchLoad() {
  _searchLoadSeq++
  _searchInFlight = null
  czoneSearchItems.value = []
}

function loadCzoneSearchItems() {
  const username = viewedUsername.value
  // Search toons only render on zone 0 for visitors — don't spend a roll when they'd be hidden.
  if (!user.value?.id || !username || user.value.username === username || cz.value.activeZone !== 0) {
    cancelCzoneSearchLoad()
    return Promise.resolve()
  }
  if (_searchInFlight?.username === username) return _searchInFlight.promise

  const seq = ++_searchLoadSeq
  czoneSearchItems.value = []
  const promise = _fetchCzoneSearchItems(username, seq).finally(() => {
    if (_searchInFlight?.promise === promise) _searchInFlight = null
  })
  _searchInFlight = { username, promise }
  return promise
}

async function _fetchCzoneSearchItems(username, seq) {
  try {
    const tz  = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const res = await $fetch(`/api/czone/${username}/searches`, {
      query: { tz, zoneIndex: 0 }
    })
    // Superseded (zone changed, navigated away, switched zones) — discard this result.
    if (seq !== _searchLoadSeq) return
    const items = Array.isArray(res?.items) ? res.items : []

    for (const item of items) {
      if (!item.selectionLog) continue
      const { name, dbChancePercent, relativeChancePercent, poolDetails } = item.selectionLog
      console.log(
        `[cZone Search] Selected: "${name}" | DB chance: ${dbChancePercent}% | Relative chance: ${relativeChancePercent}%`
      )
      console.log('[cZone Search] Prize pool details:', poolDetails)
    }

    czoneSearchItems.value = buildSearchItems(items)
    // Trigger glitch effect for any item that has it enabled
    const glitchTrigger = czoneSearchItems.value.find(item => item.glitchEffect)
    if (glitchTrigger) startGlitchEffect(glitchTrigger)
  } catch (err) {
    console.error('MyCzone: failed to load cZone search items', err)
    if (seq === _searchLoadSeq) czoneSearchItems.value = []
  }
}

async function captureCzoneSearchItem(item) {
  if (!item || item.isCapturing) return
  item.isCapturing = true
  try {
    const res  = await $fetch('/api/czone/searches/capture', {
      method: 'POST',
      body: { appearanceId: item.appearanceId }
    })
    const name = res?.ctoon?.name || item.name
    showSearchToast(`Captured ${name}!`, 'success')
    capturedCtoon.value = res?.ctoon ? { ...res.ctoon } : {
      name: item.name,
      assetPath: item.assetPath,
      rarity: item.rarity,
      series: item.series,
      set: item.set,
      captureCount: 1,
      ownedCount: 1
    }
    captureModalVisible.value = true
    czoneSearchItems.value = czoneSearchItems.value.filter(i => i.appearanceId !== item.appearanceId)
  } catch (err) {
    const message = err?.data?.statusMessage || 'Failed to capture cToon.'
    showSearchToast(message, 'error')
    if (String(message).toLowerCase().includes('already')) {
      czoneSearchItems.value = czoneSearchItems.value.filter(i => i.appearanceId !== item.appearanceId)
      return
    }
    item.isCapturing = false
  }
}

function closeCaptureModal() {
  captureModalVisible.value = false
  capturedCtoon.value = null
}

// ── Save / Clear (called from CzoneEdit emits via page) ───────
async function save() {
  if (!canEditZone.value) return
  cz.value.saving = true
  try {
    await $fetch('/api/czone/save', {
      method: 'POST',
      body: {
        zones: cz.value.zones.map(z => ({ background: z.background, toons: z.toons })),
        // Only ever sent for the admin-editing-the-Official-account case — see save.post.js's
        // own targetUsername comment. Never sent for an ordinary self-edit.
        ...(isOwnZone.value ? {} : { targetUsername: viewedUsername.value }),
      },
    })
  } catch (e) {
    console.error('MyCzone: save failed', e)
  } finally {
    cz.value.saving = false
  }
}

function clearZone() {
  if (!canEditZone.value) return
  currentZone.value.toons = []
}

defineExpose({ save, clearZone })
</script>

<style scoped>
.myczone {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 800px;
  margin: 0 auto;
  user-select: none;
  position: relative;
  box-sizing: border-box;
  /* border-radius clips an element's OWN background to its rounded shape too, not just its
     children — so cz-frame's rounded corners always leave a tiny wedge (outside the curve, inside
     its own sharp bounding box) that cz-frame itself can never paint, no matter what background
     it's given. That wedge shows through to whatever sits directly behind cz-frame, which is
     this element — so it needs the same fill, otherwise that sliver reveals the page's dark
     background instead of matching. Squares, so it isn't clipped by its own radius the way
     cz-frame is, and paints flush all the way into the corner. */
  background: var(--OrbitLightBlue);
}

/* ── Henry Orbit's Recyclon header (see the template's own comment) ──────────────────────── */
.cz-recyclon-header {
  font-size: 20px;
  font-weight: 800;
  text-align: center;
  margin: 0 0 8px;
  color: #1f2937;
}

/* Purely a positioning/clipping context when no border is equipped — same box a cZone with no
   cMoon affiliation at all would have. overflow: hidden clips the topbar/canvas/bottombar
   children's own square corners to this frame's rounded ones.
   GLOW stays zero-layout-impact exactly as before: its ring is painted on the ::after
   pseudo-element below, absolutely positioned over the whole frame so it paints on top of the
   topbar/canvas/bottombar's own opaque backgrounds regardless, while contributing zero size to
   the frame itself (position: absolute removes it from flow entirely).
   BORDER is different: cz-topbar and cz-bottombar recolor their OWN backgrounds directly (see
   those rules below) — no padding, no extra height. cz-frame's own background only matters as
   the fallback fill that shows through cz-canvas-outer's horizontal inset (see
   .cz-frame--bordered below and cz-canvas-outer's own margin: 0 auto centering) — recalcScale()
   reserves WIDTH for that inset only, never height (see the borderPx note above recalcScale()). */
.cz-frame {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  box-sizing: border-box;
  /* Matches the topbar/bottombar's own default background — mostly redundant with them since
     they already fill this box edge-to-edge, but keeps the fallback sane if a future child ever
     doesn't. The actual corner fix lives on .myczone below: border-radius clips even an
     element's OWN background to its rounded shape, so this can never paint the tiny wedge
     outside its own curve — only whatever's directly behind it can. */
  background: var(--OrbitLightBlue);
  border-radius: 10px;
  overflow: hidden;
}

/* No padding here any more — BORDER no longer frames the whole widget as one picture-frame
   padding/background (that grew the topbar/bottombar's own box and consumed vertical space the
   admin never asked for). This rule now only swaps cz-frame's OWN background to the border
   color, which has exactly one visible effect: cz-canvas-outer is centered (margin: 0 auto) in a
   row narrower than cz-frame's full width whenever a border's thickness is equipped (see
   recalcScale()'s borderPx term), so the leftover space on its left/right reveals THIS
   background instead of the plain OrbitLightBlue default — i.e. matching color on the sides of
   the canvas. cz-topbar/cz-bottombar read the same --cz-border-color directly (see their own
   rules) rather than relying on this fallback, since they always stay full width. */
.cz-frame--bordered {
  background: var(--cz-border-color, var(--OrbitLightBlue));
}

.cz-frame--glowing::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}

/* The alternative cosmetic to the solid border above — a pulsing colored glow around the same
   frame, instead of a hard-edged color fill. Reads its own --cz-glow-* custom properties (not the
   border's --cz-border-*) so it renders correctly and stays visible even in the (normally-
   prevented, but not CSS-enforced) case where a border happens to be active at the same time from
   a different cMoon. Three shadow layers pulse together — a solid inner ring (--cz-glow-
   thickness), a bright rim sliver (the lightened tint, for shimmer), and a soft bloom
   (--cz-glow-radius, the "glow" itself) — plus a filter: brightness() pulse riding along on top,
   so it reads as genuinely radiant rather than just a shadow changing size. --cz-glow-speed sets
   the whole cycle's duration (admin-customizable "how fast it glows"). */
.cz-frame--glowing::after {
  animation: cz-frame-glow-pulse var(--cz-glow-speed, 2.4s) ease-in-out infinite;
  opacity: var(--cz-glow-opacity, 1);
}
@keyframes cz-frame-glow-pulse {
  0%, 100% {
    box-shadow:
      inset 0 0 0 var(--cz-glow-thickness, 6px) var(--cz-glow-color, #fff),
      inset 0 0 0 calc(var(--cz-glow-thickness, 6px) + 2px) var(--cz-glow-color-light, #fff),
      inset 0 0 calc(var(--cz-glow-radius, 16px) * 0.7) calc(var(--cz-glow-radius, 16px) * 0.35) var(--cz-glow-color, #fff);
    filter: brightness(1);
  }
  50% {
    box-shadow:
      inset 0 0 0 calc(var(--cz-glow-thickness, 6px) + 3px) var(--cz-glow-color, #fff),
      inset 0 0 0 calc(var(--cz-glow-thickness, 6px) + 6px) var(--cz-glow-color-light, #fff),
      inset 0 0 var(--cz-glow-radius, 16px) calc(var(--cz-glow-radius, 16px) * 0.65) var(--cz-glow-color, #fff);
    filter: brightness(1.35);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cz-frame--glowing::after {
    animation: none;
    filter: brightness(1.15);
    box-shadow:
      inset 0 0 0 calc(var(--cz-glow-thickness, 6px) + 2px) var(--cz-glow-color, #fff),
      inset 0 0 0 calc(var(--cz-glow-thickness, 6px) + 5px) var(--cz-glow-color-light, #fff),
      inset 0 0 calc(var(--cz-glow-radius, 16px) * 0.85) calc(var(--cz-glow-radius, 16px) * 0.5) var(--cz-glow-color, #fff);
  }
}

/* ── Top bar ── */
.cz-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  /* min-height, not height: the owner-info block's content is variable (rank line only shows
     for some viewers, the border-equip picker adds rows when open, ...) — a fixed height with
     align-items:center let taller content silently overflow both above AND below this bar
     without the bar itself growing, which could visually overlap the canvas immediately below
     it (a later sibling paints over an earlier one wherever they occupy the same space). TOPBAR_H
     still sets the normal-case height so the bar doesn't look sparse when content IS short. */
  min-height: v-bind(TOPBAR_H + 'px');
  box-sizing: border-box;
  padding: 4px 6px;
  gap: 6px;
  /* Recolored directly to the equipped BORDER effect's color when one is active (see
     czFrameCosmeticStyle) — same var() the frame's own fallback fill reads, so an unbordered
     cZone (fallback to OrbitLightBlue) looks identical to before this cosmetic existed. */
  background: var(--cz-border-color, var(--OrbitLightBlue));
  border-bottom: 2px solid var(--OrbitDarkBlue);
}

/* flex-grow so this box actually claims the row's leftover space (cz-topbar-right keeps its own
   natural width via flex-shrink: 0), and min-width: 0 so it CAN be constrained below its
   children's combined natural width when that space runs out — zone tabs plus the My cZone
   button (visitors only) can be wider than what's left next to cZone Options/owner info.
   Without min-width: 0, a flex item's default auto min-width refuses to shrink below its
   content's width at all, so the overflow would silently spill past cz-frame's own
   overflow: hidden and disappear off the right edge instead of wrapping. flex-wrap here turns
   that same overflow into a second line instead — nothing is ever cut off, just shorter/taller
   depending on how much content the owner actually has equipped. */
.cz-topbar-left {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
  flex-wrap: wrap;
  gap: 4px;
  row-gap: 4px;
}

.cz-zone-tab {
  font-size: 0.65rem;
  padding: 2px 7px;
  border-radius: 4px;
  border: 1px solid rgba(255,255,255,0.3);
  background: rgba(0,0,0,0.2);
  color: rgba(255,255,255,0.7);
  cursor: pointer;
}
.cz-zone-tab.active { background: var(--OrbitDarkBlue); color: #fff; border-color: transparent; }

.cz-topbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* Trigger button for the "cZone Options" dropdown — same box as the old standalone Art Mode
   button it replaces, so this corner of the topbar keeps the same footprint at every width. */
.cz-options { position: relative; }
.cz-options-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  height: 26px;
  padding: 0 10px;
  font-size: 0.66rem;
  font-weight: bold;
  color: #fff;
  background: rgba(0,0,0,0.2);
  border: 1px solid rgba(255,255,255,0.35);
  border-radius: 14px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s, border-color 0.15s;
}
.cz-options-btn:hover { background: rgba(0,0,0,0.32); }
.cz-options-btn.active {
  background: var(--OrbitDarkBlue);
  border-color: #fff;
}
.cz-options-icon { font-size: 0.82rem; line-height: 1; }

/* The dropdown itself — anchored to the trigger button's own wrapper (.cz-options), not the
   whole topbar-right row, so it opens in the same spot regardless of how wide cz-owner-info
   next to it happens to be. Right-aligned (not left, like the old per-cosmetic pickers it
   absorbed) because this trigger sits at the right edge of the topbar: opening leftward keeps
   the panel inside the frame's own overflow:hidden bounds instead of risking clipping off the
   right edge on narrow/mobile widths. */
.cz-options-panel {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 4px;
  z-index: 50;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: max-content;
  max-width: min(230px, calc(100vw - 24px));
  padding: 8px;
  border-radius: 8px;
  background: var(--OrbitDarkBlue);
  box-shadow: 0 4px 12px rgba(0,0,0,0.4);
}
.cz-options-toggle {
  display: flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border-radius: 14px;
  border: 1px solid rgba(255,255,255,0.35);
  background: rgba(0,0,0,0.2);
  color: #fff;
  font-size: 0.64rem;
  font-weight: bold;
  white-space: nowrap;
  cursor: pointer;
}
.cz-options-toggle.active { background: var(--OrbitLightBlue); border-color: #fff; }
.cz-options-label { font-size: 0.62rem; font-weight: 600; color: rgba(255,255,255,0.8); }
.cz-options-choices { display: flex; flex-wrap: wrap; gap: 4px; }

.cz-owner-info {
  display: flex;
  align-items: center;
  gap: 5px;
  background: var(--OrbitDarkBlue);
  border-radius: 4px;
  padding: 2px 8px 2px 4px;
}
.cz-owner-avatar { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
/* Centered rather than left- or right-aligned: the username/rank/last-seen lines are each a
   different natural width, so any one-sided alignment leaves a visibly empty gap on the other
   side of the shorter lines within this shrink-to-fit label. Centering splits that gap evenly
   instead of concentrating it in one corner. */
/* ownerLabelScale (see script setup) is the tier-2 fallback shrink — only ever less than 1 once
   shrinking the rank text alone (cMoonRankScale, on .cz-owner-cmoon-rank below) couldn't fully
   resolve an overflow on its own (a long username can do this by itself, with no rank text
   involved at all — confirmed while building this fix). Applied to every font-size in this
   label, not just .cz-owner-label's own, since none of the others inherit it via em. */
.cz-owner-label  { font-size: calc(0.68rem * v-bind(ownerLabelScale)); color: #fff; white-space: nowrap; text-align: center; }
.cz-owner-prefix  { font-size: calc(0.6rem * v-bind(ownerLabelScale)); text-transform: uppercase; color: rgba(255,255,255,0.55); margin-right: 3px; }
.cz-owner-lastseen { font-size: calc(0.58rem * v-bind(ownerLabelScale)); color: rgba(255,255,255,0.5); white-space: nowrap; }
.cz-owner-cmoon-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  text-decoration: none;
  vertical-align: middle;
  /* Expands the tappable area well past this pill's tiny visual footprint without disturbing
     surrounding layout — matching padding and negative margin cancel out for flow purposes
     (same "44px hit area, unchanged visual size" idea as AdminCMoon.vue's .cm-tap, applied via
     the inline-text equivalent since this sits mid-line rather than as a block button). */
  padding: 12px 6px;
  margin: -12px -6px;
}
.cz-owner-cmoon-avatar {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}
.cz-owner-cmoon {
  display: inline-block;
  padding: 0 5px;
  border-radius: 3px;
  font-weight: 600;
  font-size: calc(0.68rem * v-bind(ownerLabelScale));
  line-height: 1.4;
}
.cz-owner-cmoon-rank {
  /* Both shrink tiers apply here (see script setup's recalcOwnerRankScale): cMoonRankScale first
     (shrinks only this text, independent of the rest of the badge), then ownerLabelScale on top
     of it if that alone wasn't enough to resolve the overflow (the same fallback every other
     font-size in this label also gets). */
  font-size: calc(0.6rem * v-bind(cMoonRankScale) * v-bind(ownerLabelScale));
  font-weight: 600;
  color: #ffd75e;
}

/* A permanent "has prestiged" badge — holographic/prismatic shimmer, same treatment as
   CMoonRaidFighter.vue's rf-prestige-badge in the raid screen and CMoonPage.vue's team-level
   cmp-prestige-badge, just applied to this player's own cZone header. Only tier 2 (ownerLabelScale)
   applies here, same as cz-owner-prefix above — this isn't the rank-text element tier 1 targets. */
.cz-owner-prestige-badge {
  display: inline-block;
  margin-left: 4px;
  font-size: calc(0.6rem * v-bind(ownerLabelScale));
  font-weight: 800;
  white-space: nowrap;
  background: linear-gradient(90deg, #ff5ec0, #ffd75e, #4fd6ff, #8a5cf6, #ff5ec0);
  background-size: 300% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  animation: cz-owner-prestige-shimmer 3s linear infinite;
}
@keyframes cz-owner-prestige-shimmer {
  0% { background-position: 0% 50%; }
  100% { background-position: 300% 50%; }
}
@media (prefers-reduced-motion: reduce) {
  .cz-owner-prestige-badge { animation: none; }
}

/* cMoon border/glow equip options — rendered inside the "cZone Options" panel above
   (.cz-options-panel), not their own dropdowns anymore, but each option button itself keeps
   this same pill styling. */
.cz-cosmetic-option {
  min-height: 28px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--cz-border-color, rgba(255,255,255,0.4));
  background: transparent;
  color: #fff;
  font-size: 0.6rem;
  cursor: pointer;
}
.cz-cosmetic-option.active { background: var(--cz-border-color, rgba(255,255,255,0.25)); font-weight: 700; }

/* ── Skeleton placeholders (shown while a new cZone is loading) ── */
.cz-skeleton {
  background: rgba(255, 255, 255, 0.18);
  animation: cz-skeleton-pulse 1.2s ease-in-out infinite;
}
.cz-skeleton-avatar { border-radius: 50%; }
.cz-skeleton-line { border-radius: 3px; margin: 2px 0; }
.cz-skeleton-username { width: 88px; height: 9px; }
.cz-skeleton-lastseen { width: 64px; height: 7px; }
@keyframes cz-skeleton-pulse {
  0%, 100% { opacity: 1;   }
  50%      { opacity: 0.4; }
}

@media (max-width: 768px) {
  .cz-topbar {
    flex-direction: column;
    align-items: stretch;
    height: auto;
    gap: 4px;
  }
  .cz-topbar-left {
    flex-wrap: wrap;
  }
  .cz-topbar-right {
    order: -1;
    width: 100%;
    justify-content: space-between;
  }
  /* cz-topbar-right's space-between pushes .cz-options (the trigger's wrapper) to the far LEFT
     of this now full-width row, with cz-owner-info at the far right — the opposite of the
     desktop layout the panel's default right:0 anchoring assumes. Left-anchoring here instead
     keeps the panel growing rightward from that left edge, inside cz-frame's overflow: hidden
     bounds, instead of mostly off-screen to the left. */
  .cz-options-panel {
    left: 0;
    right: auto;
  }
}

@media (max-width: 480px) {
  .cz-options-btn { font-size: 0.6rem; padding: 0 8px; }
}

/* ── Canvas ── */
.cz-canvas-outer {
  /* width/height/position/overflow/margin set inline via outerScaleStyle */
  flex-shrink: 0;
  background: var(--OrbitDarkBlue);
}

.cz-canvas-inner {
  /* width/height/transform set inline via innerScaleStyle */
}

.cz-canvas {
  position: relative;
  width: 800px;
  height: 600px;
  overflow: hidden;
  background-color: var(--OrbitDarkBlue);
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  cursor: default;
}

.cz-item {
  position: absolute;
  cursor: default;
  pointer-events: none;
}

.cz-item.is-dragging { opacity: 0.5; }
.cz-item.is-viewable { pointer-events: auto; cursor: pointer; }
.cz-item.is-viewable:hover { filter: brightness(1.1); }
.cz-item.is-build { pointer-events: auto; cursor: grab; }
.cz-item.is-build.is-dragging { cursor: grabbing; }
.cz-item.is-selected {
  outline: 2px solid #4da3ff;
  outline-offset: 2px;
  box-shadow: 0 0 6px rgba(77, 163, 255, 0.8);
}

/* Briefly draws the eye to a placement jumped to from the "Displayed in cZones" list — see
   applyHighlightFromQuery(). z-index lifts it above neighbors so the glow isn't clipped by
   whatever's stacked on top. */
.cz-item.is-highlighted {
  z-index: 70;
  animation: cz-highlight-pulse 1.3s ease-in-out 2;
}
@keyframes cz-highlight-pulse {
  0%, 100% { outline: 3px solid rgba(250, 204, 21, 0); box-shadow: none; }
  50% { outline: 3px solid #facc15; outline-offset: 3px; box-shadow: 0 0 16px 4px rgba(250, 204, 21, 0.85); }
}

.cz-selection-box {
  position: absolute;
  border: 1px dashed #4da3ff;
  background: rgba(77, 163, 255, 0.15);
  pointer-events: none;
  z-index: 50;
}
.cz-item.is-long-pressing {
  animation: cz-long-press-shrink 2s linear forwards;
  transform-origin: center;
}
@keyframes cz-long-press-shrink {
  0%   { transform: scale(1);    filter: brightness(1); }
  60%  { transform: scale(0.85); filter: brightness(1.25) drop-shadow(0 0 6px rgba(255,80,80,0.8)); }
  100% { transform: scale(0.65); filter: brightness(1.5)  drop-shadow(0 0 10px rgba(255,80,80,1)); }
}

/* OG gToon round card: a square as large as fits the placement box, centered. */
.cz-item-og {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  container-type: size;
  pointer-events: none;
}
.cz-item-og > .gtoon-card-host {
  width: min(100cqw, 100cqh);
}
.cz-item-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
  pointer-events: none;
  display: block;
}

.cz-item-btns {
  position: absolute;
  top: 2px;
  right: 2px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 10;
  pointer-events: auto;
}

.cz-bring-front-btn,
.cz-size-cycle-btn,
.cz-lock-toggle-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 3px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  flex-shrink: 0;
}
.cz-bring-front-btn:hover,
.cz-size-cycle-btn:hover,
.cz-lock-toggle-btn:hover { background: white; }
.cz-bring-front-btn svg,
.cz-size-cycle-btn svg,
.cz-lock-toggle-btn svg { width: 16px; height: 16px; color: black; }
/* Locked state reads as "on" at a glance — amber, matching the trade-lock's own
   CtoonInfoCard.vue treatment (.ctic-lock-row--on) rather than inventing a new color. */
.cz-lock-toggle-btn--on {
  background: #f59e0b;
}
.cz-lock-toggle-btn--on:hover { background: #d97706; }
.cz-lock-toggle-btn--on svg { color: white; }

@media (max-width: 768px) {
  .cz-item-btns { gap: 4px; }
  .cz-bring-front-btn,
  .cz-size-cycle-btn,
  .cz-lock-toggle-btn {
    width: 36px;
    height: 36px;
    padding: 6px;
  }
  .cz-bring-front-btn svg,
  .cz-size-cycle-btn svg,
  .cz-lock-toggle-btn svg {
    width: 20px;
    height: 20px;
  }
}

/* ── Bottom bar ── */
.cz-bottombar {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  padding: 3px 8px;
  /* Same recolor as cz-topbar above — see its comment. */
  background: var(--cz-border-color, var(--OrbitLightBlue));
  border-top: 2px solid var(--OrbitDarkBlue);
  height: v-bind(BOTTOMBAR_H + 'px');
  box-sizing: border-box;
}

/* The "My cZone" button now lives in cz-topbar-left (next to Build/zone-tabs/cosmetics) instead
   of here — see that button's usage above — so it fills the topbar's leftover space instead of
   the cMoon page banner that used to occupy this bar's middle slot (removed: it caused layout
   issues at small widths). */
.cz-myczone-btn { flex-shrink: 0; }

.cz-build-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  font-size: 0.62rem;
  font-style: italic;
  color: rgba(255,255,255,0.7);
  text-align: center;
  flex: 1;
}
.cz-build-hint-mobile  { display: none; }
.cz-build-hint-desktop { display: inline; }
@media (max-width: 768px) {
  .cz-build-hint-mobile  { display: inline; }
  .cz-build-hint-desktop { display: none; }
}

.cz-nav-buttons {
  display: flex;
  align-items: center;
  margin-left: auto;
  gap: 0;
  flex-shrink: 0;
}

.cz-nav-btn {
  display: block;
  height: calc(v-bind(BOTTOMBAR_H + 'px') - 10px);
  width: auto;
  cursor: pointer;
  image-rendering: pixelated;
  opacity: 0.85;
  transition: opacity 0.1s;
  margin: 0 -1px;
}
.cz-nav-btn:hover { opacity: 1; }

/* ── Wishlist / Trade List buttons (topbar) ── */
.cz-wl-btn {
  font-size: 0.65rem;
}

/* ── Shared modal overlay + shell ── */
.cz-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 9980;
  background: rgba(0,0,0,0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  overflow-y: auto;
}

.cz-modal {
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 4px 24px rgba(0,0,0,0.35);
  width: 100%;
  max-width: 480px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #111;
}

.cz-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: var(--OrbitDarkBlue);
  color: #fff;
  font-size: 0.82rem;
  font-weight: bold;
  flex-shrink: 0;
}

.cz-modal-close {
  background: transparent;
  border: none;
  color: rgba(255,255,255,0.7);
  font-size: 1rem;
  cursor: pointer;
  line-height: 1;
  padding: 0 2px;
}
.cz-modal-close:hover { color: #fff; }

.cz-modal-body {
  overflow-y: auto;
  padding: 12px;
  flex: 1;
}

.cz-modal-loading,
.cz-modal-empty {
  text-align: center;
  color: #666;
  font-size: 0.8rem;
  padding: 24px 0;
}

/* ── Wishlist / Trade List grid ── */
.cz-wl-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.cz-wl-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  border: 1px solid #ddd;
  border-radius: 5px;
  padding: 8px 6px;
  font-size: 0.72rem;
  text-align: center;
}

.cz-wl-card--clickable {
  cursor: pointer;
  transition: background 0.1s, border-color 0.1s;
}
.cz-wl-card--clickable:hover {
  background: #f0f4ff;
  border-color: var(--OrbitDarkBlue);
}

.cz-wl-img {
  width: 64px;
  height: 64px;
  object-fit: contain;
  image-rendering: pixelated;
  margin-bottom: 5px;
}

.cz-wl-img--clickable { cursor: pointer; }
.cz-wl-img--clickable:hover { filter: brightness(1.1); }

.cz-wl-name  { font-weight: 600; font-size: 0.72rem; margin: 2px 0; }
.cz-wl-pts   { color: #444; margin: 1px 0; }
.cz-wl-owned { color: #555; margin: 1px 0; }
.cz-wl-mint  { color: #555; margin: 1px 0; font-size: 0.67rem; }
.cz-wl-mint--disabled { color: #e53e3e; }

.cz-tl-hint {
  font-size: 0.72rem;
  color: #666;
  margin-bottom: 10px;
  font-style: italic;
}

/* ── Favorite cZones modal ── */
.cz-fav-list { display: flex; flex-direction: column; gap: 6px; }
.cz-fav-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid #ddd;
  border-radius: 5px;
  padding: 4px 6px;
}
.cz-fav-row-link {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  background: none;
  border: none;
  padding: 4px 2px;
  cursor: pointer;
  text-align: left;
}
.cz-fav-row-link:hover .cz-fav-username { text-decoration: underline; }
.cz-fav-avatar { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
.cz-fav-username { font-size: 0.78rem; font-weight: 600; color: #111; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cz-fav-remove {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid #e5c200;
  background: #fffbe6;
  color: #d4a900;
  font-size: 0.95rem;
  cursor: pointer;
}
.cz-fav-remove:hover { background: #fff2b8; }

/* ── Favorite star toggle (topbar) ── */
/* A normal flex sibling in cz-topbar-right, not an absolutely/negative-margin
   expanded hit target like cz-owner-cmoon-link: this sits at the frame's
   bottom-most/right-most corner with no slack around it, so an expanded tap
   area would overlap cz-options-btn's own clickable region. Sized to match
   the topbar's own established button height (cz-options-btn) instead. */
.cz-fav-star {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.35);
  background: rgba(0,0,0,0.2);
  color: #ffd75e;
  font-size: 0.95rem;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.cz-fav-star:hover { background: rgba(0,0,0,0.32); }
.cz-fav-star.active { background: rgba(255,215,94,0.22); border-color: #ffd75e; }
.cz-fav-star--readonly { cursor: default; }

/* Wraps the star (toggle or read-only) with its favorite count — a plain flex
   sibling so the star's own fixed circle size/position above is untouched. */
.cz-fav-wrap { flex-shrink: 0; display: flex; align-items: center; gap: 3px; }
.cz-fav-count { flex-shrink: 0; font-size: 0.78rem; font-weight: 600; color: #ffd75e; line-height: 1; min-width: 1ch; text-align: left; }
.cz-fav-star:disabled { opacity: 0.6; cursor: default; }

/* ── cZone search (bottombar trigger + modal) ── */
.cz-search-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 100%;
  padding: 0 8px;
  border: none;
  background: none;
  color: rgba(255,255,255,0.75);
  font-size: 0.62rem;
  font-style: italic;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s;
  margin-right: auto;
}
.cz-search-btn:hover { color: #fff; }
.cz-search-btn-icon { font-size: 0.85rem; font-style: normal; }

.cz-search-modal .cz-modal-body { display: flex; flex-direction: column; gap: 10px; }
.cz-search-input {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid #ccc;
  border-radius: 5px;
  font-size: 0.85rem;
  box-sizing: border-box;
}
.cz-search-results { display: flex; flex-direction: column; gap: 4px; max-height: 45vh; overflow-y: auto; }
.cz-search-result {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid transparent;
  border-radius: 5px;
  padding: 5px 6px;
  background: none;
  cursor: pointer;
  text-align: left;
}
.cz-search-result:hover,
.cz-search-result.highlighted { background: #f0f4fa; border-color: #dde; }
.cz-search-booster-tag {
  margin-left: auto;
  font-size: 0.6rem;
  font-weight: bold;
  color: #7c3aed;
  background: #ede9fe;
  padding: 1px 6px;
  border-radius: 10px;
  flex-shrink: 0;
}

@media (max-width: 480px) {
  .cz-search-btn-label { display: none; }
}

/* ── Wishlist trade buttons ── */
.cz-wl-trade-btn {
  margin-top: 6px;
  width: 100%;
  padding: 4px 6px;
  border-radius: 4px;
  border: none;
  cursor: pointer;
  font-size: 0.7rem;
  font-weight: bold;
  color: #fff;
  background: #f47b00;
  border: 2px solid #c05a00;
  transition: background 0.15s, border-color 0.15s;
}
.cz-wl-trade-btn:hover:not(:disabled):not(.cz-wl-trade-btn--confirm) {
  filter: brightness(1.1);
}
.cz-wl-trade-btn--confirm {
  background: #16a34a;
  border-color: #15803d;
  animation: cz-confirm-pulse 0.9s ease-in-out infinite;
}
.cz-wl-trade-btn--confirm:hover { filter: brightness(1.1); }
.cz-wl-trade-btn:disabled {
  background: #9ca3af;
  border-color: #6b7280;
  cursor: not-allowed;
  opacity: 0.7;
}
@keyframes cz-confirm-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(22,163,74,0.5); }
  50%       { box-shadow: 0 0 0 5px rgba(22,163,74,0); }
}
</style>

<style>
/* Ghost must be global (not scoped) to work with Teleport */
.cz-ghost-global {
  position: fixed;
  pointer-events: none;
  width: 80px;
  height: 80px;
  object-fit: contain;
  opacity: 0.75;
  transform: translate(-50%, -50%);
  z-index: 9999;
  image-rendering: pixelated;
}

/* ── cZone Search ── */
.czone-search-ctoon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
}
.czone-search-ctoon::before {
  content: '';
  position: absolute;
  inset: -14px;
  background: radial-gradient(circle, rgba(255, 215, 0, 0.75) 0%, rgba(255, 215, 0, 0.15) 55%, rgba(255, 215, 0, 0) 70%);
  border-radius: 50%;
  filter: blur(2px);
  animation: czone-search-pulse 2.6s ease-in-out infinite;
  z-index: 0;
}
.czone-search-image {
  position: relative;
  z-index: 1;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  filter: drop-shadow(0 0 8px rgba(255, 215, 0, 0.6));
}
@keyframes czone-search-pulse {
  0%   { transform: scale(0.9); opacity: 0.65; }
  50%  { transform: scale(1.06); opacity: 1; }
  100% { transform: scale(0.9); opacity: 0.65; }
}

/* ── cZone Search: toast ── */
.cz-search-toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  padding: 10px 20px;
  border-radius: 8px;
  font-size: 0.9rem;
  font-weight: 500;
  color: #fff;
  pointer-events: none;
  white-space: nowrap;
}
.cz-search-toast.success { background: #16a34a; }
.cz-search-toast.error   { background: #dc2626; }

/* ── cZone Search: capture modal fade ── */
.cz-fade-enter-active,
.cz-fade-leave-active { transition: opacity 0.2s; }
.cz-fade-enter-from,
.cz-fade-leave-to    { opacity: 0; }

/* ─────────────────────────────────────────────────────────────
   Glitch / Matrix Effect
───────────────────────────────────────────────────────────── */

/* Phase 1: TV horizontal jitter applied to the root element */
html.czone-tv-glitch {
  animation: czone-tv-jitter 0.12s steps(1) infinite;
  overflow-x: hidden;
}
@keyframes czone-tv-jitter {
  0%   { transform: translateX(0px)   skewX(0deg);   }
  8%   { transform: translateX(-9px)  skewX(-0.4deg); }
  16%  { transform: translateX(6px)   skewX(0.3deg);  }
  24%  { transform: translateX(-4px)  skewX(0.2deg);  }
  32%  { transform: translateX(11px)  skewX(-0.5deg); }
  40%  { transform: translateX(-7px)  skewX(0.4deg);  }
  48%  { transform: translateX(3px)   skewX(-0.2deg); }
  56%  { transform: translateX(-12px) skewX(0.6deg);  }
  64%  { transform: translateX(8px)   skewX(-0.3deg); }
  72%  { transform: translateX(-5px)  skewX(0.2deg);  }
  80%  { transform: translateX(10px)  skewX(-0.4deg); }
  88%  { transform: translateX(-3px)  skewX(0.1deg);  }
  96%  { transform: translateX(6px)   skewX(-0.3deg); }
  100% { transform: translateX(0px)   skewX(0deg);   }
}

/* Full-screen overlay container */
.czone-glitch-overlay {
  position: fixed;
  inset: 0;
  z-index: 9990;
  pointer-events: none;
  overflow: hidden;
}

/* Phase 1 overlay: faint scan-lines on top of the jittering page */
.czone-glitch-scanlines {
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    0deg,
    transparent,
    transparent 3px,
    rgba(0, 0, 0, 0.18) 3px,
    rgba(0, 0, 0, 0.18) 4px
  );
  mix-blend-mode: multiply;
  pointer-events: none;
  animation: czone-scanline-flicker 0.08s steps(1) infinite;
}
@keyframes czone-scanline-flicker {
  0%   { opacity: 1;    }
  30%  { opacity: 0.7;  }
  60%  { opacity: 0.9;  }
  80%  { opacity: 0.5;  }
  100% { opacity: 1;    }
}

/* Phase 2 & 3: the canvas takes up the entire overlay */
.czone-matrix-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

/* Phase 3: make the overlay block interaction so only the cToon button is clickable */
.czone-glitch-phase-3 {
  pointer-events: auto;
}

/* cToon wrapper – centred in the overlay */
.czone-glitch-ctoon-wrapper {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
}

/* Clickable cToon button */
.czone-glitch-ctoon-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
  animation: czone-glitch-ctoon-appear 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
}
@keyframes czone-glitch-ctoon-appear {
  0%   { transform: scale(0.2) rotate(-8deg); opacity: 0; }
  50%  { transform: scale(1.08) rotate(2deg); opacity: 1; }
  75%  { transform: scale(0.96) rotate(-1deg); }
  100% { transform: scale(1) rotate(0deg);    opacity: 1; }
}

/* The cToon image itself – glow in matrix green */
.czone-glitch-ctoon-img {
  width: auto;
  height: auto;
  max-width: 240px;
  max-height: 240px;
  object-fit: contain;
  image-rendering: pixelated;
  filter:
    drop-shadow(0 0 18px #00ff41)
    drop-shadow(0 0 40px rgba(0, 255, 65, 0.6))
    drop-shadow(0 0 70px rgba(0, 255, 65, 0.3));
  animation: czone-glitch-ctoon-pulse 2s ease-in-out infinite;
}
@keyframes czone-glitch-ctoon-pulse {
  0%   { filter: drop-shadow(0 0 18px #00ff41) drop-shadow(0 0 40px rgba(0,255,65,0.6)); }
  50%  { filter: drop-shadow(0 0 28px #00ff41) drop-shadow(0 0 60px rgba(0,255,65,0.9)) drop-shadow(0 0 90px rgba(0,255,65,0.4)); }
  100% { filter: drop-shadow(0 0 18px #00ff41) drop-shadow(0 0 40px rgba(0,255,65,0.6)); }
}

/* Name label beneath the cToon */
.czone-glitch-ctoon-label {
  color: #00ff41;
  font-family: "Courier New", monospace;
  font-size: 1.1rem;
  font-weight: bold;
  letter-spacing: 0.12em;
  text-shadow: 0 0 8px #00ff41, 0 0 20px rgba(0,255,65,0.5);
  animation: czone-glitch-label-blink 1.4s ease-in-out infinite;
}
@keyframes czone-glitch-label-blink {
  0%, 100% { opacity: 1; }
  45%       { opacity: 0.6; }
  50%       { opacity: 1; }
  55%       { opacity: 0.4; }
  60%       { opacity: 1; }
}
</style>
