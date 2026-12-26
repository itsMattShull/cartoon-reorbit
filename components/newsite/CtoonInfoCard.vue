<template>
  <Teleport to="body">
  <div class="ctic-overlay" @click.self="close">
    <div class="ctic-panel" :class="{ 'ctic-panel--cmoon': showCMoonTheme }" :style="cMoonStyle">
      <!-- Status banner image -->
      <img
        v-if="activeTab === 'info' && statusImage"
        :src="statusImage"
        :alt="statusImageAlt"
        class="ctic-status-img"
      />

      <!-- Header -->
      <div class="ctic-head">
        <div class="ctic-thumb-wrap">
          <CtoonImage
            v-if="ctoon.assetPath"
            :ctoon="ctoon"
            :alt="ctoon.name || 'cToon'"
            class="ctic-thumb" />
          <SecondEditionOverlay :ctoon="ctoon" />
        </div>
        <div class="ctic-head-info">
          <h3 class="ctic-name">
            <span v-if="userCtoon?.isLocked" class="ctic-name-lock" title="You have locked this copy"><LockIcon locked filled /></span>{{ ctoon.name || 'cToon' }}
          </h3>
          <span v-if="ctoon.isSecondEdition" class="ctic-2nd-badge">2nd Edition</span>
          <p class="ctic-subtitle">cToon details</p>
          <button
            v-if="ctoon.isSecondEdition && ctoon.relatedFirstEdition"
            type="button"
            class="ctic-edition-link"
            @click="openRelatedEdition(ctoon.relatedFirstEdition.id)"
          >
            View 1st Edition: {{ ctoon.relatedFirstEdition.name }}
          </button>
          <button
            v-else-if="!ctoon.isSecondEdition && ctoon.relatedSecondEdition"
            type="button"
            class="ctic-edition-link"
            @click="openRelatedEdition(ctoon.relatedSecondEdition.id)"
          >
            View 2nd Edition: {{ ctoon.relatedSecondEdition.name }}
          </button>
          <button
            v-if="ctoon.soundPath"
            type="button"
            class="ctic-sound-btn"
            :aria-label="'Replay ' + (ctoon.name || 'cToon') + ' sound'"
            @click="replaySound"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="ctic-sound-icon" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clip-rule="evenodd" />
            </svg>
            Play sound
          </button>
        </div>
        <button class="ctic-close-x" aria-label="Close" @click="close">✕</button>
        <audio ref="audioEl" :src="ctoon.soundPath || ''" preload="auto" style="display:none" />
      </div>

      <!-- Tabs -->
      <div class="ctic-tabs">
        <button
          class="ctic-tab"
          :class="{ 'ctic-tab--active': activeTab === 'info' }"
          @click="activeTab = 'info'"
        >Info</button>
        <button
          v-if="hasGtoon"
          class="ctic-tab"
          :class="{ 'ctic-tab--active': activeTab === 'gtoon' }"
          @click="activeTab = 'gtoon'"
        >gToon</button>
        <button
          v-if="hasOgGtoon"
          class="ctic-tab"
          :class="{ 'ctic-tab--active': activeTab === 'oggtoon' }"
          @click="activeTab = 'oggtoon'"
        >OG gToon</button>
        <button
          v-if="ctoon.id"
          class="ctic-tab"
          :class="{ 'ctic-tab--active': activeTab === 'owners' }"
          @click="activeTab = 'owners'"
        >Owners</button>
        <button
          class="ctic-tab"
          :class="{ 'ctic-tab--active': activeTab === 'suggest' }"
          @click="activeTab = 'suggest'"
        >Suggest Updates</button>
      </div>

      <!-- Body -->
      <div class="ctic-body">

        <!-- ── Info tab ── -->
        <template v-if="activeTab === 'info'">
          <div v-if="loading" class="ctic-skel-wrap">
            <div class="ctic-grid">
              <div v-for="i in 6" :key="`info-skel-${i}`" class="ctic-skel-tile">
                <div class="ctic-skel-line ctic-skel-lbl"></div>
                <div class="ctic-skel-line ctic-skel-val"></div>
                <div class="ctic-skel-line ctic-skel-sub"></div>
              </div>
            </div>
          </div>
          <div v-else-if="error" class="ctic-error">Failed to load cToon details.</div>
          <div v-else>
            <div v-if="ctoonDescription" class="ctic-tile ctic-tile-wide ctic-desc">
              <p>{{ ctoonDescription }}</p>
            </div>
            <div class="ctic-grid">
              <div v-if="showCMoonTheme" class="ctic-tile ctic-tile-wide">
                <div class="ctic-label">cMoon</div>
                <NuxtLink
                  :to="`/cmoon/${ctoon.cMoon.id}`"
                  class="ctic-value ctic-value--link ctic-value--wrap"
                  :aria-label="`View the ${ctoon.cMoon.name} cMoon page`"
                  @click="close"
                >{{ ctoon.cMoon.name }} <span aria-hidden="true">&rsaquo;</span></NuxtLink>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Highest Mint</div>
                <div class="ctic-value">{{ formatValue(ctoon.highestMint) }}</div>
                <div class="ctic-sub">Total: {{ totalQuantityLabel }}</div>
              </div>
              <div v-if="ctoon.recyclonRecycledCount" class="ctic-tile">
                <div class="ctic-label">In Circulation</div>
                <div class="ctic-value">{{ formatValue(ctoon.circulatingCount) }}</div>
                <div class="ctic-sub">{{ formatValue(ctoon.recyclonRecycledCount) }} recycled to Henry Orbit's Recyclon</div>
              </div>
              <div v-if="ctoon.isHolidayItem" class="ctic-tile">
                <div class="ctic-label">Opened</div>
                <div class="ctic-value">{{ formatValue(ctoon.openedCount) }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">You Own</div>
                <div class="ctic-value">{{ formatValue(ownedCount) }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Rarity</div>
                <div class="ctic-value">{{ formatValue(ctoon.rarity) }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Displayed in cZones</div>
                <button
                  type="button"
                  class="ctic-value ctic-value--link ctic-value--btn"
                  :aria-label="`See who's displaying ${ctoon.name || 'this cToon'} in their cZone`"
                  @click="openDisplayedIn"
                >{{ formatValue(ctoon.czoneDisplayCount) }}</button>
                <div class="ctic-sub">out of {{ formatValue(totalCzoneCount) }} total cZones</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Wishlist</div>
                <button
                  type="button"
                  class="ctic-value ctic-value--link ctic-value--btn"
                  :aria-label="`See who has ${ctoon.name || 'this cToon'} on their wishlist`"
                  @click="openWishlistedBy"
                >On {{ formatValue(ctoon.wishlistCount) }} wishlists</button>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Set</div>
                <NuxtLink
                  v-if="ctoon.set"
                  :to="{ path: '/allCtoons', query: setLinkQuery }"
                  class="ctic-value ctic-value--link"
                  :aria-label="`View all cToons in the ${ctoon.set} set`"
                  @click="goToFiltered('set', ctoon.set, $event)"
                >{{ ctoon.set }}</NuxtLink>
                <div v-else class="ctic-value">N/A</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Series</div>
                <NuxtLink
                  v-if="ctoon.series"
                  :to="{ path: '/allCtoons', query: seriesLinkQuery }"
                  class="ctic-value ctic-value--link"
                  :aria-label="`View all cToons in the ${ctoon.series} series`"
                  @click="goToFiltered('series', ctoon.series, $event)"
                >{{ ctoon.series }}</NuxtLink>
                <div v-else class="ctic-value">N/A</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Release Date</div>
                <div class="ctic-value">{{ formatDate(ctoon.releaseDate) }}</div>
              </div>
              <div
                v-if="ctoon.rarity !== 'Auction Only' && ctoon.rarity !== 'Code Only' && ctoon.rarity !== 'Prize Only'"
                class="ctic-tile"
              >
                <div class="ctic-label">cMart Value</div>
                <div class="ctic-value">{{ formatValue(ctoon.price, ' pts') }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Highest Value</div>
                <div class="ctic-value">{{ formatValue(ctoon.highestSale, ' pts') }}</div>
                <div v-if="ctoon.highestSaleMint != null || ctoon.highestSaleEndedAt" class="ctic-sub">
                  <span v-if="ctoon.highestSaleMint != null">Mint #{{ formatValue(ctoon.highestSaleMint) }}</span>
                  <span v-if="ctoon.highestSaleEndedAt"> · {{ formatDate(ctoon.highestSaleEndedAt) }}</span>
                </div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Lowest Value</div>
                <div class="ctic-value">{{ formatValue(ctoon.lowestSale, ' pts') }}</div>
                <div v-if="ctoon.lowestSaleMint != null || ctoon.lowestSaleEndedAt" class="ctic-sub">
                  <span v-if="ctoon.lowestSaleMint != null">Mint #{{ formatValue(ctoon.lowestSaleMint) }}</span>
                  <span v-if="ctoon.lowestSaleEndedAt"> · {{ formatDate(ctoon.lowestSaleEndedAt) }}</span>
                </div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Times Traded</div>
                <div class="ctic-value">{{ formatValue(ctoon.tradedCount) }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Successful Auctions</div>
                <div class="ctic-value">{{ formatValue(ctoon.successfulAuctions) }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Avg Sale</div>
                <div class="ctic-value">{{ formatValue(ctoon.avgSale, ' pts') }}</div>
              </div>
              <div class="ctic-tile">
                <div class="ctic-label">Median Sale</div>
                <div class="ctic-value">{{ formatValue(ctoon.medianSale, ' pts') }}</div>
              </div>
            </div>

            <!-- Mint-specific section -->
            <div v-if="userCtoon" class="ctic-mint-section">
              <h4 class="ctic-mint-title">Mint #{{ formatValue(userCtoon.mintNumber) }}</h4>

              <!-- Only rendered for a REAL resolved copy (never userCtoon.mintOnly — see
                   useCtoonModal's own comment): these stats come from an actual per-copy DB
                   lookup, which never happens for a non-owner's cZone placement (synthetic
                   `cz:` id, by design — see [username].get.js). Showing zeroed-out stats for
                   data we never fetched would be actively misleading, so this block is skipped
                   and only the "Mint #X" heading above (which IS public, placement-carried
                   data) renders. Lock/Recycle controls for this copy live in the modal's
                   footer (.ctic-foot) instead of here, alongside Close/Edit/Wishlist. -->
              <template v-if="!userCtoon.mintOnly">
                <div class="ctic-grid">
                  <div class="ctic-tile">
                    <div class="ctic-label">Times Traded</div>
                    <div class="ctic-value">{{ formatValue(userCtoon.tradedCount) }}</div>
                  </div>
                  <div class="ctic-tile">
                    <div class="ctic-label">Successful Auctions</div>
                    <div class="ctic-value">{{ formatValue(userCtoon.successfulAuctions) }}</div>
                  </div>
                  <div class="ctic-tile">
                    <div class="ctic-label">Avg Sale</div>
                    <div class="ctic-value">{{ formatValue(userCtoon.avgSale, ' pts') }}</div>
                  </div>
                  <div class="ctic-tile">
                    <div class="ctic-label">Median Sale</div>
                    <div class="ctic-value">{{ formatValue(userCtoon.medianSale, ' pts') }}</div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </template>

        <!-- ── gToon tab ── -->
        <template v-else-if="activeTab === 'gtoon' && hasGtoon">
          <div v-if="loading" class="ctic-grid ctic-skel-wrap">
            <div v-for="i in 4" :key="`gtoon-skel-${i}`" class="ctic-skel-tile">
              <div class="ctic-skel-line ctic-skel-lbl"></div>
              <div class="ctic-skel-line ctic-skel-val"></div>
            </div>
          </div>
          <div v-else-if="error" class="ctic-error">Failed to load cToon details.</div>
          <div v-else class="ctic-grid">
            <div class="ctic-tile">
              <div class="ctic-label">Cost</div>
              <div class="ctic-value">{{ formatValue(ctoon.cost) }}</div>
            </div>
            <div class="ctic-tile">
              <div class="ctic-label">Power</div>
              <div class="ctic-value">{{ formatValue(ctoon.power) }}</div>
            </div>
            <div class="ctic-tile ctic-tile-wide">
              <div class="ctic-label">Type</div>
              <div class="ctic-value">{{ formatValue(ctoon.gtoonType) }}</div>
            </div>
            <div class="ctic-tile ctic-tile-wide">
              <div class="ctic-label">Ability</div>
              <div class="ctic-value">{{ abilityLabel(ctoon.abilityKey) }}</div>
            </div>
          </div>
        </template>

        <!-- ── OG gToon tab (power/effect) ── -->
        <template v-else-if="activeTab === 'oggtoon' && hasOgGtoon">
          <div v-if="ogGtoonLoading" class="ctic-grid ctic-skel-wrap">
            <div v-for="i in 3" :key="`oggtoon-skel-${i}`" class="ctic-skel-tile">
              <div class="ctic-skel-line ctic-skel-lbl"></div>
              <div class="ctic-skel-line ctic-skel-val"></div>
            </div>
          </div>
          <div v-else-if="ogGtoonError" class="ctic-error">{{ ogGtoonError }}</div>
          <div v-else class="ctic-grid">
            <div class="ctic-tile">
              <div class="ctic-label">Power</div>
              <div class="ctic-value">{{ formatValue(ctoon.gtoonValue) }}</div>
            </div>
            <div class="ctic-tile">
              <div class="ctic-label">Types</div>
              <div class="ctic-value">{{ ogGtoonData?.types?.length ? ogGtoonData.types.join(', ') : '—' }}</div>
            </div>
            <div v-if="ogGtoonData?.group" class="ctic-tile ctic-tile-wide">
              <div class="ctic-label">Group</div>
              <div class="ctic-value">{{ ogGtoonData.group }}</div>
            </div>
            <div class="ctic-tile ctic-tile-wide">
              <div class="ctic-label">Effect{{ ogGtoonData?.power?.isSlam ? ' (Slam)' : '' }}</div>
              <div class="ctic-value">{{ ogGtoonData?.power?.description || 'No effect' }}</div>
            </div>
          </div>
        </template>

        <!-- ── Owners tab ── -->
        <template v-else-if="activeTab === 'owners'">
          <div v-if="ownersLoading" class="ctic-owners-list">
            <div v-for="i in 6" :key="`owners-skel-${i}`" class="ctic-owner-row ctic-skel-tile">
              <div class="ctic-skel-line" style="width:56px;height:11px"></div>
              <div class="ctic-skel-line" style="width:80px;height:11px"></div>
              <div class="ctic-skel-line" style="width:48px;height:14px;border-radius:4px"></div>
            </div>
          </div>
          <div v-else-if="ownersError" class="ctic-error">{{ ownersError }}</div>
          <div v-else-if="!sortedOwners.length" class="ctic-empty">No owners found.</div>
          <ul v-else class="ctic-owners-list">
            <li
              v-for="owner in sortedOwners"
              :key="owner.userId + '-' + owner.mintNumber"
              class="ctic-owner-row"
            >
              <span class="ctic-owner-mint">
                <span v-if="!owner.isHolidayItem">Mint #{{ owner.mintNumber ?? 'N/A' }}</span>
                <span v-else>&nbsp;</span>
              </span>
              <NuxtLink :to="`/czone/${owner.username}`" class="ctic-owner-link">
                {{ owner.username }}
              </NuxtLink>
              <NuxtLink
                v-if="owner.isTradeListItem"
                :to="{ path: '/trade', query: { username: owner.username, userCtoonId: owner.userCtoonId } }"
                class="ctic-tradeable-badge"
              >
                Tradeable
              </NuxtLink>
              <span v-else class="ctic-owner-spacer">&nbsp;</span>
              <span class="ctic-owner-value">{{ ownerValuation(owner.userCtoonId) }}</span>
            </li>
          </ul>
        </template>

        <!-- ── Suggest Updates tab ── -->
        <template v-else>
          <p class="ctic-suggest-intro">
            Suggest updates to this cToon. Your submission will be reviewed by the admin team.
          </p>
          <div v-if="loading" class="ctic-skel-wrap">
            <div v-for="i in 4" :key="`sug-skel-${i}`" class="ctic-skel-field">
              <div class="ctic-skel-line ctic-skel-lbl"></div>
              <div class="ctic-skel-line ctic-skel-inp"></div>
            </div>
          </div>
          <div v-else-if="error" class="ctic-error">Failed to load cToon details.</div>
          <form v-else id="ctic-suggestion-form" class="ctic-form" @submit.prevent="submitSuggestion">
            <div class="ctic-field">
              <label class="ctic-label">cToon Name</label>
              <input v-model="suggestName" type="text" class="ctic-input" required />
            </div>
            <div class="ctic-field">
              <label class="ctic-label">Series</label>
              <input
                v-model="suggestSeries"
                type="text"
                list="ctic-series-list"
                class="ctic-input"
                required
              />
              <datalist v-if="suggestSeries.length >= 3" id="ctic-series-list">
                <option v-for="opt in seriesSuggestions" :key="opt" :value="opt" />
              </datalist>
            </div>
            <div class="ctic-field">
              <label class="ctic-label">Set</label>
              <input
                v-model="suggestSet"
                type="text"
                list="ctic-set-list"
                class="ctic-input"
                required
              />
              <datalist v-if="suggestSet.length >= 3" id="ctic-set-list">
                <option v-for="opt in setSuggestions" :key="opt" :value="opt" />
              </datalist>
            </div>
            <div class="ctic-field">
              <label class="ctic-label">Characters (comma-separated)</label>
              <textarea v-model="suggestCharacters" rows="2" class="ctic-input" required></textarea>
            </div>
            <div class="ctic-field">
              <label class="ctic-label">Description</label>
              <textarea v-model="suggestDescription" rows="3" class="ctic-input"></textarea>
            </div>
            <div v-if="showCMoonField" class="ctic-field">
              <label class="ctic-label" for="ctic-suggest-cmoon">cMoon</label>
              <select id="ctic-suggest-cmoon" v-model="suggestCMoonId" class="ctic-input ctic-select">
                <option v-if="!suggestCMoonId" value="" disabled>— Select a cMoon —</option>
                <option v-for="opt in cMoonOptionsForSelect" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
              </select>
              <p class="ctic-field-hint">Tags this cToon as belonging to a cMoon on its info page — this doesn't change your own cMoon team.</p>
            </div>
            <div v-if="submitError" ref="suggestFeedbackEl" class="ctic-error">{{ submitError }}</div>
            <div v-else-if="submitSuccess" ref="suggestFeedbackEl" class="ctic-success">
              Suggestion submitted. Thanks for helping improve the collection!
            </div>
            <p v-if="!hasSuggestionChanges" class="ctic-no-change">
              Make a change to submit a suggestion.
            </p>
          </form>
        </template>

      </div>

      <!-- Footer -->
      <div class="ctic-foot">
        <template v-if="activeTab === 'suggest'">
          <button
            type="submit"
            form="ctic-suggestion-form"
            class="ctic-submit-btn"
            :disabled="suggestionDisabled"
          >
            {{ submittingSuggestion ? 'Submitting...' : 'Submit Suggestion' }}
          </button>
        </template>
        <template v-else>
          <button class="ctic-close-action" @click="close">Close</button>
          <div class="ctic-foot-right">
            <template v-if="activeTab === 'info' && userCtoon && !userCtoon.mintOnly && userCtoon.isOwner && userCtoon.userCtoonId">
              <button
                class="ctic-lock-row"
                :class="{ 'ctic-lock-row--on': userCtoon.isLocked }"
                :aria-pressed="userCtoon.isLocked ? 'true' : 'false'"
                :title="userCtoon.isLocked ? 'Other players can’t request this cToon in a trade' : 'Prevent other players from requesting this cToon in a trade'"
                :disabled="lockPending"
                @click="toggleLock"
              >
                <span class="ctic-lock-glyph"><LockIcon :locked="userCtoon.isLocked" :filled="userCtoon.isLocked" /></span>
                <span class="ctic-lock-text">{{ lockPending ? 'Saving…' : userCtoon.isLocked ? 'Unlock Copy' : 'Lock Copy' }}</span>
              </button>

              <div v-if="userCtoon.canRecycle" class="ctic-recycle-row" :class="{ 'ctic-recycle-row--confirming': recycleConfirming }">
                <button
                  v-if="!recycleConfirming"
                  type="button" class="ctic-lock-row" :disabled="recyclePending"
                  @click="recycleConfirming = true"
                >
                  <span class="ctic-lock-text">Recycle</span>
                </button>
                <template v-else>
                  <p class="ctic-recycle-confirm-text">
                    Recycle this copy? It leaves your collection permanently and goes to
                    Henry Orbit's Recyclon.
                  </p>
                  <div class="ctic-recycle-confirm-actions">
                    <button type="button" class="ctic-recycle-confirm-btn" :disabled="recyclePending" @click="recycleCopy">
                      {{ recyclePending ? 'Recycling…' : 'Yes, recycle it' }}
                    </button>
                    <button type="button" class="ctic-recycle-cancel-btn" :disabled="recyclePending" @click="recycleConfirming = false">Cancel</button>
                  </div>
                </template>
              </div>
            </template>

            <NuxtLink
              v-if="isAdmin && ctoon.id"
              :to="`/admin/ctoons/edit/${ctoon.id}`"
              class="ctic-edit-btn"
            >
              Edit cToon
            </NuxtLink>
            <div v-if="canSeeHolidayReveal" class="ctic-open-wrap">
              <button
                v-if="canOpenNow"
                class="ctic-open-btn"
                :disabled="openingHoliday"
                @click="openHolidayCtoon"
              >
                {{ openingHoliday ? 'Opening...' : 'Open cToon' }}
              </button>
              <div v-else class="ctic-countdown">
                Reveal in: <span class="ctic-countdown-time">{{ revealCountdown }}</span>
              </div>
            </div>
            <AddToWishlist v-if="ctoon.id" :ctoon-id="ctoon.id" />
          </div>
          <div v-if="lockError || recycleError || recycleSuccess || openHolidayError" class="ctic-foot-messages">
            <p v-if="openHolidayError" class="ctic-lock-error" role="alert">{{ openHolidayError }}</p>
            <p v-if="lockError" class="ctic-lock-error" role="alert">{{ lockError }}</p>
            <p v-if="recycleError" class="ctic-lock-error" role="alert">{{ recycleError }}</p>
            <p v-if="recycleSuccess" class="ctic-recycle-success-text" role="status">Recycled! ♻️</p>
          </div>
        </template>
      </div>

      <!-- ── "Displayed in cZones" overlay ──────────────────────────────────
           Layered on top of the already-open card rather than a separate tab: the ask was
           specifically "click the number, a list/modal pops up". Only usernames + zone/item
           indices ever reach the client (server/api/ctoon/[id]/displayed-in.get.js) — never a
           UserCtoonId, same boundary [username].get.js already draws for non-owner viewers. -->
      <div v-if="showDisplayedIn" class="ctic-displayed-in-overlay" @click.self="closeDisplayedIn">
        <div class="ctic-displayed-in-panel">
          <div class="ctic-displayed-in-head">
            <span>Displayed in cZones</span>
            <button class="ctic-close-x" aria-label="Close" @click="closeDisplayedIn">✕</button>
          </div>
          <div class="ctic-displayed-in-body">
            <div v-if="displayedInLoading" class="ctic-owners-list">
              <div v-for="i in 5" :key="`di-skel-${i}`" class="ctic-owner-row ctic-skel-tile">
                <div class="ctic-skel-line" style="width:120px;height:11px"></div>
              </div>
            </div>
            <div v-else-if="displayedInError" class="ctic-error">{{ displayedInError }}</div>
            <div v-else-if="!displayedInItems.length" class="ctic-empty">Not displayed in any cZone yet.</div>
            <template v-else>
              <ul class="ctic-owners-list">
                <li
                  v-for="(item, i) in displayedInItems"
                  :key="`${item.username}-${item.zoneIdx}-${item.itemIdx}-${i}`"
                  class="ctic-displayed-in-row"
                >
                  <NuxtLink
                    :to="{ path: `/czone/${item.username}`, query: { highlightZone: item.zoneIdx, highlightItem: item.itemIdx } }"
                    class="ctic-owner-link"
                    @click="close"
                  >
                    {{ item.username }}
                  </NuxtLink>
                </li>
              </ul>
              <p v-if="displayedInHasMore" class="ctic-sub">Showing the first {{ displayedInItems.length }} — there are more.</p>
            </template>
          </div>
        </div>
      </div>

      <!-- ── "Wishlisted by" overlay — same shape as "Displayed in cZones" above (layered on
           top rather than a separate tab, same click-the-number-to-pop-a-list ask). Clicking a
           username here closes the infocard and opens a new trade with that player pre-selected,
           same /trade?username= deep link the Owners tab already uses elsewhere in this
           file. Usernames and point offers reach the client
           (server/api/ctoon/[id]/wishlisted-by.get.js) — never a WishlistItem id. -->
      <div v-if="showWishlistedBy" class="ctic-displayed-in-overlay ctic-wl-overlay" @click.self="closeWishlistedBy">
        <div class="ctic-displayed-in-panel">
          <div class="ctic-displayed-in-head ctic-wl-head">
            <div class="ctic-wl-heading">
              <span class="ctic-wl-title">Wishlisted by</span>
              <span v-if="!wishlistedByLoading && wishlistedByItems.length" class="ctic-wl-hint">Select a player to start a trade</span>
            </div>
            <button class="ctic-close-x" aria-label="Close" @click="closeWishlistedBy">✕</button>
          </div>
          <div v-if="!wishlistedByLoading && wishlistedByItems.length" class="ctic-wl-cols" aria-hidden="true">
            <span>Player</span>
            <span>Points offered</span>
          </div>
          <div class="ctic-displayed-in-body ctic-wl-body">
            <div v-if="wishlistedByLoading" class="ctic-owners-list">
              <div v-for="i in 5" :key="`wb-skel-${i}`" class="ctic-wl-row ctic-skel-tile">
                <div class="ctic-skel-line" style="width:120px;height:13px"></div>
                <div class="ctic-skel-line" style="width:64px;height:13px"></div>
              </div>
            </div>
            <div v-else-if="wishlistedByError" class="ctic-error">{{ wishlistedByError }}</div>
            <div v-else-if="!wishlistedByItems.length" class="ctic-empty">Not on anyone's wishlist yet.</div>
            <template v-else>
              <ul class="ctic-owners-list">
                <li v-for="(item, i) in wishlistedByItems" :key="`${item.username}-${i}`">
                  <!-- The whole row is the link, so it is an easy tap target on a phone. -->
                  <NuxtLink
                    :to="{ path: '/trade', query: { username: item.username } }"
                    class="ctic-wl-row ctic-wl-row--link"
                    :aria-label="`Start a trade with ${item.username}, ${item.offeredPoints > 0 ? `offering ${item.offeredPoints.toLocaleString()} points` : 'no offer set'}`"
                    @click="close"
                  >
                    <span class="ctic-wl-name">{{ item.username }}</span>
                    <span v-if="item.offeredPoints > 0" class="ctic-wl-offer">{{ item.offeredPoints.toLocaleString() }} <span class="ctic-wl-unit">pts</span></span>
                    <span v-else class="ctic-wl-offer ctic-wl-offer--none">No offer set</span>
                  </NuxtLink>
                </li>
              </ul>
              <p v-if="wishlistedByHasMore" class="ctic-sub ctic-wl-more">Showing the first {{ wishlistedByItems.length }} — there are more.</p>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<script setup>
import CtoonImage from '@/components/CtoonImage.vue'
import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import AddToWishlist from '@/components/AddToWishlist.vue'
import SecondEditionOverlay from '@/components/newsite/SecondEditionOverlay.vue'
import abilities from '@/data/abilities.json'
import { useCtoonModal } from '@/composables/useCtoonModal'
import { useAuth } from '@/composables/useAuth'
import { useSuggestibleCMoons } from '@/composables/useSuggestibleCMoons'
import { formatQuantity, TIME_BASED_CAP } from '@/utils/formatQuantity'
import { cMoonPaletteStyle } from '@/utils/cmoonPalette'

const { isAdmin } = useAuth()
const { isOpen, loading, error, data, context, close, open, notifyHolidayRedeem, notifyRecycle } = useCtoonModal()

// cMart and Auction House/Details modals must stay pixel-identical to today —
// this is the one flag that suppresses the cMoon-themed variant everywhere else
// (My Collection, AllCtoons, Trade, Wishlist, cZone all get it by default).
const isMarketContext = computed(() => ['market', 'auction'].includes(context.value?.source))
// Wait for `loading` to clear before ever applying the theme: the skeleton
// always renders in the standard (untheme) look, so there is exactly one
// clean transition into the cMoon palette once real data lands, never a
// flash of the wrong color while loading.
const showCMoonTheme = computed(() => !isMarketContext.value && !loading.value && !!ctoon.value?.cMoon)
const cMoonStyle = computed(() => showCMoonTheme.value ? cMoonPaletteStyle({
  color: ctoon.value.cMoon.color,
  pageBgColor: ctoon.value.cMoon.pageBgColor,
  accentColor: ctoon.value.cMoon.accentColor,
  textColor: ctoon.value.cMoon.textColor,
  cardBgColor: ctoon.value.cMoon.cardBgColor,
}) : {})

function openRelatedEdition(ctoonId) {
  if (!ctoonId) return
  open({ ctoonId })
}

const ctoon = computed(() => data.value?.ctoon || {})
const ctoonDescription = computed(() => String(ctoon.value?.description || '').trim())
const userCtoon = computed(() => data.value?.userCtoon || null)
const ownedCount = computed(() => data.value?.ownedCount ?? 0)
const totalCzoneCount = computed(() => data.value?.totalCzoneCount ?? 0)
const hasGtoon = computed(() => !!ctoon.value?.isGtoon)
const hasOgGtoon = computed(() => !!ctoon.value?.isOgGtoon)
const totalQuantityLabel = computed(() => formatQuantity(ctoon.value?.quantity))

const route = useRoute()

// Building the target Set/Series filter: keep Ownership/Wishlist/Sort as the
// user left them, but drop Name/Rarity since a stale text or rarity filter
// could hide items in the set/series the user just asked to browse.
function buildFilterLinkTarget(type, value) {
  const current = useAllCtoonsFilter().value
  return {
    name: '',
    rarities: [],
    owned: current.owned,
    wishlist: current.wishlist,
    sortField: current.sortField,
    sortAsc: current.sortAsc,
    set: type === 'set' ? value : '',
    series: type === 'series' ? value : '',
  }
}

const setLinkQuery = computed(() => (
  ctoon.value?.set
    ? filterToQuery(buildFilterLinkTarget('set', ctoon.value.set), 'AllSets')
    : {}
))
const seriesLinkQuery = computed(() => (
  ctoon.value?.series
    ? filterToQuery(buildFilterLinkTarget('series', ctoon.value.series), 'AllSeries')
    : {}
))

function goToFiltered(type, value, event) {
  if (!value) return
  // Let modifier/middle-clicks fall through to the browser's native
  // "open in new tab" behavior instead of hijacking them.
  if (event && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
    return
  }
  // Already on All cToons: mutate the shared filter state directly so the
  // grid updates immediately. Prevent NuxtLink's own navigation here so we
  // don't fire a second, redundant router call racing the page's own
  // filter -> URL watcher.
  if (route.path === '/allCtoons') {
    event?.preventDefault()
    Object.assign(useAllCtoonsFilter().value, buildFilterLinkTarget(type, value))
    useAllCtoonsTab().value = type === 'series' ? 'AllSeries' : 'AllSets'
  }
  // Otherwise let the NuxtLink's own navigation run normally; the
  // destination page reads set/series/tab straight from the URL query.
  close()
}

const statusImage = computed(() => {
  const totalQuantity = ctoon.value?.quantity
  const highestMint = ctoon.value?.highestMint
  const isSoldOut =
    typeof totalQuantity === 'number' &&
    typeof highestMint === 'number' &&
    totalQuantity === highestMint &&
    totalQuantity !== TIME_BASED_CAP

  if (isSoldOut) return '/images/soldout.png'

  if (ctoon.value?.saleImagePath) return ctoon.value.saleImagePath

  const releaseDate = ctoon.value?.releaseDate
  if (releaseDate) {
    const releaseTime = new Date(releaseDate).getTime()
    if (!Number.isNaN(releaseTime)) {
      const now = Date.now()
      const dayMs = 24 * 60 * 60 * 1000
      if (releaseTime > now) return '/images/upcomingrelease.png'
      if (now - releaseTime <= 7 * dayMs) return '/images/new.png'
    }
  }

  if (!ctoon.value?.inCmart) return null
  if (typeof totalQuantity === 'number' && typeof highestMint === 'number') {
    if (totalQuantity - highestMint <= 10) return '/images/goingfast.png'
  }
  return null
})

const statusImageAlt = computed(() => {
  switch (statusImage.value) {
    case '/images/upcomingrelease.png': return 'Upcoming release'
    case '/images/new.png': return 'New release'
    case '/images/goingfast.png': return 'Going fast'
    case '/images/soldout.png': return 'Sold out'
    default: return ctoon.value?.saleImagePath && statusImage.value === ctoon.value.saleImagePath
      ? 'On sale'
      : 'cToon status'
  }
})

// ── Lock toggle ───────────────────────────────────────────────
// isLocked and userCtoonId only reach the client when the viewer owns the
// copy — /api/ctoon/modal serves per-copy stats for ANY id, so the flag is
// gated there rather than here.
const lockPending = ref(false)
const lockError = ref('')

async function toggleLock() {
  const uc = userCtoon.value
  if (!uc?.userCtoonId || lockPending.value) return
  const was = !!uc.isLocked
  lockPending.value = true
  lockError.value = ''
  try {
    const res = await $fetch(`/api/locks/${encodeURIComponent(uc.userCtoonId)}`, {
      method: was ? 'DELETE' : 'POST'
    })
    // Written back onto the shared modal payload so the badge and the row agree
    // without a refetch.
    if (data.value?.userCtoon) data.value.userCtoon.isLocked = !!res?.isLocked
  } catch (err) {
    lockError.value = err?.data?.statusMessage || err?.statusMessage || 'Could not update this lock.'
  } finally {
    lockPending.value = false
  }
}

// ── Recycle to Henry Orbit's Recyclon ────────────────────────────
// userCtoon.canRecycle is a best-effort hint only — /api/czone/recyclon/recycle is the sole
// authority (see that endpoint's own comment on why: active auctions/pending trades/tournament
// freezes aren't re-queried for every card open).
const recycleConfirming = ref(false)
const recyclePending = ref(false)
const recycleError = ref('')
const recycleSuccess = ref(false)

async function recycleCopy() {
  const uc = userCtoon.value
  if (!uc?.userCtoonId || recyclePending.value) return
  recyclePending.value = true
  recycleError.value = ''
  try {
    const res = await $fetch('/api/czone/recyclon/recycle', {
      method: 'POST',
      body: { userCtoonId: uc.userCtoonId }
    })
    recycleConfirming.value = false
    recycleSuccess.value = true
    notifyRecycle(uc.userCtoonId)
    if (res?.soundPath) {
      try { new Audio(res.soundPath).play().catch(() => {}) } catch {}
    }
    setTimeout(() => { close() }, 1200)
  } catch (err) {
    recycleError.value = err?.data?.statusMessage || err?.statusMessage || 'Could not recycle this cToon.'
  } finally {
    recyclePending.value = false
  }
}

const holidayEvent = ref(null)
const openingHoliday = ref(false)
const openHolidayError = ref('')
const revealCountdown = ref('')
let revealTimer = null

const isCzoneContext = computed(() => context.value?.source === 'czone')
const canSeeHolidayReveal = computed(() => (
  isCzoneContext.value &&
  !!context.value?.isOwner &&
  !!holidayEvent.value &&
  !!userCtoon.value?.id
))
const eventMinRevealAt = computed(() => holidayEvent.value?.minRevealAt || null)
const canOpenNow = computed(() => {
  if (!canSeeHolidayReveal.value) return false
  const mra = eventMinRevealAt.value ? new Date(eventMinRevealAt.value).getTime() : null
  return mra === null || Date.now() >= mra
})

function stopRevealCountdown() {
  if (revealTimer) { clearInterval(revealTimer); revealTimer = null }
}

function startRevealCountdown() {
  stopRevealCountdown()
  if (!canSeeHolidayReveal.value) { revealCountdown.value = ''; return }
  const mraStr = eventMinRevealAt.value
  if (!mraStr) { revealCountdown.value = 'now'; return }
  const target = new Date(mraStr).getTime()
  const tick = () => {
    const diff = Math.max(0, target - Date.now())
    if (diff <= 0) { revealCountdown.value = 'now'; stopRevealCountdown(); return }
    const s = Math.floor(diff / 1000)
    const days = Math.floor(s / 86400)
    const hours = Math.floor((s % 86400) / 3600)
    const mins = Math.floor((s % 3600) / 60)
    revealCountdown.value = `${days}d ${hours}h ${mins}m`
  }
  tick()
  revealTimer = setInterval(tick, 60000)
}

async function openHolidayCtoon() {
  if (!canOpenNow.value || openingHoliday.value) return
  const userCtoonId = userCtoon.value?.id
  if (!userCtoonId) return
  openingHoliday.value = true
  openHolidayError.value = ''
  try {
    const res = await $fetch('/api/holiday/redeem', {
      method: 'POST',
      body: { userCtoonId }
    })
    notifyHolidayRedeem({ userCtoonId, reward: res?.reward || null })
    close()
  } catch (err) {
    console.error('Failed to open holiday cToon', err)
    openHolidayError.value = err?.data?.statusMessage || err?.statusMessage || 'Could not open this cToon.'
  } finally {
    openingHoliday.value = false
  }
}

const audioEl = ref(null)
const suggestFeedbackEl = ref(null)
const activeTab = ref('info')
const suggestName = ref('')
const suggestSeries = ref('')
const suggestSet = ref('')
const suggestCharacters = ref('')
const suggestDescription = ref('')
const suggestCMoonId = ref('')
const { cmoons: cMoonOptions, enabled: cMoonFeatureEnabled, ensureLoaded: ensureCMoonOptionsLoaded } = useSuggestibleCMoons()
const seriesSuggestions = ref([])
const setSuggestions = ref([])
const submittingSuggestion = ref(false)
const submitError = ref('')
const submitSuccess = ref(false)
const formTouched = ref(false)
let suppressTouch = false
let seriesSuggestTimer = null
let setSuggestTimer = null
const ownersLoading = ref(false)
const ownersError = ref('')
const ownersList = ref([])
const lastOwnersCtoonId = ref(null)
const ogGtoonLoading = ref(false)
const ogGtoonError = ref('')
const ogGtoonData = ref(null)
const lastOgGtoonCtoonId = ref(null)
const valuationsMap = ref({})

function replaySound() {
  if (!audioEl.value || !ctoon.value?.soundPath) return
  audioEl.value.currentTime = 0
  audioEl.value.play().catch(() => {})
}

function normalizeCharsList(list) {
  if (!Array.isArray(list)) return []
  return list.map(item => String(item || '').trim()).filter(Boolean)
}

function normalizeCharsText(value) {
  return String(value || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false
  return a.every((item, index) => item === b[index])
}

function abilityLabel(key) {
  if (!key) return 'None'
  const entry = abilities.find(a => a.key === key)
  return entry?.label ?? key
}

const suggestionCharacters = computed(() => normalizeCharsText(suggestCharacters.value))
// The dropdown never offers "no cMoon" once one is assigned, so this should already hold — guarded
// here too since it gates what actually gets submitted.
const suggestionValid = computed(() => (
  suggestName.value.trim().length > 0 &&
  suggestSeries.value.trim().length > 0 &&
  suggestSet.value.trim().length > 0 &&
  suggestionCharacters.value.length > 0 &&
  (!!suggestCMoonId.value || !ctoon.value?.cMoon?.id)
))
const hasSuggestionChanges = computed(() => {
  if (!ctoon.value?.id) return false
  const oldName = String(ctoon.value?.name || '').trim()
  const oldSeries = String(ctoon.value?.series || '').trim()
  const oldSet = String(ctoon.value?.set || '').trim()
  const oldChars = normalizeCharsList(ctoon.value?.characters || [])
  const oldDescription = String(ctoon.value?.description || '').trim()
  const oldCMoonId = ctoon.value?.cMoon?.id || ''
  const newName = suggestName.value.trim()
  const newSeries = suggestSeries.value.trim()
  const newSet = suggestSet.value.trim()
  const newChars = normalizeCharsList(suggestionCharacters.value)
  const newDescription = String(suggestDescription.value || '').trim()
  const newCMoonId = suggestCMoonId.value || ''
  return (
    newName !== oldName ||
    newSeries !== oldSeries ||
    newSet !== oldSet ||
    !arraysEqual(newChars, oldChars) ||
    newDescription !== oldDescription ||
    newCMoonId !== oldCMoonId
  )
})
const suggestionDisabled = computed(() => (
  submittingSuggestion.value ||
  loading.value ||
  !!error.value ||
  !suggestionValid.value ||
  !hasSuggestionChanges.value
))

// The current cMoon (if any) is always shown, even if it's since been hidden from the public
// suggestable list (showOnNav=false) — otherwise the dropdown would silently misrepresent the
// cToon's actual tag.
const cMoonOptionsForSelect = computed(() => {
  const list = cMoonOptions.value.slice()
  const current = ctoon.value?.cMoon
  if (current?.id && !list.some(c => c.id === current.id)) {
    list.unshift({ id: current.id, name: current.name })
  }
  return list
})
const showCMoonField = computed(() => cMoonFeatureEnabled.value && cMoonOptionsForSelect.value.length > 0)

function syncSuggestionForm(nextCtoon) {
  if (!nextCtoon) return
  suppressTouch = true
  suggestName.value = nextCtoon.name || ''
  suggestSeries.value = nextCtoon.series || ''
  suggestSet.value = nextCtoon.set || ''
  suggestCharacters.value = Array.isArray(nextCtoon.characters)
    ? nextCtoon.characters.join(', ')
    : ''
  suggestDescription.value = nextCtoon.description || ''
  suggestCMoonId.value = nextCtoon.cMoon?.id || ''
  submitError.value = ''
  submitSuccess.value = false
  formTouched.value = false
  suppressTouch = false
}

const sortedOwners = computed(() => {
  return ownersList.value.slice().sort((a, b) => {
    const aMint = a.mintNumber ?? Number.POSITIVE_INFINITY
    const bMint = b.mintNumber ?? Number.POSITIVE_INFINITY
    return aMint - bMint
  })
})

watch(isOpen, (open) => {
  if (!open) {
    submitError.value = ''
    submitSuccess.value = false
    seriesSuggestions.value = []
    setSuggestions.value = []
    formTouched.value = false
    ownersLoading.value = false
    ownersError.value = ''
    ownersList.value = []
    lastOwnersCtoonId.value = null
    valuationsMap.value = {}
    showDisplayedIn.value = false
    displayedInLoading.value = false
    displayedInError.value = ''
    displayedInItems.value = []
    displayedInHasMore.value = false
    showWishlistedBy.value = false
    wishlistedByLoading.value = false
    wishlistedByError.value = ''
    wishlistedByItems.value = []
    wishlistedByHasMore.value = false
    if (audioEl.value) { audioEl.value.pause(); audioEl.value.currentTime = 0 }
    return
  }
  activeTab.value = 'info'
  if (!loading.value && ctoon.value?.id) syncSuggestionForm(ctoon.value)
})

watch([isOpen, loading], async ([open, isLoading]) => {
  if (!open || isLoading) return
  if (!ctoon.value?.soundPath) return
  await nextTick()
  if (audioEl.value) {
    audioEl.value.currentTime = 0
    audioEl.value.play().catch(() => {})
  }
})

watch([isOpen, hasGtoon], ([open, isGtoon]) => {
  if (!open) return
  if (!isGtoon && activeTab.value === 'gtoon') activeTab.value = 'info'
})

watch([isOpen, hasOgGtoon], ([open, isOgGtoon]) => {
  if (!open) return
  if (!isOgGtoon && activeTab.value === 'oggtoon') activeTab.value = 'info'
})

watch([isOpen, activeTab, () => ctoon.value?.id], ([open, tab, ctoonId]) => {
  if (!open) return
  if (tab !== 'oggtoon') return
  if (!ctoonId) { ogGtoonData.value = null; ogGtoonError.value = ''; return }
  if (lastOgGtoonCtoonId.value === ctoonId && ogGtoonData.value) return
  loadOgGtoonPower(ctoonId)
})

watch([isOpen, activeTab, () => ctoon.value?.id], ([open, tab, ctoonId]) => {
  if (!open) return
  if (tab !== 'owners') return
  if (!ctoonId) { ownersList.value = []; ownersError.value = ''; return }
  if (lastOwnersCtoonId.value === ctoonId && ownersList.value.length) return
  loadOwners(ctoonId)
})

watch([isOpen, loading], ([open, isLoading]) => {
  if (!open || isLoading) return
  if (!formTouched.value) syncSuggestionForm(ctoon.value)
})

watch([suggestName, suggestSeries, suggestSet, suggestCharacters, suggestDescription, suggestCMoonId], () => {
  if (suppressTouch) return
  formTouched.value = true
  if (submitSuccess.value) submitSuccess.value = false
  if (submitError.value) submitError.value = ''
})

// Lazy-load the cMoon options only once the Suggest tab is actually opened — CtoonInfoCard is
// destroyed/recreated on every modal open (v-if in the layout), so without this every browse
// session would refetch the list even for users who never visit this tab. The composable itself
// caches the result across every card instance once loaded.
watch(activeTab, (tab) => {
  if (tab === 'suggest') ensureCMoonOptionsLoaded()
})

watch(suggestSeries, (next) => {
  if (suppressTouch) return
  if (seriesSuggestTimer) clearTimeout(seriesSuggestTimer)
  const query = String(next || '').trim()
  if (query.length < 3) { seriesSuggestions.value = []; return }
  seriesSuggestTimer = setTimeout(async () => {
    try {
      const res = await $fetch('/api/ctoon/series', { query: { q: query } })
      seriesSuggestions.value = Array.isArray(res) ? res : []
    } catch {
      seriesSuggestions.value = []
    }
  }, 250)
})

watch(suggestSet, (next) => {
  if (suppressTouch) return
  if (setSuggestTimer) clearTimeout(setSuggestTimer)
  const query = String(next || '').trim()
  if (query.length < 3) { setSuggestions.value = []; return }
  setSuggestTimer = setTimeout(async () => {
    try {
      const res = await $fetch('/api/ctoon/sets', { query: { q: query } })
      setSuggestions.value = Array.isArray(res) ? res : []
    } catch {
      setSuggestions.value = []
    }
  }, 250)
})

watch([isOpen, () => ctoon.value?.id, isCzoneContext], async ([open, ctoonId, isCzone]) => {
  openHolidayError.value = ''
  if (!open || !isCzone || !ctoonId) {
    holidayEvent.value = null
    stopRevealCountdown()
    return
  }
  try {
    holidayEvent.value = await $fetch('/api/holiday/event-for-ctoon', {
      query: { ctoonId }
    })
  } catch {
    holidayEvent.value = null
  }
}, { immediate: true })

watch([isOpen, canSeeHolidayReveal, eventMinRevealAt], () => {
  if (isOpen.value && canSeeHolidayReveal.value) startRevealCountdown()
  else stopRevealCountdown()
})

function onKeydown(e) {
  if (e.key === 'Escape') close()
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  if (seriesSuggestTimer) clearTimeout(seriesSuggestTimer)
  if (setSuggestTimer) clearTimeout(setSuggestTimer)
  if (audioEl.value) audioEl.value.pause()
  stopRevealCountdown()
})

async function loadOgGtoonPower(ctoonId) {
  ogGtoonLoading.value = true
  ogGtoonError.value = ''
  try {
    const res = await $fetch(`/api/game/oggtoons/card/${ctoonId}`)
    ogGtoonData.value = res || null
    lastOgGtoonCtoonId.value = ctoonId
  } catch {
    ogGtoonError.value = 'Failed to load gToon details.'
    ogGtoonData.value = null
  } finally {
    ogGtoonLoading.value = false
  }
}

async function loadOwners(ctoonId) {
  ownersLoading.value = true
  ownersError.value = ''
  try {
    const res = await $fetch('/api/collections/owners', { query: { cToonId: ctoonId } })
    ownersList.value = Array.isArray(res) ? res : []
    lastOwnersCtoonId.value = ctoonId

    // Fetch valuations for all mints in parallel
    const ids = ownersList.value.map(o => o.userCtoonId).filter(Boolean)
    if (ids.length) {
      try {
        valuationsMap.value = await $fetch('/api/ctoon/valuations', {
          method: 'POST',
          body: { userCtoonIds: ids }
        })
      } catch {
        valuationsMap.value = {}
      }
    }
  } catch {
    ownersError.value = 'Failed to load owners.'
    ownersList.value = []
  } finally {
    ownersLoading.value = false
  }
}

// ── "Displayed in cZones" overlay (server/api/ctoon/[id]/displayed-in.get.js) ──────────────
const showDisplayedIn = ref(false)
const displayedInLoading = ref(false)
const displayedInError = ref('')
const displayedInItems = ref([])
const displayedInHasMore = ref(false)

async function openDisplayedIn() {
  if (!ctoon.value?.id) return
  showDisplayedIn.value = true
  displayedInLoading.value = true
  displayedInError.value = ''
  try {
    const res = await $fetch(`/api/ctoon/${ctoon.value.id}/displayed-in`)
    displayedInItems.value = Array.isArray(res?.items) ? res.items : []
    displayedInHasMore.value = !!res?.hasMore
  } catch {
    displayedInError.value = 'Failed to load.'
    displayedInItems.value = []
  } finally {
    displayedInLoading.value = false
  }
}

function closeDisplayedIn() {
  showDisplayedIn.value = false
}

// ── "Wishlisted by" overlay (server/api/ctoon/[id]/wishlisted-by.get.js) — same shape as the
// "Displayed in cZones" state/functions directly above, just a different list/endpoint. ──────
const showWishlistedBy = ref(false)
const wishlistedByLoading = ref(false)
const wishlistedByError = ref('')
const wishlistedByItems = ref([])
const wishlistedByHasMore = ref(false)

async function openWishlistedBy() {
  if (!ctoon.value?.id) return
  showWishlistedBy.value = true
  wishlistedByLoading.value = true
  wishlistedByError.value = ''
  try {
    const res = await $fetch(`/api/ctoon/${ctoon.value.id}/wishlisted-by`)
    wishlistedByItems.value = Array.isArray(res?.items) ? res.items : []
    wishlistedByHasMore.value = !!res?.hasMore
  } catch {
    wishlistedByError.value = 'Failed to load.'
    wishlistedByItems.value = []
  } finally {
    wishlistedByLoading.value = false
  }
}

function closeWishlistedBy() {
  showWishlistedBy.value = false
}

// The card can switch to a DIFFERENT cToon without ever closing (isOpen stays true) — e.g. the
// "View 1st/2nd Edition" link just calls open({ ctoonId }) again. Without this, a list fetched
// for the old cToon would keep showing, now mislabeled as belonging to whatever cToon is
// currently on screen. Mirrors the existing ctoon-id watchers elsewhere in this file (e.g. the
// holiday-event one above) rather than only resetting on close like the plain isOpen watcher.
watch(() => ctoon.value?.id, () => {
  showDisplayedIn.value = false
  displayedInLoading.value = false
  displayedInError.value = ''
  displayedInItems.value = []
  displayedInHasMore.value = false
  showWishlistedBy.value = false
  wishlistedByLoading.value = false
  wishlistedByError.value = ''
  wishlistedByItems.value = []
  wishlistedByHasMore.value = false
})

/**
 * Applies a mint-number premium to the base average sale price,
 * matching the formula used in the Create Trade tab of trade.vue.
 *
 * Formula:  adjustedValue = baseValue × (1 + (highestMint - mintNumber) / highestMint)
 *   – Mint #1 of 500  → 1 + 499/500 ≈ 1.998× base
 *   – Mint #250 of 500 → 1 + 250/500 = 1.5× base
 *   – Mint #500 of 500 → 1 + 0/500  = 1.0× base  (no premium)
 *
 * Falls back to cMart price when no auction history exists.
 */
function getMintAdjustedValue(valuation) {
  if (!valuation) return null
  const { avgSale, mintNumber, highestMint, cMartPrice } = valuation
  const base = avgSale ?? cMartPrice ?? 0
  if (!base) return 0
  // No mint adjustment for unlimited-edition cToons (mintNumber null) or single-mint sets
  if (mintNumber == null || !highestMint || highestMint <= 1) return base
  const multiplier = 1 + (highestMint - mintNumber) / highestMint
  return Math.round(base * multiplier)
}

function ownerValuation(userCtoonId) {
  const v = valuationsMap.value?.[userCtoonId]
  if (!v) return '—'
  const pts = getMintAdjustedValue(v)
  if (pts === null || pts === 0) return '—'
  return `${pts.toLocaleString()} pts`
}

async function submitSuggestion() {
  if (suggestionDisabled.value || submittingSuggestion.value) return
  if (!ctoon.value?.id) return
  submittingSuggestion.value = true
  submitError.value = ''
  submitSuccess.value = false
  try {
    await $fetch('/api/ctoon/suggestions', {
      method: 'POST',
      body: {
        ctoonId: ctoon.value.id,
        name: suggestName.value.trim(),
        series: suggestSeries.value.trim(),
        set: suggestSet.value.trim(),
        characters: suggestionCharacters.value,
        description: suggestDescription.value.trim(),
        cMoonId: suggestCMoonId.value || null
      }
    })
    submitSuccess.value = true
  } catch (err) {
    submitError.value = err?.data?.statusMessage || err?.message || 'Failed to submit suggestion.'
  } finally {
    submittingSuggestion.value = false
    await nextTick()
    // The submit button lives in a fixed footer outside the scrollable body, so on a short phone
    // screen the result of tapping it can render below the fold with no visible feedback.
    suggestFeedbackEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
}

function formatValue(value, suffix = '') {
  if (value === null || value === undefined || value === '') return 'N/A'
  if (typeof value === 'number') return `${value.toLocaleString()}${suffix}`
  return `${value}${suffix}`
}

function formatDate(value) {
  if (!value) return 'N/A'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return 'N/A'
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}
</script>

<style scoped>
/* ── Overlay ─────────────────────────────────────────────────── */
.ctic-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 20, 50, 0.75);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
  padding: 12px;
  box-sizing: border-box;
}

/* ── Panel ───────────────────────────────────────────────────── */
.ctic-panel {
  background: #0d2a4d;
  border: 2px solid var(--OrbitDarkBlue);
  border-radius: 8px;
  max-width: 480px;
  width: 100%;
  /* 100% here resolves against .ctic-overlay (position: fixed; inset: 0), which on mobile
     Chrome can be sized against the large/layout viewport rather than the actually-visible
     one when the address bar is showing — the panel then renders taller than the real screen,
     pushing the footer (Lock/Recycle live there) below the fold with nothing to scroll it into
     view, since .ctic-overlay itself never scrolls. 100dvh tracks the visible viewport instead,
     same fix AuctionModal.vue's own .am-modal already uses for the identical symptom. */
  max-height: calc(100dvh - 24px);
  display: flex;
  flex-direction: column;
  overflow: visible;
  color: white;
  position: relative;
}

/* ── Status image ────────────────────────────────────────────── */
.ctic-status-img {
  position: absolute;
  top: -14px;
  right: -6px;
  width: 90px;
  height: 90px;
  object-fit: contain;
  transform: rotate(20deg);
  pointer-events: none;
  z-index: 1;
}

/* ── Header ──────────────────────────────────────────────────── */
.ctic-head {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  flex-shrink: 0;
  position: relative;
}

.ctic-thumb-wrap {
  position: relative;
  width: 72px;
  height: 72px;
  flex-shrink: 0;
}

.ctic-thumb {
  width: 72px;
  height: 72px;
  object-fit: contain;
  background: rgba(0, 0, 0, 0.3);
  padding: 4px;
  border-radius: 4px;
  box-sizing: border-box;
}

.ctic-2nd-badge {
  display: inline-block;
  background: #7c3aed;
  color: #fff;
  font-size: 0.62rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  padding: 1px 6px;
  border-radius: 10px;
  margin: 2px 0;
}

.ctic-edition-link {
  display: block;
  margin-top: 3px;
  background: none;
  border: none;
  padding: 0;
  color: #93c5fd;
  font-size: 0.72rem;
  text-align: left;
  cursor: pointer;
  text-decoration: none;
}
.ctic-edition-link:hover { color: #bfdbfe; }

.ctic-head-info {
  flex: 1;
  min-width: 0;
  padding-right: 20px;
}

.ctic-name {
  font-size: 1.1rem;
  font-weight: 600;
  margin: 0;
  word-break: break-word;
}

.ctic-subtitle {
  font-size: 0.78rem;
  color: rgba(255, 255, 255, 0.6);
  margin: 2px 0 0;
}

.ctic-sound-btn {
  margin-top: 4px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.72rem;
  color: #93c5fd;
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
}
.ctic-sound-btn:hover { color: #bfdbfe; }

.ctic-sound-icon {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
}

.ctic-close-x {
  position: absolute;
  top: 8px;
  right: 10px;
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.55);
  font-size: 0.95rem;
  cursor: pointer;
  line-height: 1;
  padding: 2px 5px;
}
.ctic-close-x:hover { color: white; }

/* ── Tabs ────────────────────────────────────────────────────── */
.ctic-tabs {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  flex-shrink: 0;
}

.ctic-tab {
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 0.8rem;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.7);
  border: none;
  cursor: pointer;
}
.ctic-tab:hover { background: rgba(255, 255, 255, 0.16); color: white; }
.ctic-tab--active { background: var(--OrbitLightBlue); color: white; }

/* ── Body ────────────────────────────────────────────────────── */
.ctic-body {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--OrbitDarkBlue) transparent;
  min-height: 0;
}

/* ── Grid & Tiles ────────────────────────────────────────────── */
.ctic-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 6px;
}

.ctic-tile {
  background: rgba(255, 255, 255, 0.07);
  border-radius: 4px;
  padding: 8px 10px;
}

.ctic-tile-wide {
  grid-column: 1 / -1;
}

.ctic-desc {
  margin-bottom: 0;
}
.ctic-desc p {
  font-size: 0.85rem;
  white-space: pre-line;
  color: rgba(255, 255, 255, 0.9);
  margin: 0;
}

.ctic-label {
  font-size: 0.65rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.55);
}

.ctic-value {
  font-size: 0.85rem;
  font-weight: 600;
}

.ctic-value--link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: #93c5fd;
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
}
.ctic-value--link::after {
  content: '\203A';
  font-weight: 700;
  opacity: 0.85;
}
.ctic-value--link:hover,
.ctic-value--link:active {
  color: #bfdbfe;
  text-decoration: underline;
}
.ctic-value--link:focus-visible {
  outline: 2px solid var(--OrbitLightBlue);
  outline-offset: 1px;
}
/* Resets native <button> chrome so it reads identically to the NuxtLink variants above. */
.ctic-value--btn {
  background: none;
  border: none;
  padding: 0;
  margin: 0;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}
/* A cMoon name has no length limit, so this variant wraps as normal text
   instead of staying on one inline-flex line — the trailing "›" is real text
   content (not a positioned ::after) precisely so it flows with the wrap
   instead of floating beside the middle of a two-line block. */
.ctic-value--wrap {
  display: block;
  white-space: normal;
  overflow-wrap: anywhere;
  align-items: flex-start;
}
.ctic-value--wrap::after {
  content: none;
}

.ctic-sub {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.5);
  margin-top: 2px;
}

/* ── Mint section ────────────────────────────────────────────── */
.ctic-mint-section { margin-top: 12px; }

.ctic-lock-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  /* 44px: this is a real touch target inside a scrolling modal body. */
  min-height: 44px;
  padding: 8px 10px;
  margin: 6px 0 8px;
  border-radius: 6px;
  cursor: pointer;
  text-align: left;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.18);
  color: rgba(255,255,255,0.75);
  font-size: 0.78rem;
  font-family: inherit;
}

.ctic-lock-row--on {
  background: rgba(234,179,8,0.16);
  border-color: #eab308;
  color: #fde68a;
}

.ctic-lock-glyph { font-size: 1.05rem; line-height: 1; color: rgba(255,255,255,0.4); display: flex; }
.ctic-lock-row--on .ctic-lock-glyph { color: #eab308; }
.ctic-lock-row:disabled { opacity: 0.6; cursor: progress; }
.ctic-lock-text { flex: 1; }
.ctic-lock-error { font-size: 0.72rem; color: #fca5a5; margin: 0 0 8px; }

.ctic-recycle-row { margin: 0 0 8px; }
.ctic-recycle-confirm-text { font-size: 0.72rem; color: rgba(255,255,255,0.75); margin: 6px 0; }
.ctic-recycle-confirm-actions { display: flex; gap: 8px; margin-bottom: 8px; }
.ctic-recycle-confirm-btn, .ctic-recycle-cancel-btn {
  flex: 1;
  min-height: 36px;
  border-radius: 6px;
  font-size: 0.76rem;
  font-family: inherit;
  cursor: pointer;
}
.ctic-recycle-confirm-btn {
  background: rgba(220,38,38,0.2);
  border: 1px solid #dc2626;
  color: #fca5a5;
}
.ctic-recycle-confirm-btn:disabled, .ctic-recycle-cancel-btn:disabled { opacity: 0.6; cursor: progress; }
.ctic-recycle-cancel-btn {
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.18);
  color: rgba(255,255,255,0.75);
}
.ctic-recycle-success-text { font-size: 0.78rem; color: #86efac; margin: 0 0 8px; }

.ctic-name-lock { color: #eab308; margin-right: 6px; font-size: 1rem; display: inline-flex; vertical-align: -2px; }
.ctic-mint-title {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: rgba(255, 255, 255, 0.55);
  margin: 0 0 4px;
}

/* ── Owners ──────────────────────────────────────────────────── */
.ctic-owners-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ctic-owner-row {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 10px;
  background: rgba(255, 255, 255, 0.07);
  border-radius: 4px;
  padding: 6px 10px;
  font-size: 0.8rem;
}

.ctic-owner-mint {
  color: rgba(255, 255, 255, 0.6);
  white-space: nowrap;
}

.ctic-owner-link {
  color: #93c5fd;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ctic-owner-link:hover { color: #bfdbfe; text-decoration: underline; }

/* ── "Displayed in cZones" overlay ── */
.ctic-displayed-in-row {
  background: rgba(255, 255, 255, 0.07);
  border-radius: 4px;
  padding: 6px 10px;
  font-size: 0.8rem;
}
.ctic-displayed-in-overlay {
  position: absolute;
  inset: 0;
  background: rgba(13, 42, 77, 0.97);
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 20;
  padding: 12px;
  box-sizing: border-box;
}
.ctic-displayed-in-panel {
  width: 100%;
  max-height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.ctic-displayed-in-head {
  position: relative;
  display: flex;
  align-items: center;
  font-weight: 700;
  font-size: 0.95rem;
  padding: 4px 32px 10px 4px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  margin-bottom: 10px;
}
.ctic-displayed-in-body {
  overflow-y: auto;
  min-height: 0;
}

/* ── "Wishlisted by" overlay — reuses the "Displayed in cZones" shell above ── */
.ctic-wl-overlay { align-items: stretch; background: #0d2a4d; }
.ctic-wl-head { margin-bottom: 0; padding-left: 12px; }
.ctic-wl-heading { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ctic-wl-title { font-size: 1.05rem; line-height: 1.3; }
.ctic-wl-hint {
  font-size: 0.8rem;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.7);
}
.ctic-wl-cols {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px 6px;
  font-size: 0.75rem;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.7);
}
.ctic-wl-body { scrollbar-width: thin; }
.ctic-wl-body > .ctic-empty,
.ctic-wl-body > .ctic-error { padding: 0 12px; font-size: 0.9rem; }
.ctic-wl-head + .ctic-wl-body { padding-top: 10px; }
.ctic-wl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 8px 12px;
  box-sizing: border-box;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 0.95rem;
  line-height: 1.3;
}
/* .ctic-skel-tile stacks its lines; keep the loading rows shaped like the real ones. */
.ctic-wl-row.ctic-skel-tile { flex-direction: row; }
.ctic-wl-row--link { color: inherit; text-decoration: none; }
.ctic-wl-row--link:hover { background: rgba(255, 255, 255, 0.16); }
.ctic-wl-row--link:hover .ctic-wl-name { text-decoration: underline; }
.ctic-wl-row--link:focus-visible { outline: 2px solid #93c5fd; outline-offset: -2px; }
.ctic-wl-name {
  min-width: 0;
  font-weight: 600;
  color: #bfdbfe;
  overflow-wrap: anywhere;
}
.ctic-wl-offer {
  flex-shrink: 0;
  font-weight: 700;
  color: #86efac;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.ctic-wl-unit { font-size: 0.8rem; font-weight: 500; }
.ctic-wl-offer--none {
  font-size: 0.85rem;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.7);
}
.ctic-wl-more { margin: 10px 12px 0; }

.ctic-tradeable-badge {
  background: #d1fae5;
  color: #065f46;
  font-size: 0.7rem;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
  white-space: nowrap;
  text-decoration: none;
}
.ctic-tradeable-badge:hover { text-decoration: underline; }

.ctic-owner-spacer {
  font-size: 0.7rem;
  width: 58px;
  display: inline-block;
}

.ctic-owner-value {
  font-size: 0.72rem;
  color: #86efac;
  white-space: nowrap;
  text-align: right;
}

/* ── Suggest form ────────────────────────────────────────────── */
.ctic-suggest-intro {
  font-size: 0.8rem;
  color: rgba(255, 255, 255, 0.6);
  margin: 0 0 10px;
}

.ctic-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ctic-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ctic-input {
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: white;
  border-radius: 4px;
  padding: 7px 10px;
  font-size: 0.85rem;
  width: 100%;
  box-sizing: border-box;
  font-family: inherit;
  resize: vertical;
}
.ctic-input:focus {
  outline: 2px solid var(--OrbitLightBlue);
  outline-offset: 0;
}

/* font-size:16px (not .ctic-input's 0.85rem) specifically prevents iOS Safari's
   auto-zoom-on-focus for <select> elements; min-height keeps it a real touch target. */
.ctic-select {
  font-size: 16px;
  min-height: 44px;
}
.ctic-select option {
  background: #0d2a4d;
  color: white;
}

.ctic-field-hint {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.45);
  margin: 0;
}

.ctic-success {
  font-size: 0.8rem;
  color: #86efac;
}

.ctic-no-change {
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.4);
  margin: 0;
}

/* ── Skeleton ────────────────────────────────────────────────── */
@keyframes ctic-shimmer {
  0%   { background-position: -200% 0; }
  100% { background-position:  200% 0; }
}

.ctic-skel-tile {
  background: rgba(255, 255, 255, 0.07);
  border-radius: 4px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ctic-skel-line {
  background: linear-gradient(90deg, #1a3a5a 25%, #2a5a8a 50%, #1a3a5a 75%);
  background-size: 200% 100%;
  animation: ctic-shimmer 1.4s ease-in-out infinite;
  border-radius: 3px;
}

.ctic-skel-lbl  { height: 9px;  width: 55%; }
.ctic-skel-val  { height: 12px; width: 72%; }
.ctic-skel-sub  { height: 9px;  width: 45%; }
.ctic-skel-inp  { height: 32px; width: 100%; border-radius: 4px; }

.ctic-skel-wrap { display: flex; flex-direction: column; gap: 6px; }
.ctic-skel-field { display: flex; flex-direction: column; gap: 6px; }

/* ── State messages ──────────────────────────────────────────── */
.ctic-error { font-size: 0.8rem; color: #fca5a5; }
.ctic-empty { font-size: 0.8rem; color: rgba(255, 255, 255, 0.55); }

/* ── Footer ──────────────────────────────────────────────────── */
.ctic-foot {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  flex-shrink: 0;
  gap: 8px;
}

.ctic-foot-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

/* Lock/Recycle shrink to compact pills alongside Edit/Open/Wishlist here,
   instead of the full-body-width rows .ctic-lock-row gets by default. */
.ctic-foot .ctic-lock-row {
  width: auto;
  min-height: 36px;
  margin: 0;
  white-space: nowrap;
}
.ctic-foot .ctic-recycle-row { margin: 0; }
.ctic-foot .ctic-recycle-row--confirming { flex-basis: 100%; }
.ctic-foot .ctic-recycle-confirm-actions { margin-bottom: 0; }

.ctic-foot-messages { flex-basis: 100%; margin-top: 2px; }
.ctic-foot-messages p { margin: 0 0 4px; }
.ctic-foot-messages p:last-child { margin-bottom: 0; }

.ctic-open-wrap {
  display: flex;
  align-items: center;
}

.ctic-open-btn {
  background: var(--OrbitLightBlue);
  color: white;
  border: none;
  padding: 6px 14px;
  border-radius: 4px;
  font-size: 0.82rem;
  cursor: pointer;
  white-space: nowrap;
}
.ctic-open-btn:hover:not(:disabled) { background: #2288bb; }
.ctic-open-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.ctic-countdown {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.7);
  white-space: nowrap;
}
.ctic-countdown-time {
  font-weight: 600;
  color: white;
}

/* Mobile: stack every footer call-to-action into a full-width column
   instead of wrapping them into a cramped multi-up row. */
@media (max-width: 480px) {
  .ctic-foot {
    flex-direction: column;
    align-items: stretch;
  }
  .ctic-foot > * { width: 100%; }
  .ctic-foot-right {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
  }
  .ctic-foot-right > * { width: 100%; }
  .ctic-foot .ctic-lock-row { width: 100%; }
  .ctic-open-btn { width: 100%; }
  .ctic-recycle-confirm-actions { width: 100%; }
}

.ctic-close-action {
  background: #b91c1c;
  color: white;
  border: none;
  padding: 6px 14px;
  border-radius: 4px;
  font-size: 0.82rem;
  cursor: pointer;
}
.ctic-close-action:hover { background: #991b1b; }

.ctic-edit-btn {
  background: var(--OrbitDarkBlue);
  border: 1px solid var(--OrbitLightBlue);
  color: white;
  padding: 6px 14px;
  border-radius: 4px;
  font-size: 0.82rem;
  text-decoration: none;
  display: inline-block;
}
.ctic-edit-btn:hover { background: #2a5580; }

.ctic-submit-btn {
  background: var(--OrbitLightBlue);
  color: white;
  border: none;
  padding: 6px 14px;
  border-radius: 4px;
  font-size: 0.82rem;
  cursor: pointer;
  margin-left: auto;
}
.ctic-submit-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.ctic-submit-btn:hover:not(:disabled) { background: #2288bb; }

/* ── cMoon-themed variant ────────────────────────────────────────────────
   Applied only in non-market contexts (My Collection, AllCtoons, Trade,
   Wishlist, cZone) once a cToon's assigned cMoon has loaded — never in
   cMart/Auction, and never during the loading skeleton (see showCMoonTheme
   in the script), so there is one clean transition into the palette instead
   of a flash of the wrong color. Every rule below reads a --cm-* custom
   property set by utils/cmoonPalette.js's cMoonPaletteStyle(), which is
   always bound through Vue's :style object binding (never a raw string), so
   an admin-chosen color can never smuggle extra CSS declarations. Status/
   semantic colors (sold/locked-amber, 2nd-edition badge, tradeable badge)
   are intentionally left alone below — those are self-contained bg+text
   pairs whose own internal contrast doesn't depend on the panel background. */
.ctic-panel--cmoon {
  background: var(--cm-bg);
  border-color: var(--cm-border);
  color: var(--cm-text);
  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease;
}
.ctic-panel--cmoon .ctic-head { border-bottom-color: var(--cm-hairline); }
.ctic-panel--cmoon .ctic-thumb { background: var(--cm-thumb-bg); }
.ctic-panel--cmoon .ctic-subtitle { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-edition-link { color: var(--cm-link-text); }
.ctic-panel--cmoon .ctic-edition-link:hover { opacity: 0.8; }
.ctic-panel--cmoon .ctic-sound-btn { color: var(--cm-link-text); }
.ctic-panel--cmoon .ctic-sound-btn:hover { opacity: 0.8; }
.ctic-panel--cmoon .ctic-close-x { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-close-x:hover { color: var(--cm-text); }

.ctic-panel--cmoon .ctic-tabs { border-bottom-color: var(--cm-hairline); }
.ctic-panel--cmoon .ctic-tab { background: var(--cm-tile-bg); color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-tab:hover { color: var(--cm-text); }
.ctic-panel--cmoon .ctic-tab--active { background: var(--cm-banner); color: var(--cm-banner-text); }

.ctic-panel--cmoon .ctic-body { scrollbar-color: var(--cm-border) transparent; }
.ctic-panel--cmoon .ctic-tile { background: var(--cm-tile-bg); }
.ctic-panel--cmoon .ctic-desc p { color: var(--cm-text); }
.ctic-panel--cmoon .ctic-label { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-value { color: var(--cm-text); }
.ctic-panel--cmoon .ctic-value--link { color: var(--cm-link-text); }
.ctic-panel--cmoon .ctic-value--link:hover,
.ctic-panel--cmoon .ctic-value--link:active { opacity: 0.82; }
.ctic-panel--cmoon .ctic-value--link:focus-visible { outline-color: var(--cm-focus-ring); }
.ctic-panel--cmoon .ctic-sub { color: var(--cm-text-muted); }

.ctic-panel--cmoon .ctic-mint-title { color: var(--cm-text-muted); }
/* :not(.ctic-lock-row--on) so the amber "locked" state (a semantic warning
   color) is never overridden by the themed default/off state below it. */
.ctic-panel--cmoon .ctic-lock-row:not(.ctic-lock-row--on) {
  background: var(--cm-tile-bg);
  border-color: var(--cm-border);
  color: var(--cm-text-muted);
}
.ctic-panel--cmoon .ctic-lock-row:not(.ctic-lock-row--on) .ctic-lock-glyph { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-lock-error { color: var(--cm-danger); }
.ctic-panel--cmoon .ctic-recycle-confirm-text { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-recycle-confirm-btn {
  background: var(--cm-tile-bg);
  border-color: var(--cm-danger);
  color: var(--cm-danger);
}
.ctic-panel--cmoon .ctic-recycle-cancel-btn {
  background: var(--cm-tile-bg);
  border-color: var(--cm-border);
  color: var(--cm-text);
}
.ctic-panel--cmoon .ctic-recycle-success-text { color: var(--cm-success); }

.ctic-panel--cmoon .ctic-owner-row { background: var(--cm-tile-bg); }
.ctic-panel--cmoon .ctic-owner-mint { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-owner-link { color: var(--cm-link-text); }
.ctic-panel--cmoon .ctic-owner-link:hover { opacity: 0.82; }
.ctic-panel--cmoon .ctic-owner-value { color: var(--cm-success); }

.ctic-panel--cmoon .ctic-wl-overlay { background: var(--cm-bg); }
.ctic-panel--cmoon .ctic-wl-head { border-bottom-color: var(--cm-hairline); }
.ctic-panel--cmoon .ctic-wl-hint,
.ctic-panel--cmoon .ctic-wl-cols,
.ctic-panel--cmoon .ctic-wl-offer--none { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-wl-row { background: var(--cm-tile-bg); }
.ctic-panel--cmoon .ctic-wl-row--link:hover { opacity: 0.82; }
.ctic-panel--cmoon .ctic-wl-row--link:focus-visible { outline-color: var(--cm-focus-ring); }
.ctic-panel--cmoon .ctic-wl-name { color: var(--cm-link-text); }
.ctic-panel--cmoon .ctic-wl-offer:not(.ctic-wl-offer--none) { color: var(--cm-success); }

.ctic-panel--cmoon .ctic-suggest-intro { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-input {
  background: var(--cm-tile-bg);
  border-color: var(--cm-border);
  color: var(--cm-text);
}
.ctic-panel--cmoon .ctic-input:focus { outline-color: var(--cm-focus-ring); }
.ctic-panel--cmoon .ctic-select option {
  background: var(--cm-tile-bg);
  color: var(--cm-text);
}
.ctic-panel--cmoon .ctic-field-hint { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-success { color: var(--cm-success); }
.ctic-panel--cmoon .ctic-no-change { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-error { color: var(--cm-danger); }
.ctic-panel--cmoon .ctic-empty { color: var(--cm-text-muted); }

.ctic-panel--cmoon .ctic-countdown { color: var(--cm-text-muted); }
.ctic-panel--cmoon .ctic-countdown-time { color: var(--cm-text); }

.ctic-panel--cmoon .ctic-foot { border-top-color: var(--cm-hairline); }
</style>
