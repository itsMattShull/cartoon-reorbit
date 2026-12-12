<template>
  <div class="admin-manage-users bg-gray-50 text-xs">
    <div class="px-2 py-2">

      <!-- Summary banner -->
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <div v-if="stats" class="bg-blue-50 border border-blue-200 rounded-md px-3 py-1.5 text-[11px]">
          <span class="text-gray-500">Survey (active 30d):</span>
          <span class="font-semibold ml-1">{{ stats.surveyCompletedLast30Days }}</span>
          <span class="text-gray-500 ml-1">completed</span>
        </div>
        <button
          class="sm:ml-auto w-full sm:w-auto px-3 py-1.5 text-[11px] font-medium border rounded-md bg-white hover:bg-gray-50"
          @click="openWelcomeStats"
        >Welcome Email Stats</button>
      </div>

      <!-- Controls -->
      <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between mb-2">
        <div class="flex items-center gap-2 w-full md:w-auto">
          <input
            v-model="filter"
            type="text"
            placeholder="Search username or Discord tag"
            class="w-full md:w-72 border rounded-md px-1.5 py-0.5 text-xs"
          />
        </div>

        <div class="flex flex-wrap items-center gap-1">
          <select v-model="statusFilter" class="px-1.5 py-0.5 text-xs border rounded-md">
            <option value="all">All users</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>

          <button @click="toggle('onlyGuild')" :class="chip(onlyGuild)">In Discord</button>
          <button @click="toggle('onlyWarned')" :class="chip(onlyWarned)">Warned</button>
          <button @click="toggle('onlySurveyDone')" :class="chip(onlySurveyDone)">Survey Done</button>
          <button @click="toggle('onlySurveyNotDone')" :class="chip(onlySurveyNotDone)">No Survey</button>
          <button @click="toggle('onlyVpn')" :class="chip(onlyVpn)">VPN</button>

          <div class="flex items-center gap-1">
            <label class="text-[11px] text-gray-600">Sort:</label>
            <select v-model="sortField" class="px-1.5 py-0.5 text-xs border rounded-md">
              <option value="lastActivity">Last activity</option>
              <option value="joined">Account created</option>
            </select>
            <select v-model="sortDir" class="px-1.5 py-0.5 text-xs border rounded-md">
              <option value="desc">Newest</option>
              <option value="asc">Oldest</option>
            </select>
          </div>

          <button @click="resetFilters" class="px-2 py-0.5 text-[11px] border rounded-md">Reset</button>
        </div>
      </div>

      <!-- Unified Card Grid (mobile and desktop) -->
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
        <article
          v-for="u in pagedUsers"
          :key="u.id"
          class="bg-white border rounded-lg shadow p-2"
        >
          <div class="flex flex-col sm:flex-row-reverse sm:items-start sm:justify-between gap-1">
            <!-- Badges first in DOM: appear above username on mobile, on right on desktop -->
            <div class="flex items-center gap-1 shrink-0">
              <span :class="badgeClass(!!u.inGuild)">{{ u.inGuild ? 'Guild' : 'No guild' }}</span>
              <span :class="badgeClass(!!u.active)">{{ u.active ? 'Active' : 'Disabled' }}</span>
              <span
                v-if="isSuspended(u)"
                class="px-1.5 py-0 rounded text-[10px] font-medium bg-orange-100 text-orange-800"
                :title="`Suspended until ${formatDate(u.suspendedUntil)}`"
              >Suspended</span>
              <span
                v-if="u.isAdmin"
                class="px-1.5 py-0 rounded text-[10px] font-medium"
                :class="u.adminRestricted ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'"
                :title="u.adminRestricted ? `Sub-admin: ${u.adminPermissions.length} admin tools` : 'Full admin'"
              >{{ u.adminRestricted ? `Sub-admin · ${u.adminPermissions.length}` : 'Admin' }}</span>
              <button
                class="ml-0.5 h-6 w-6 grid place-items-center text-gray-500 hover:text-gray-700 rounded hover:bg-gray-100"
                title="More"
                aria-haspopup="menu"
                :aria-expanded="menuOpenId === u.id"
                @click.stop="toggleMenu(u, $event)"
              >⋮</button>
            </div>
            <!-- Username second in DOM: appears below badges on mobile, on left on desktop -->
            <div class="min-w-0">
              <div class="font-semibold text-xs leading-tight truncate">{{ u.username || '—' }}</div>
              <div class="text-[10px] text-gray-500 truncate">{{ u.discordTag || 'No tag' }}</div>
            </div>
          </div>

          <div class="mt-1.5 grid grid-cols-3 gap-1 text-[11px]">
            <div class="p-1 bg-gray-50 rounded">
              <div class="text-gray-500 text-[10px]">Unique</div>
              <div class="font-medium tabular-nums">{{ u.uniqueCtoons ?? 0 }}</div>
            </div>
            <div class="p-1 bg-gray-50 rounded">
              <div class="text-gray-500 text-[10px]">Total</div>
              <div class="font-medium tabular-nums">{{ u.totalCtoons ?? 0 }}</div>
            </div>
            <div class="p-1 bg-gray-50 rounded">
              <div class="text-gray-500 text-[10px]">Points</div>
              <div class="font-medium tabular-nums">{{ u.points ?? 0 }}</div>
            </div>
          </div>

          <div class="mt-1.5 text-[10px] text-gray-600 space-y-0.5">
            <div><span class="text-gray-500">Joined:</span> {{ formatDate(u.joined) }} • {{ rel(u.joined) }}</div>
            <div><span class="text-gray-500">Last login:</span> {{ formatDate(u.lastLogin) }} • {{ rel(u.lastLogin) }}</div>
            <div class="flex items-center gap-1">
              <span class="text-gray-600 truncate"><span class="text-gray-500">Last activity:</span> {{ formatDate(u.lastActivity) }} • {{ rel(u.lastActivity) }}</span>
              <button class="ml-auto text-[10px] underline shrink-0" @click="toggleSort()">Sort {{ sortDir==='desc' ? '↓' : '↑' }}</button>
            </div>
          </div>

          <div class="mt-1.5 flex flex-wrap gap-1">
            <span :class="warnClass(!!u.warning180,'amber')">180d</span>
            <span :class="warnClass(!!u.warning210,'amber')">210d</span>
            <span :class="warnClass(!!u.warning240,'red')">240d</span>
            <span :class="surveyBadgeClass(u.surveyComplete)">
              Survey: {{ u.surveyComplete ? '✓' : '✗' }}
            </span>
            <span v-if="u.vpnDetected" class="px-1.5 py-0 rounded text-[10px] border bg-orange-100 text-orange-800 border-orange-200">VPN</span>
          </div>
        </article>

        <div v-if="!filteredSorted.length" class="col-span-full text-center text-gray-500 py-6">
          No users match your filters.
        </div>
      </div>

      <!-- Pagination -->
      <div v-if="filteredSorted.length" class="mt-3 flex items-center justify-between">
        <div class="text-[11px] text-gray-600">
          Page {{ page }} of {{ totalPages }} - Showing {{ showingRange }}
        </div>
        <div class="space-x-1">
          <button class="px-2 py-0.5 text-[11px] border rounded-md" :disabled="page <= 1" @click="prevPage">Prev</button>
          <button class="px-2 py-0.5 text-[11px] border rounded-md" :disabled="page >= totalPages" @click="nextPage">Next</button>
        </div>
      </div>
    </div>

    <!-- Pending Trades modal -->
    <div v-if="showPendingTradesModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closePendingTradesModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-2xl rounded-t-2xl sm:rounded-lg shadow-lg flex flex-col max-h-[92dvh]">
        <div class="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b flex-shrink-0">
          <h3 class="text-lg font-semibold">Pending Trades — {{ pendingTradesTarget?.username || pendingTradesTarget?.discordTag || 'user' }}</h3>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closePendingTradesModal()">✕</button>
        </div>

        <div class="overflow-y-auto flex-1 px-4 py-3 sm:px-5 sm:py-4">
          <div v-if="pendingTradesLoading" class="text-sm text-gray-500 py-3">Loading…</div>
          <div v-else-if="pendingTradesError" class="text-sm text-red-600 py-3">{{ pendingTradesError }}</div>
          <div v-else-if="!pendingTrades.length" class="text-sm text-gray-500 py-3">No pending trades.</div>
          <div v-else class="space-y-4">
            <div v-for="trade in pendingTrades" :key="trade.id" class="border rounded-lg p-3 sm:p-4">
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between text-sm mb-3">
                <div>
                  <span class="text-gray-500">From:</span>
                  <span class="font-medium ml-1">{{ trade.initiator.username }}</span>
                  <span class="text-gray-400 mx-2">→</span>
                  <span class="text-gray-500">To:</span>
                  <span class="font-medium ml-1">{{ trade.recipient.username }}</span>
                </div>
                <div class="text-xs text-gray-400">{{ formatDate(trade.createdAt) }}</div>
              </div>

              <div class="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <div class="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Offered</div>
                  <div v-if="trade.pointsOffered" class="mb-2 text-sm font-medium text-blue-700">{{ trade.pointsOffered }} pts</div>
                  <div v-if="trade.ctoonsOffered.length" class="flex flex-wrap gap-2">
                    <div v-for="ctoon in trade.ctoonsOffered" :key="ctoon.id" class="flex flex-col items-center gap-1">
                      <img :src="ctoon.assetPath" :alt="ctoon.name" class="w-16 h-16 object-contain rounded border" />
                      <span class="text-xs text-center text-gray-700 max-w-[4rem] leading-tight">{{ ctoon.name }}</span>
                    </div>
                  </div>
                  <div v-if="!trade.ctoonsOffered.length && !trade.pointsOffered" class="text-xs text-gray-400 italic">Nothing</div>
                </div>

                <div>
                  <div class="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Requested</div>
                  <div v-if="trade.ctoonsRequested.length" class="flex flex-wrap gap-2">
                    <div v-for="ctoon in trade.ctoonsRequested" :key="ctoon.id" class="flex flex-col items-center gap-1">
                      <img :src="ctoon.assetPath" :alt="ctoon.name" class="w-16 h-16 object-contain rounded border" />
                      <span class="text-xs text-center text-gray-700 max-w-[4rem] leading-tight">{{ ctoon.name }}</span>
                    </div>
                  </div>
                  <div v-if="!trade.ctoonsRequested.length" class="text-xs text-gray-400 italic">Nothing</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-end px-4 py-3 sm:px-5 sm:py-4 border-t flex-shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closePendingTradesModal()">Close</button>
        </div>
      </div>
    </div>

    <!-- VPN Info modal -->
    <div v-if="showVpnModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeVpnModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-2xl rounded-t-2xl sm:rounded-lg shadow-lg flex flex-col max-h-[92dvh]">
        <div class="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b flex-shrink-0">
          <div>
            <h3 class="text-lg font-semibold">VPN Info — {{ vpnTarget?.username || vpnTarget?.discordTag || 'user' }}</h3>
            <p class="text-xs text-gray-500 mt-0.5">VPN detection log for this user</p>
          </div>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeVpnModal()">✕</button>
        </div>

        <div class="overflow-y-auto flex-1 px-4 py-3 sm:px-5 sm:py-4">
          <div v-if="vpnLoading" class="text-sm text-gray-500 py-3">Loading…</div>
          <div v-else-if="vpnError" class="text-sm text-red-600 py-3">{{ vpnError }}</div>
          <div v-else-if="!vpnLogs.length" class="text-sm text-gray-500 py-3">No VPN log entries found for this user.</div>
          <div v-else class="space-y-2">
            <div
              v-for="log in vpnLogs"
              :key="log.id"
              class="border rounded-lg p-3 text-xs"
              :class="log.isVpn ? 'border-orange-200 bg-orange-50' : 'border-gray-200 bg-gray-50'"
            >
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between mb-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="px-1.5 py-0.5 rounded text-[10px] font-medium border"
                    :class="log.isVpn ? 'bg-orange-100 text-orange-800 border-orange-200' : 'bg-green-100 text-green-800 border-green-200'"
                  >{{ log.isVpn ? 'VPN' : 'Clean' }}</span>
                  <span class="font-mono font-medium text-gray-800 break-all">{{ log.ip }}</span>
                </div>
                <span class="text-gray-400">{{ formatDate(log.detectedAt) }}</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                <div v-if="log.proxyType"><span class="text-gray-500">Proxy type:</span> <span class="font-medium">{{ log.proxyType }}</span></div>
                <div v-if="log.isp"><span class="text-gray-500">ISP:</span> <span class="font-medium">{{ log.isp }}</span></div>
                <div v-if="log.org"><span class="text-gray-500">Org:</span> <span class="font-medium">{{ log.org }}</span></div>
                <div v-if="log.asn"><span class="text-gray-500">ASN:</span> <span class="font-medium">{{ log.asn }}</span></div>
                <div v-if="log.country"><span class="text-gray-500">Country:</span> <span class="font-medium">{{ log.country }}{{ log.countryCode ? ` (${log.countryCode})` : '' }}</span></div>
                <div v-if="log.reason" class="sm:col-span-2"><span class="text-gray-500">Reason:</span> <span class="font-medium">{{ log.reason }}</span></div>
              </div>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-end px-4 py-3 sm:px-5 sm:py-4 border-t flex-shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeVpnModal()">Close</button>
        </div>
      </div>
    </div>

    <!-- Kebab menu. Rendered once, position: fixed, instead of inside each card: the admin
         body is `overflow-x: auto` (which also makes overflow-y auto), so an absolutely
         positioned dropdown got clipped / scrolled inside it. On phones it is a bottom sheet. -->
    <div v-if="menuUser" class="fixed inset-0 z-30" @click="closeMenu()"></div>
    <div
      v-if="menuUser"
      role="menu"
      class="fixed z-40 bg-white border shadow-lg overflow-y-auto overscroll-contain
             inset-x-0 bottom-0 max-h-[80dvh] rounded-t-2xl pb-[max(0.5rem,env(safe-area-inset-bottom))]
             sm:inset-x-auto sm:bottom-auto sm:w-48 sm:max-h-none sm:rounded-md sm:py-1 sm:pb-1"
      :style="menuStyle"
    >
      <div class="sm:hidden sticky top-0 bg-white flex items-center justify-between px-4 py-3 border-b">
        <div class="min-w-0">
          <div class="font-semibold text-sm truncate">{{ menuUser.username || menuUser.discordTag || 'user' }}</div>
          <div class="text-[11px] text-gray-500 truncate">{{ menuUser.discordTag || 'No tag' }}</div>
        </div>
        <button class="text-gray-400 hover:text-gray-600 text-xl leading-none px-2" aria-label="Close menu" @click="closeMenu()">✕</button>
      </div>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openNotes(menuUser); closeMenu()">Account History</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="viewCollection(menuUser); closeMenu()">View Collection</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openLockedPoints(menuUser); closeMenu()">See Locked Points</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openPendingTrades(menuUser); closeMenu()">View Pending Trades</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openAdditionalZones(menuUser); closeMenu()">Additional Zones</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openResetPackLimit(menuUser); closeMenu()">Reset Pack Limit</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openUpdateUsername(menuUser); closeMenu()">Update Username</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openUpdateCMoon(menuUser); closeMenu()">Update cMoon</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openVpnInfo(menuUser); closeMenu()">VPN Info</button>
                  <button class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] hover:bg-gray-50" @click="openWelcomeEmail(menuUser); closeMenu()">Send Welcome Email</button>
                  <button
                    v-if="!menuUser.isAdmin && !menuUser.banned"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-red-700 hover:bg-red-50"
                    @click="openActionModal(menuUser, 'BAN'); closeMenu()"
                  >Ban user</button>
                  <button
                    v-if="!menuUser.isAdmin && menuUser.banned"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-emerald-700 hover:bg-emerald-50"
                    @click="openActionModal(menuUser, 'UNBAN'); closeMenu()"
                  >Unban user</button>
                  <button
                    v-if="!menuUser.isAdmin && !menuUser.active && !menuUser.banned"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-emerald-700 hover:bg-emerald-50"
                    @click="activateUser(menuUser); closeMenu()"
                  >Activate User</button>
                  <button
                    v-if="!menuUser.isAdmin && !menuUser.banned && !isSuspended(menuUser)"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-orange-700 hover:bg-orange-50"
                    @click="openSuspendModal(menuUser); closeMenu()"
                  >Suspend user</button>
                  <button
                    v-if="!menuUser.isAdmin && !menuUser.banned && isSuspended(menuUser)"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-emerald-700 hover:bg-emerald-50"
                    @click="openActionModal(menuUser, 'UNSUSPEND'); closeMenu()"
                  >Remove suspension</button>
                  <button
                    v-if="!menuUser.isAdmin && menuUser.active"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-rose-700 hover:bg-rose-50"
                    @click="openDissolveModal(menuUser); closeMenu()"
                  >Dissolve User</button>
                  <button
                    v-if="!menuUser.banned && menuUser.active"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-purple-700 hover:bg-purple-50"
                    @click="openTransferModal(menuUser); closeMenu()"
                  >Transfer</button>
                  <button
                    v-if="isFullAdmin && !menuUser.isAdmin"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-blue-700 font-semibold hover:bg-blue-50"
                    @click="openSubAdminModal(menuUser); closeMenu()"
                  >Make sub-admin…</button>
                  <button
                    v-if="isFullAdmin && menuUser.isAdmin && menuUser.adminRestricted"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-blue-700 font-semibold hover:bg-blue-50"
                    @click="openSubAdminModal(menuUser); closeMenu()"
                  >Edit sub-admin access…</button>
                  <button
                    v-if="isSuperAdmin && menuUser.isAdmin && !menuUser.adminRestricted && menuUser.discordId !== superAdminId"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-blue-700 hover:bg-blue-50"
                    @click="openSubAdminModal(menuUser); closeMenu()"
                  >Convert to sub-admin…</button>
                  <button
                    v-if="isSuperAdmin && !menuUser.isAdmin"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-blue-700 hover:bg-blue-50"
                    @click="makeAdmin(menuUser); closeMenu()"
                  >Make Admin (full)</button>
                  <button
                    v-if="isSuperAdmin && menuUser.isAdmin && menuUser.adminRestricted"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-blue-700 hover:bg-blue-50"
                    @click="makeAdmin(menuUser); closeMenu()"
                  >Promote to full Admin</button>
                  <button
                    v-if="isSuperAdmin && menuUser.isAdmin && menuUser.discordId !== superAdminId"
                    class="w-full text-left px-4 py-2.5 text-sm sm:px-2 sm:py-1 sm:text-[11px] text-amber-700 hover:bg-amber-50"
                    @click="removeAdmin(menuUser); closeMenu()"
                  >Remove Admin</button>
    </div>

    <!-- Ban/Unban/Remove-suspension modal (reason only — Suspend itself has its own modal below, since it also needs a duration) -->
    <div v-if="showActionModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeBanModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">{{ ACTION_LABELS[actionType].title }} {{ actionTarget?.username || actionTarget?.discordTag || 'user' }}</h3>
        <p class="mt-2 text-sm text-gray-600">Please provide a reason (min 10 characters). This will be stored and shown in Account History.</p>

        <textarea
          v-model="actionReason"
          rows="4"
          class="mt-3 w-full border rounded-md px-3 py-2 text-sm"
          :placeholder="`Reason for ${ACTION_LABELS[actionType].title.toLowerCase()}...`"
        ></textarea>

        <div class="mt-3 text-xs text-gray-500">{{ reasonChars }}/10 characters</div>

        <div v-if="actionError" class="mt-2 text-sm text-red-600">{{ actionError }}</div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeBanModal" :disabled="working">Cancel</button>
          <button
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="canConfirm ? ACTION_LABELS[actionType].confirmClass : 'bg-gray-300 cursor-not-allowed'"
            :disabled="!canConfirm || working"
            @click="confirmAction"
          >
            {{ working ? ACTION_LABELS[actionType].working : 'Confirm' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Suspend modal (duration + reason) -->
    <div v-if="showSuspendModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeSuspendModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Suspend {{ suspendTarget?.username || suspendTarget?.discordTag || 'user' }}</h3>
        <p class="mt-2 text-sm text-gray-600">
          Blocks login and play for the chosen duration. This does <strong>not</strong> remove them from Discord —
          use "Ban user" for that.
        </p>

        <div class="mt-3">
          <label class="block text-xs font-medium mb-1">Duration</label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="preset in SUSPEND_PRESETS" :key="preset.hours"
              type="button"
              class="px-2 py-1 text-[11px] rounded-md border"
              :class="suspendDurationHours === preset.hours ? 'bg-orange-600 text-white border-orange-600' : 'hover:bg-gray-50'"
              @click="suspendDurationHours = preset.hours"
            >{{ preset.label }}</button>
          </div>
          <div class="mt-2 flex items-center gap-2">
            <label class="text-xs text-gray-600">Custom (hours):</label>
            <input
              v-model.number="suspendDurationHours" type="number" min="1" max="8760" step="1"
              class="w-24 border rounded-md px-2 py-1 text-sm"
            />
          </div>
          <p class="mt-1 text-[11px] text-gray-500">Until: {{ suspendUntilPreview }}</p>
        </div>

        <textarea
          v-model="suspendReason"
          rows="3"
          class="mt-3 w-full border rounded-md px-3 py-2 text-sm"
          placeholder="Reason for suspension..."
        ></textarea>

        <div class="mt-2 text-xs text-gray-500">{{ suspendReasonChars }}/10 characters</div>

        <div v-if="suspendError" class="mt-2 text-sm text-red-600">{{ suspendError }}</div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeSuspendModal" :disabled="suspending">Cancel</button>
          <button
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="canConfirmSuspend ? 'bg-orange-600 hover:bg-orange-700' : 'bg-orange-300 cursor-not-allowed'"
            :disabled="!canConfirmSuspend || suspending"
            @click="confirmSuspend"
          >
            {{ suspending ? 'Suspending…' : 'Confirm' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Account History modal -->
    <div v-if="showNotesModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeNotesModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-xl rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Account History — {{ notesTarget?.username || notesTarget?.discordTag || 'user' }}</h3>
        <div class="mt-3 max-h-[55dvh] sm:max-h-80 overflow-auto divide-y">
          <div v-if="notesLoading" class="text-sm text-gray-500 py-3">Loading…</div>
          <div v-else-if="notesError" class="text-sm text-red-600 py-3">{{ notesError }}</div>
          <div v-else-if="!banNotes.length" class="text-sm text-gray-500 py-3">No history yet.</div>
          <div v-for="n in banNotes" :key="n.id" class="py-2">
            <div class="text-sm">
              <span :class="noteTone(n.action)" class="font-medium">{{ n.action }}</span>
              by <span class="font-medium">{{ n.admin?.name || 'Unknown' }}</span>
              <span class="text-gray-500">• {{ formatDate(n.createdAt) }}</span>
            </div>
            <div class="mt-1 text-sm text-gray-700 whitespace-pre-wrap">{{ n.reason }}</div>
          </div>
        </div>
        <div class="mt-4 flex items-center justify-end">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeNotesModal">Close</button>
        </div>
      </div>
    </div>

    <!-- Locked Points modal -->
    <div v-if="showLockedModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeLockedModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-xl rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Locked Points — {{ lockedTarget?.username || lockedTarget?.discordTag || 'user' }}</h3>
        <div class="mt-3">
          <div class="text-sm text-gray-600">Total locked</div>
          <div class="text-2xl font-semibold tabular-nums">{{ lockedSummary.totalLocked }}</div>
          <div class="mt-2 flex flex-wrap gap-2 text-xs">
            <span class="px-2 py-1 rounded bg-gray-100 text-gray-700">Auctions: {{ lockedSummary.byType.AUCTION }}</span>
            <span class="px-2 py-1 rounded bg-gray-100 text-gray-700">Trades: {{ lockedSummary.byType.TRADE }}</span>
          </div>
        </div>

        <div class="mt-4 max-h-[50dvh] sm:max-h-80 overflow-auto divide-y">
          <div v-if="lockedLoading" class="text-sm text-gray-500 py-3">Loading…</div>
          <div v-else-if="lockedError" class="text-sm text-red-600 py-3">{{ lockedError }}</div>
          <div v-else-if="!lockedSummary.locks.length" class="text-sm text-gray-500 py-3">No active locks.</div>
          <div v-else v-for="lock in lockedSummary.locks" :key="lock.id" class="py-2 text-sm">
            <div class="flex items-center justify-between">
              <div class="font-medium">{{ lock.contextType }}</div>
              <div class="tabular-nums">{{ lock.amount }}</div>
            </div>
            <div class="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <div class="min-w-0 break-words">
                {{ lock.reason }} • {{ lock.contextId }} • {{ formatDate(lock.createdAt) }}
              </div>
              <button
                class="px-2 py-1 text-xs border rounded-md text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                :disabled="unlockWorking === lock.id"
                @click="unlockLock(lock)"
              >
                {{ unlockWorking === lock.id ? 'Unlocking…' : 'Unlock' }}
              </button>
            </div>
          </div>
        </div>

        <div class="mt-4 flex items-center justify-end">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeLockedModal()">Close</button>
        </div>
      </div>
    </div>

    <!-- Additional cZones modal -->
    <div v-if="showAdditionalZonesModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeAdditionalZonesModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Additional cZones — {{ additionalZonesTarget?.username || additionalZonesTarget?.discordTag || 'user' }}</h3>
        <p class="mt-2 text-sm text-gray-600">Set how many extra cZones this user can have.</p>

        <div class="mt-4">
          <label class="block text-sm font-medium text-gray-700">Additional cZones</label>
          <input
            v-model.number="additionalZonesValue"
            type="number"
            min="0"
            class="mt-2 w-full border rounded-md px-3 py-2 text-sm"
          />
        </div>

        <div v-if="additionalZonesError" class="mt-2 text-sm text-red-600">{{ additionalZonesError }}</div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeAdditionalZonesModal()" :disabled="additionalZonesWorking">Cancel</button>
          <button
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="additionalZonesCanSave ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-300 cursor-not-allowed'"
            :disabled="!additionalZonesCanSave || additionalZonesWorking"
            @click="saveAdditionalZones"
          >
            {{ additionalZonesWorking ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Reset Pack Limit modal -->
    <div v-if="showResetPackLimitModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeResetPackLimitModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Reset Pack Limit — {{ resetPackLimitTarget?.username || resetPackLimitTarget?.discordTag || 'user' }}</h3>
        <p class="mt-2 text-sm text-gray-600">Pick a pack to let this user buy up to its daily limit again today.</p>

        <div class="mt-4">
          <label class="block text-sm font-medium text-gray-700">Pack</label>
          <select v-model="resetPackLimitPackId" class="mt-2 w-full border rounded-md px-3 py-2 text-sm">
            <option value="" disabled>{{ resetPackLimitPacksLoading ? 'Loading packs…' : 'Select a pack' }}</option>
            <option v-for="p in resetPackLimitPacks" :key="p.id" :value="p.id">
              {{ p.name }} (limit {{ p.dailyPurchaseLimit }}/day)
            </option>
          </select>
          <p v-if="!resetPackLimitPacksLoading && !resetPackLimitPacks.length" class="mt-1 text-xs text-gray-500">
            No packs currently have a daily purchase limit configured.
          </p>
        </div>

        <div v-if="resetPackLimitSuccess" class="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-700">
          Pack limit reset — this user can buy up to the daily limit again.
        </div>
        <div v-if="resetPackLimitError" class="mt-2 text-sm text-red-600">{{ resetPackLimitError }}</div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeResetPackLimitModal()" :disabled="resetPackLimitWorking">Close</button>
          <button
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="resetPackLimitCanSave ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-300 cursor-not-allowed'"
            :disabled="!resetPackLimitCanSave || resetPackLimitWorking"
            @click="saveResetPackLimit"
          >
            {{ resetPackLimitWorking ? 'Resetting…' : 'Reset' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Update Username modal -->
    <div v-if="showUpdateUsernameModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeUpdateUsernameModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Update Username — {{ updateUsernameTarget?.username || updateUsernameTarget?.discordTag || 'user' }}</h3>
        <p class="mt-2 text-sm text-gray-600">
          Enter a new username. Must be 3 words each starting with a capital letter with no spaces (e.g. <span class="font-mono">AwesomeAlienAce</span>).
        </p>

        <div class="mt-4">
          <label class="block text-sm font-medium text-gray-700">New Username</label>
          <input
            v-model="updateUsernameValue"
            type="text"
            placeholder="e.g. AwesomeAlienAce"
            class="mt-2 w-full border rounded-md px-3 py-2 text-sm"
            @keydown.enter="saveUpdateUsername"
          />
          <p v-if="updateUsernameValue && !isUsernameFormatValid" class="mt-1 text-xs text-red-600">
            Must be 3 words each starting with a capital letter, no spaces (e.g. AwesomeAlienAce).
          </p>
        </div>

        <div v-if="updateUsernameError" class="mt-2 text-sm text-red-600">{{ updateUsernameError }}</div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeUpdateUsernameModal()" :disabled="updateUsernameWorking">Cancel</button>
          <button
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="updateUsernameCanSave ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-300 cursor-not-allowed'"
            :disabled="!updateUsernameCanSave || updateUsernameWorking"
            @click="saveUpdateUsername"
          >
            {{ updateUsernameWorking ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Update cMoon modal -->
    <div v-if="showUpdateCMoonModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeUpdateCMoonModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Update cMoon — {{ updateCMoonTarget?.username || updateCMoonTarget?.discordTag || 'user' }}</h3>
        <p class="mt-2 text-sm text-gray-600">Select which cMoon this user should belong to.</p>

        <div class="mt-4">
          <div v-if="updateCMoonLoading" class="text-sm text-gray-500 py-3">Loading…</div>
          <div v-else class="space-y-2">
            <label class="block text-sm font-medium text-gray-700">cMoon</label>
            <select v-model="updateCMoonValue" class="mt-2 w-full border rounded-md px-3 py-2 text-sm">
              <option :value="null">— No cMoon —</option>
              <option v-for="c in cmoonOptions" :key="c.id" :value="c.id">{{ c.name }} ({{ c.memberCount }} members){{ c.joinLocked ? ' — Locked' : '' }}</option>
            </select>
          </div>
        </div>

        <div v-if="updateCMoonError" class="mt-2 text-sm text-red-600">{{ updateCMoonError }}</div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeUpdateCMoonModal()" :disabled="updateCMoonWorking">Cancel</button>
          <button
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="updateCMoonCanSave ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-300 cursor-not-allowed'"
            :disabled="!updateCMoonCanSave || updateCMoonWorking"
            @click="saveUpdateCMoon"
          >
            {{ updateCMoonWorking ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Dissolve User modal -->
    <div v-if="showDissolveModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="!dissolveWorking && closeDissolveModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg p-4 sm:p-5 max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
        <h3 class="text-lg font-semibold">Dissolve {{ dissolveTarget?.username || dissolveTarget?.discordTag || 'user' }}</h3>

        <div v-if="dissolvePhase === 'confirm'" class="mt-2 text-sm text-gray-700 space-y-2">
          <p>
            Confirming will make this user Inactive, transfer all of their points to
            <strong>{{ official?.username || '—' }}</strong>, and reassign their cToons to
            <strong>{{ official?.username || '—' }}</strong>.
            Their cToons will be queued for scheduled auction release based on the settings below.
          </p>
          <p class="text-xs text-gray-500">Large accounts are processed in the background — you'll see progress here.</p>

          <div class="mt-3 border-t pt-3 space-y-3">
            <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide">Release Schedule</p>

            <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <label class="sm:w-36 text-xs text-gray-600 shrink-0">Start date (CST)</label>
              <input v-model="dissolveSchedule.startAtLocal" type="datetime-local"
                     class="w-full sm:flex-1 text-xs border rounded px-2 py-1" />
            </div>

            <div class="rounded border border-purple-100 bg-purple-50 p-2 space-y-1.5">
              <p class="text-xs font-medium text-purple-700">
                Featured
                <span class="ml-1 font-normal text-purple-500">
                  ({{ dissolveCategoryCounts ? dissolveCategoryCounts.featured : '…' }} cToons)
                </span>
              </p>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label class="sm:w-36 text-xs text-gray-600 shrink-0">Cadence (days)</label>
                <input v-model.number="dissolveSchedule.featuredCadenceDays" type="number" min="1"
                       class="w-full sm:w-24 text-xs border rounded px-2 py-1" />
              </div>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label class="sm:w-36 text-xs text-gray-600 shrink-0">Per cadence</label>
                <input v-model.number="dissolveSchedule.featuredPerCadence" type="number" min="1"
                       class="w-full sm:w-24 text-xs border rounded px-2 py-1" />
              </div>
            </div>

            <div class="rounded border border-gray-200 bg-gray-50 p-2 space-y-1.5">
              <p class="text-xs font-medium text-gray-700">
                Other
                <span class="ml-1 font-normal text-gray-500">
                  ({{ dissolveCategoryCounts ? dissolveCategoryCounts.other : '…' }} cToons)
                </span>
              </p>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label class="sm:w-36 text-xs text-gray-600 shrink-0">Cadence (days)</label>
                <input v-model.number="dissolveSchedule.otherCadenceDays" type="number" min="1"
                       class="w-full sm:w-24 text-xs border rounded px-2 py-1" />
              </div>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label class="sm:w-36 text-xs text-gray-600 shrink-0">Per cadence</label>
                <input v-model.number="dissolveSchedule.otherPerCadence" type="number" min="1"
                       class="w-full sm:w-24 text-xs border rounded px-2 py-1" />
              </div>
            </div>
          </div>
        </div>

        <div v-if="dissolvePhase === 'working'" class="mt-3 space-y-2">
          <p class="text-sm text-gray-600">{{ dissolveStep || 'Processing…' }}</p>
          <div class="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
            <div
              class="h-3 rounded-full bg-rose-500 transition-all duration-500"
              :style="{ width: dissolvePct + '%' }"
            ></div>
          </div>
          <p class="text-xs text-gray-400 text-right">{{ dissolvePct }}%</p>
        </div>

        <div v-if="dissolvePhase === 'done'" class="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 space-y-1">
          <p class="font-medium">Account dissolved successfully</p>
          <ul v-if="dissolveSummary" class="text-xs space-y-0.5 mt-1">
            <li>Points transferred: {{ dissolveSummary.pointsTransferred }}</li>
            <li>cToons transferred: {{ dissolveSummary.ctoonsTransferred }}</li>
            <li>cToons queued for auction: {{ dissolveSummary.ctoonsQueued }}</li>
            <li>Bids removed: {{ dissolveSummary.bidsDeleted }}</li>
            <li>Trade offers withdrawn: {{ dissolveSummary.tradeOffersWithdrawn }}</li>
            <li>Trade offers rejected: {{ dissolveSummary.tradeOffersRejected }}</li>
          </ul>
          <p class="text-xs mt-2">
            <NuxtLink to="/admin/dissolveQueue" class="underline font-medium text-emerald-800">View Dissolve Queue →</NuxtLink>
          </p>
        </div>

        <div v-if="dissolveError" class="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 space-y-1">
          <p class="font-medium">Dissolve failed</p>
          <p>{{ dissolveError }}</p>
          <p class="text-xs text-red-500 select-all">User ID: {{ dissolveTarget?.id }}</p>
        </div>

        <div class="mt-4 flex items-center justify-end gap-2 [&>button]:flex-1 sm:[&>button]:flex-none sticky bottom-0 bg-white pt-3 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:static sm:pt-0 sm:pb-0">
          <button
            v-if="dissolvePhase !== 'working'"
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md"
            @click="closeDissolveModal"
          >{{ dissolvePhase === 'done' ? 'Close' : 'Cancel' }}</button>
          <button
            v-if="dissolvePhase === 'confirm'"
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300"
            :disabled="dissolveWorking || !dissolveTarget"
            @click="confirmDissolve"
          >Confirm</button>
        </div>
      </div>
    </div>

    <!-- Send Welcome Email modal -->
    <div v-if="showWelcomeModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="!welcomeSending && closeWelcomeModal()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-lg rounded-t-2xl sm:rounded-lg shadow-lg flex flex-col max-h-[92dvh]">
        <div class="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b flex-shrink-0">
          <div class="min-w-0">
            <h3 class="text-lg font-semibold truncate">Send Welcome Email — {{ welcomeTarget?.username || welcomeTarget?.discordTag || 'user' }}</h3>
            <p class="text-xs text-gray-500 mt-0.5">Pick the code to include in the email.</p>
          </div>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" :disabled="welcomeSending" @click="closeWelcomeModal()">✕</button>
        </div>

        <div class="overflow-y-auto overscroll-contain flex-1 px-4 py-3 sm:px-5 sm:py-4">
          <div v-if="welcomeBlockedReason" class="mb-3 p-2 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
            This account is {{ welcomeBlockedReason }}, so a welcome email can't be sent.
          </div>
          <div v-if="welcomeTarget && !welcomeTarget.hasEmail" class="mb-3 p-2 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
            This user has no email address on file, so a welcome email can't be sent.
          </div>
          <div v-if="welcomePreviousCount" class="mb-3 p-2 rounded-md bg-amber-50 border border-amber-200 text-sm text-amber-800">
            A welcome email was already sent to this user {{ welcomePreviousCount === 1 ? 'once' : `${welcomePreviousCount} times` }}<template v-if="welcomeLastSentAt"> (last on {{ formatDate(welcomeLastSentAt) }})</template>.
          </div>

          <div v-if="welcomeLoading" class="text-sm text-gray-500 py-3">Loading codes…</div>
          <template v-else>
            <input
              v-model="welcomeSearch"
              type="text"
              placeholder="Search codes"
              class="w-full border rounded-md px-3 py-2 text-sm mb-2"
            />
            <div v-if="!welcomeCodesFiltered.length" class="text-sm text-gray-500 py-3 text-center">
              {{ welcomeCodes.length ? 'No codes match your search.' : 'No redeemable codes available.' }}
            </div>
            <ul v-else class="space-y-1.5" role="radiogroup" aria-label="Code to send">
              <li v-for="c in welcomeCodesFiltered" :key="c.id">
                <label
                  class="flex items-start gap-2 border rounded-md px-3 py-2 text-sm"
                  :class="[
                    c.alreadyRedeemed ? 'opacity-50 cursor-not-allowed bg-gray-50' : 'cursor-pointer hover:bg-gray-50',
                    welcomeCodeId === c.id ? 'border-blue-500 bg-blue-50' : ''
                  ]"
                >
                  <input v-model="welcomeCodeId" type="radio" name="welcome-code" :value="c.id" :disabled="c.alreadyRedeemed" class="mt-1" />
                  <span class="min-w-0">
                    <span class="font-mono font-semibold break-all">{{ c.code }}</span>
                    <span class="block text-[11px] text-gray-500">
                      {{ c.claimed }} / {{ c.maxClaims }} redeemed
                      <template v-if="c.expiresAt"> • expires {{ formatDate(c.expiresAt) }}</template>
                      <template v-else> • no expiry</template>
                      <template v-if="c.notStarted"> • starts {{ formatDate(c.startsAt) }}</template>
                      <template v-if="c.alreadyRedeemed"> • already redeemed by this user</template>
                    </span>
                  </span>
                </label>
              </li>
            </ul>
          </template>

          <div v-if="welcomeError" class="mt-3 text-sm text-red-600">{{ welcomeError }}</div>
          <div v-if="welcomeSuccess" class="mt-3 text-sm text-green-700">{{ welcomeSuccess }}</div>
        </div>

        <div class="flex items-center justify-end gap-2 px-4 py-3 sm:px-5 border-t flex-shrink-0 [&>button]:flex-1 sm:[&>button]:flex-none pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" :disabled="welcomeSending" @click="closeWelcomeModal()">{{ welcomeSuccess ? 'Close' : 'Cancel' }}</button>
          <button
            v-if="!welcomeSuccess"
            class="px-4 py-2 sm:px-3 sm:py-1 text-sm rounded-md text-white"
            :class="welcomeCanSend ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-300 cursor-not-allowed'"
            :disabled="!welcomeCanSend"
            @click="sendWelcomeEmail"
          >{{ welcomeSending ? 'Sending…' : 'Send Email' }}</button>
        </div>
      </div>
    </div>

    <!-- Welcome Email Stats modal -->
    <div v-if="showWelcomeStatsModal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="closeWelcomeStats()"></div>
      <div class="relative bg-white w-full sm:w-[92%] max-w-2xl rounded-t-2xl sm:rounded-lg shadow-lg flex flex-col max-h-[92dvh]">
        <div class="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b flex-shrink-0">
          <div>
            <h3 class="text-lg font-semibold">Welcome Email Stats</h3>
            <p class="text-xs text-gray-500 mt-0.5">Opened = followed the link in the email. Redeemed = redeemed the code after it was sent.</p>
          </div>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeWelcomeStats()">✕</button>
        </div>

        <div class="overflow-y-auto overscroll-contain flex-1 px-4 py-3 sm:px-5 sm:py-4">
          <div v-if="welcomeStatsLoading" class="text-sm text-gray-500 py-3">Loading…</div>
          <div v-else-if="welcomeStatsError" class="text-sm text-red-600">{{ welcomeStatsError }}</div>
          <template v-else-if="welcomeStats">
            <div class="grid grid-cols-3 gap-2">
              <div class="p-3 bg-gray-50 border rounded-md text-center">
                <div class="text-2xl font-semibold tabular-nums">{{ welcomeStats.sent }}</div>
                <div class="text-[11px] text-gray-500">Emails sent</div>
              </div>
              <div class="p-3 bg-blue-50 border border-blue-200 rounded-md text-center">
                <div class="text-2xl font-semibold tabular-nums">{{ welcomeStats.opened }}</div>
                <div class="text-[11px] text-gray-500">Opened link</div>
              </div>
              <div class="p-3 bg-green-50 border border-green-200 rounded-md text-center">
                <div class="text-2xl font-semibold tabular-nums">{{ welcomeStats.redeemed }}</div>
                <div class="text-[11px] text-gray-500">Redeemed code</div>
              </div>
            </div>

            <h4 class="mt-4 mb-2 text-sm font-semibold">Recently sent</h4>
            <div v-if="!welcomeStats.recent.length" class="text-sm text-gray-500 py-3 text-center">No welcome emails have been sent yet.</div>
            <ul v-else class="divide-y border rounded-md">
              <li v-for="r in welcomeStats.recent" :key="r.id" class="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div class="min-w-0">
                  <div class="font-medium truncate">{{ r.username }}</div>
                  <div class="text-[11px] text-gray-500 truncate">{{ formatDate(r.sentAt) }} • <span class="font-mono">{{ r.code }}</span></div>
                </div>
                <span class="shrink-0 px-2 py-0.5 rounded text-[11px] font-medium" :class="welcomeStatusClass(r.status)">{{ r.status }}</span>
              </li>
            </ul>
          </template>
        </div>

        <div class="flex items-center justify-end px-4 py-3 sm:px-5 border-t flex-shrink-0 [&>button]:flex-1 sm:[&>button]:flex-none pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button class="px-4 py-2 sm:px-3 sm:py-1 text-sm border rounded-md" @click="closeWelcomeStats()">Close</button>
        </div>
      </div>
    </div>

    <!-- Transfer User modal -->
    <!-- Make / edit sub-admin access -->
    <AdminSubAdminModal
      v-if="subAdminTarget"
      :user="subAdminTarget"
      :sub-admins="subAdmins"
      @close="subAdminTarget = null"
      @saved="onSubAdminSaved"
    />

    <AdminTransferModal
      :show="showTransferModal"
      :source-user="transferTarget"
      @close="closeTransferModal"
      @completed="onTransferCompleted"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()
function viewCollection(u) {
  if (!u?.username) return
  router.push({ path: '/admin/manageCollection', query: { username: u.username } })
}
import AdminTransferModal from '@/components/newsite/AdminTransferModal.vue'
import AdminSubAdminModal from '@/components/newsite/AdminSubAdminModal.vue'

const users    = ref([])
const official = ref(null)
const meData   = ref(null)
const stats    = ref(null)
const filter   = ref(typeof route.query.username === 'string' ? route.query.username : '')

const superAdminId = '732319322093125695'
const isSuperAdmin = computed(() => meData.value?.discordId === superAdminId)
// Only full admins (not sub-admins) may create or edit sub-admins; the server enforces it too.
const isFullAdmin = computed(() => Boolean(meData.value?.isAdmin && meData.value?.adminScope?.full))
const subAdmins = computed(() => users.value.filter(u => u.isAdmin && u.adminRestricted))
const subAdminTarget = ref(null)
function openSubAdminModal(u) { subAdminTarget.value = u }
function onSubAdminSaved(res) {
  const idx = users.value.findIndex(x => x.id === res.id)
  if (idx !== -1) {
    users.value[idx] = {
      ...users.value[idx],
      isAdmin: res.isAdmin,
      adminRestricted: res.adminRestricted,
      adminPermissions: res.adminPermissions
    }
  }
  subAdminTarget.value = null
}

onMounted(async () => {
  try {
    const [usersRes, officialRes, meRes, statsRes] = await Promise.all([
      $fetch('/api/admin/users'),
      $fetch('/api/admin/official').catch(() => null),
      $fetch('/api/auth/me').catch(() => null),
      $fetch('/api/admin/users/stats').catch(() => null),
    ])
    users.value    = Array.isArray(usersRes) ? usersRes : []
    official.value = officialRes
    meData.value   = meRes
    stats.value    = statsRes
  } catch (e) {
    console.error('AdminManageUsers: failed to load', e)
  }
})

const statusFilter      = ref('all')
const onlyGuild         = ref(false)
const onlyWarned        = ref(false)
const onlySurveyDone    = ref(false)
const onlySurveyNotDone = ref(false)
const onlyVpn           = ref(false)

const sortField = ref('lastActivity')
const sortDir = ref('desc')
function toggleSort() { sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc' }

const filteredSorted = computed(() => {
  const q = filter.value.toLowerCase().trim()

  const candidate = users.value.filter(u => {
    const matchQ = !q || (u.username?.toLowerCase().includes(q) || u.discordTag?.toLowerCase().includes(q))
    const matchGuild = !onlyGuild.value || !!u.inGuild
    const warned = !!(u.warning180 || u.warning210 || u.warning240)
    const matchWarned = !onlyWarned.value || warned
    const matchSurveyDone    = !onlySurveyDone.value    || !!u.surveyComplete
    const matchSurveyNotDone = !onlySurveyNotDone.value || !u.surveyComplete
    const matchVpn           = !onlyVpn.value           || !!u.vpnDetected

    const statusOk =
      statusFilter.value === 'all' ||
      (statusFilter.value === 'active' && !!u.active) ||
      (statusFilter.value === 'inactive' && !u.active)

    return matchQ && matchGuild && matchWarned && matchSurveyDone && matchSurveyNotDone && matchVpn && statusOk
  })

  const toTs = (d) => d ? new Date(d).getTime() : -Infinity
  const dir = sortDir.value === 'desc' ? -1 : 1

  return candidate.sort((a,b) => {
    const field = sortField.value
    const ta = toTs(a[field])
    const tb = toTs(b[field])
    const na = Number.isFinite(ta), nb = Number.isFinite(tb)
    if (!na && !nb) return 0
    if (!na) return 1
    if (!nb) return -1
    return (ta - tb) * dir
  })
})

const page = ref(1)
const pageSize = 100

const totalPages = computed(() => Math.max(1, Math.ceil(filteredSorted.value.length / pageSize)))
const showingRange = computed(() => {
  if (!filteredSorted.value.length) return '0-0 of 0'
  const start = (page.value - 1) * pageSize + 1
  const end = Math.min(page.value * pageSize, filteredSorted.value.length)
  return `${start}-${end} of ${filteredSorted.value.length}`
})
const pagedUsers = computed(() => {
  const start = (page.value - 1) * pageSize
  return filteredSorted.value.slice(start, start + pageSize)
})

const chip = (on) =>
  [
    'px-2 py-0.5 text-[11px] rounded-md border',
    on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300'
  ].join(' ')

function toggle(key) {
  if (key === 'onlyGuild')         onlyGuild.value         = !onlyGuild.value
  if (key === 'onlyWarned')        onlyWarned.value        = !onlyWarned.value
  if (key === 'onlySurveyDone')    onlySurveyDone.value    = !onlySurveyDone.value
  if (key === 'onlySurveyNotDone') onlySurveyNotDone.value = !onlySurveyNotDone.value
  if (key === 'onlyVpn')           onlyVpn.value           = !onlyVpn.value
}
function resetFilters() {
  filter.value            = ''
  statusFilter.value      = 'all'
  onlyGuild.value         = false
  onlyWarned.value        = false
  onlySurveyDone.value    = false
  onlySurveyNotDone.value = false
  onlyVpn.value           = false
  sortField.value         = 'lastActivity'
  sortDir.value           = 'desc'
}

function nextPage() {
  if (page.value >= totalPages.value) return
  page.value += 1
}

function prevPage() {
  if (page.value <= 1) return
  page.value -= 1
}

watch([filter, statusFilter, onlyGuild, onlyWarned, onlySurveyDone, onlySurveyNotDone, onlyVpn, sortField, sortDir], () => {
  page.value = 1
})

const formatDate = dt => {
  if (!dt) return '—'
  return new Date(dt).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  })
}
const rel = dt => {
  if (!dt) return 'no data'
  const ms = Date.now() - new Date(dt).getTime()
  const d = Math.floor(ms / 86400000)
  if (d < 1) return 'today'
  if (d === 1) return '1 day ago'
  if (d < 30) return `${d} days ago`
  const m = Math.floor(d / 30)
  return m === 1 ? '1 mo ago' : `${m} mos ago`
}

const badgeClass = (ok) =>
  [
    'px-1.5 py-0 rounded text-[10px] font-medium',
    ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
  ].join(' ')

const warnClass = (on, tone = 'amber') => {
  const onCls = tone === 'red'
    ? 'bg-red-100 text-red-800 border-red-200'
    : 'bg-amber-100 text-amber-800 border-amber-200'
  return [
    'px-1.5 py-0 rounded text-[10px] border',
    on ? onCls : 'bg-gray-100 text-gray-700 border-gray-300'
  ].join(' ')
}

const surveyBadgeClass = (done) =>
  [
    'px-1.5 py-0 rounded text-[10px] border',
    done
      ? 'bg-green-100 text-green-800 border-green-200'
      : 'bg-gray-100 text-gray-500 border-gray-300',
  ].join(' ')

const noteTone = (action) => {
  if (action === 'BAN') return 'text-red-700'
  if (action === 'UNBAN') return 'text-emerald-700'
  if (action === 'DISSOLVE') return 'text-rose-700'
  if (action === 'SUSPEND') return 'text-orange-700'
  if (action === 'UNSUSPEND') return 'text-emerald-700'
  return 'text-gray-700'
}

function isSuspended(u) {
  return !!u.suspendedUntil && new Date(u.suspendedUntil) > new Date()
}

// Ban/Unban/Unsuspend modal state + actions — all three are just "pick a target, give a reason,
// POST it". Suspend itself also needs a duration, so it gets its own modal+state below instead.
const ACTION_LABELS = {
  BAN:       { title: 'Ban',               path: 'ban',       working: 'Banning…',     confirmClass: 'bg-red-600 hover:bg-red-700' },
  UNBAN:     { title: 'Unban',             path: 'unban',     working: 'Unbanning…',   confirmClass: 'bg-emerald-600 hover:bg-emerald-700' },
  UNSUSPEND: { title: 'Remove suspension for', path: 'unsuspend', working: 'Removing…', confirmClass: 'bg-emerald-600 hover:bg-emerald-700' },
}

const showActionModal = ref(false)
const actionTarget = ref(null)
const actionType   = ref('BAN')
const actionReason = ref('')
const actionError  = ref('')
const working      = ref(false)

const reasonChars = computed(() => actionReason.value.trim().length)
const canConfirm  = computed(() => reasonChars.value >= 10 && !!actionTarget.value)

function openActionModal(u, type = 'BAN') {
  actionTarget.value = u
  actionType.value   = type
  actionReason.value = ''
  actionError.value  = ''
  showActionModal.value = true
}
function closeBanModal() {
  showActionModal.value = false
  actionTarget.value = null
  actionReason.value = ''
  actionError.value  = ''
  working.value      = false
}
async function confirmAction() {
  if (!canConfirm.value || !actionTarget.value) return
  working.value = true
  actionError.value = ''
  try {
    const { path } = ACTION_LABELS[actionType.value]
    await $fetch(`/api/admin/users/${actionTarget.value.id}/${path}`, {
      method: 'POST',
      body: { reason: actionReason.value }
    })
    const idx = users.value.findIndex(x => x.id === actionTarget.value.id)
    if (idx !== -1) {
      const next =
        actionType.value === 'BAN'       ? { active: false, banned: true } :
        actionType.value === 'UNBAN'     ? { active: true, banned: false } :
        /* UNSUSPEND */                    { suspendedUntil: null, suspendedReason: null }
      users.value[idx] = { ...users.value[idx], ...next }
    }
    closeBanModal()
  } catch (e) {
    actionError.value = e?.data?.statusMessage || e?.message || `Failed to ${ACTION_LABELS[actionType.value].title.toLowerCase()} user.`
  } finally {
    working.value = false
  }
}

// Suspend modal state + actions
const SUSPEND_PRESETS = [
  { label: '1 day',  hours: 24 },
  { label: '3 days', hours: 24 * 3 },
  { label: '7 days', hours: 24 * 7 },
  { label: '14 days', hours: 24 * 14 },
  { label: '30 days', hours: 24 * 30 },
]

const showSuspendModal     = ref(false)
const suspendTarget        = ref(null)
const suspendReason        = ref('')
const suspendDurationHours = ref(24 * 7)
const suspendError         = ref('')
const suspending           = ref(false)

const suspendReasonChars = computed(() => suspendReason.value.trim().length)
const canConfirmSuspend  = computed(() => {
  const hours = Number(suspendDurationHours.value)
  return suspendReasonChars.value >= 10 && !!suspendTarget.value &&
    Number.isFinite(hours) && hours >= 1 && hours <= 8760
})
const suspendUntilPreview = computed(() => {
  const hours = Number(suspendDurationHours.value)
  if (!Number.isFinite(hours) || hours <= 0) return '—'
  return formatDate(new Date(Date.now() + hours * 60 * 60 * 1000))
})

function openSuspendModal(u) {
  suspendTarget.value = u
  suspendReason.value = ''
  suspendDurationHours.value = 24 * 7
  suspendError.value = ''
  showSuspendModal.value = true
}
function closeSuspendModal() {
  showSuspendModal.value = false
  suspendTarget.value = null
  suspendReason.value = ''
  suspendError.value = ''
  suspending.value = false
}
async function confirmSuspend() {
  if (!canConfirmSuspend.value || !suspendTarget.value) return
  suspending.value = true
  suspendError.value = ''
  try {
    const res = await $fetch(`/api/admin/users/${suspendTarget.value.id}/suspend`, {
      method: 'POST',
      body: { reason: suspendReason.value, durationHours: Number(suspendDurationHours.value) }
    })
    const idx = users.value.findIndex(x => x.id === suspendTarget.value.id)
    if (idx !== -1) {
      users.value[idx] = { ...users.value[idx], suspendedUntil: res.suspendedUntil, suspendedReason: suspendReason.value }
    }
    closeSuspendModal()
  } catch (e) {
    suspendError.value = e?.data?.statusMessage || e?.message || 'Failed to suspend user.'
  } finally {
    suspending.value = false
  }
}

// Ban Notes state
const showNotesModal = ref(false)
const notesTarget    = ref(null)
const banNotes       = ref([])
const notesError     = ref('')
const notesLoading   = ref(false)

function closeNotesModal () {
  showNotesModal.value = false
  notesTarget.value = null
  banNotes.value = []
  notesError.value = ''
}

async function openNotes(u) {
  notesTarget.value = u
  showNotesModal.value = true
  banNotes.value = []
  notesError.value = ''
  notesLoading.value = true
  try {
    const res = await $fetch(`/api/admin/users/${u.id}/ban-notes`)
    banNotes.value = res || []
  } catch (e) {
    notesError.value = e?.data?.statusMessage || e?.message || 'Failed to load notes.'
  } finally {
    notesLoading.value = false
  }
}

// Locked Points state
const showLockedModal = ref(false)
const lockedTarget = ref(null)
const lockedLoading = ref(false)
const lockedError = ref('')
const lockedSummary = ref({
  totalLocked: 0,
  byType: { AUCTION: 0, TRADE: 0 },
  locks: []
})
const unlockWorking = ref(null)

function closeLockedModal() {
  showLockedModal.value = false
  lockedTarget.value = null
  lockedLoading.value = false
  lockedError.value = ''
  lockedSummary.value = { totalLocked: 0, byType: { AUCTION: 0, TRADE: 0 }, locks: [] }
  unlockWorking.value = null
}

async function openLockedPoints(u) {
  lockedTarget.value = u
  showLockedModal.value = true
  lockedLoading.value = true
  lockedError.value = ''
  lockedSummary.value = { totalLocked: 0, byType: { AUCTION: 0, TRADE: 0 }, locks: [] }
  try {
    const res = await $fetch(`/api/admin/users/${u.id}/locked-points`)
    lockedSummary.value = res || { totalLocked: 0, byType: { AUCTION: 0, TRADE: 0 }, locks: [] }
  } catch (e) {
    lockedError.value = e?.data?.statusMessage || e?.message || 'Failed to load locked points.'
  } finally {
    lockedLoading.value = false
  }
}

function recomputeLockedSummary(locks) {
  const totals = { AUCTION: 0, TRADE: 0 }
  for (const lock of locks) {
    if (lock.contextType === 'AUCTION') totals.AUCTION += lock.amount || 0
    if (lock.contextType === 'TRADE') totals.TRADE += lock.amount || 0
  }
  return {
    totalLocked: totals.AUCTION + totals.TRADE,
    byType: totals,
    locks
  }
}

async function unlockLock(lock) {
  if (!lock?.id) return
  unlockWorking.value = lock.id
  lockedError.value = ''
  try {
    await $fetch(`/api/admin/locked-points/${lock.id}/release`, { method: 'POST' })
    const nextLocks = lockedSummary.value.locks.filter(l => l.id !== lock.id)
    lockedSummary.value = recomputeLockedSummary(nextLocks)
  } catch (e) {
    lockedError.value = e?.data?.statusMessage || e?.message || 'Failed to unlock points.'
  } finally {
    unlockWorking.value = null
  }
}

// Additional cZones state
const showAdditionalZonesModal = ref(false)
const additionalZonesTarget = ref(null)
const additionalZonesValue = ref(0)
const additionalZonesError = ref('')
const additionalZonesWorking = ref(false)
const additionalZonesCanSave = computed(() => Number.isInteger(additionalZonesValue.value) && additionalZonesValue.value >= 0)

function openAdditionalZones(u) {
  additionalZonesTarget.value = u
  additionalZonesValue.value = Number(u.additionalCzones ?? 0)
  additionalZonesError.value = ''
  additionalZonesWorking.value = false
  showAdditionalZonesModal.value = true
}
function closeAdditionalZonesModal() {
  showAdditionalZonesModal.value = false
  additionalZonesTarget.value = null
  additionalZonesValue.value = 0
  additionalZonesError.value = ''
  additionalZonesWorking.value = false
}
async function saveAdditionalZones() {
  if (!additionalZonesTarget.value || !additionalZonesCanSave.value) return
  additionalZonesWorking.value = true
  additionalZonesError.value = ''
  try {
    const res = await $fetch(`/api/admin/users/${additionalZonesTarget.value.id}/additional-czones`, {
      method: 'POST',
      body: { additionalCzones: additionalZonesValue.value }
    })
    const idx = users.value.findIndex(x => x.id === additionalZonesTarget.value.id)
    if (idx !== -1) {
      users.value[idx] = { ...users.value[idx], additionalCzones: res?.additionalCzones ?? additionalZonesValue.value }
    }
    closeAdditionalZonesModal()
  } catch (e) {
    additionalZonesError.value = e?.data?.statusMessage || e?.message || 'Failed to update additional cZones.'
  } finally {
    additionalZonesWorking.value = false
  }
}

// Reset Pack Limit state
const showResetPackLimitModal = ref(false)
const resetPackLimitTarget = ref(null)
const resetPackLimitPackId = ref('')
const resetPackLimitError = ref('')
const resetPackLimitSuccess = ref(false)
const resetPackLimitWorking = ref(false)
const resetPackLimitCanSave = computed(() => !!resetPackLimitPackId.value)

// Packs with a daily limit, fetched once and reused across modal opens.
const resetPackLimitPacks = ref([])
const resetPackLimitPacksLoading = ref(false)
let resetPackLimitPacksPromise = null
async function ensureResetPackLimitPacksLoaded() {
  if (resetPackLimitPacks.value.length || resetPackLimitPacksPromise) return resetPackLimitPacksPromise
  resetPackLimitPacksLoading.value = true
  resetPackLimitPacksPromise = $fetch('/api/admin/packs', { query: { limit: 200 } })
    .then(res => {
      resetPackLimitPacks.value = (res?.items || []).filter(p => p.dailyPurchaseLimit != null)
    })
    .catch(() => { resetPackLimitPacks.value = [] })
    .finally(() => { resetPackLimitPacksLoading.value = false })
  return resetPackLimitPacksPromise
}

function openResetPackLimit(u) {
  resetPackLimitTarget.value = u
  resetPackLimitPackId.value = ''
  resetPackLimitError.value = ''
  resetPackLimitSuccess.value = false
  resetPackLimitWorking.value = false
  showResetPackLimitModal.value = true
  ensureResetPackLimitPacksLoaded()
}
function closeResetPackLimitModal() {
  showResetPackLimitModal.value = false
  resetPackLimitTarget.value = null
  resetPackLimitPackId.value = ''
  resetPackLimitError.value = ''
  resetPackLimitSuccess.value = false
  resetPackLimitWorking.value = false
}
async function saveResetPackLimit() {
  if (!resetPackLimitTarget.value || !resetPackLimitCanSave.value) return
  resetPackLimitWorking.value = true
  resetPackLimitError.value = ''
  resetPackLimitSuccess.value = false
  try {
    await $fetch(`/api/admin/users/${resetPackLimitTarget.value.id}/reset-pack-limit`, {
      method: 'POST',
      body: { packId: resetPackLimitPackId.value }
    })
    resetPackLimitSuccess.value = true
  } catch (e) {
    resetPackLimitError.value = e?.data?.statusMessage || e?.message || 'Failed to reset pack limit.'
  } finally {
    resetPackLimitWorking.value = false
  }
}

// Update Username state
const showUpdateUsernameModal = ref(false)
const updateUsernameTarget = ref(null)
const updateUsernameValue = ref('')
const updateUsernameError = ref('')
const updateUsernameWorking = ref(false)

const isUsernameFormatValid = computed(() => /^([A-Z][a-z]+){3}$/.test(updateUsernameValue.value.trim()))
const updateUsernameCanSave = computed(() => isUsernameFormatValid.value && !!updateUsernameTarget.value)

function openUpdateUsername(u) {
  updateUsernameTarget.value = u
  updateUsernameValue.value = u.username || ''
  updateUsernameError.value = ''
  updateUsernameWorking.value = false
  showUpdateUsernameModal.value = true
}
function closeUpdateUsernameModal() {
  showUpdateUsernameModal.value = false
  updateUsernameTarget.value = null
  updateUsernameValue.value = ''
  updateUsernameError.value = ''
  updateUsernameWorking.value = false
}
async function saveUpdateUsername() {
  if (!updateUsernameCanSave.value) return
  updateUsernameWorking.value = true
  updateUsernameError.value = ''
  try {
    const res = await $fetch(`/api/admin/users/${updateUsernameTarget.value.id}/update-username`, {
      method: 'POST',
      body: { username: updateUsernameValue.value.trim() }
    })
    const idx = users.value.findIndex(x => x.id === updateUsernameTarget.value.id)
    if (idx !== -1) {
      users.value[idx] = { ...users.value[idx], username: res.username }
    }
    closeUpdateUsernameModal()
  } catch (e) {
    updateUsernameError.value = e?.data?.statusMessage || e?.message || 'Failed to update username.'
  } finally {
    updateUsernameWorking.value = false
  }
}

// Update cMoon state
const showUpdateCMoonModal = ref(false)
const updateCMoonTarget = ref(null)
const updateCMoonValue = ref(null)
const updateCMoonError = ref('')
const updateCMoonWorking = ref(false)
const updateCMoonLoading = ref(false)
const cmoonOptions = ref([])

const updateCMoonCanSave = computed(() => !!updateCMoonTarget.value && !updateCMoonLoading.value)

async function openUpdateCMoon(u) {
  updateCMoonTarget.value = u
  updateCMoonValue.value = u.cMoonId || null
  updateCMoonError.value = ''
  updateCMoonWorking.value = false
  showUpdateCMoonModal.value = true

  if (!cmoonOptions.value.length) {
    updateCMoonLoading.value = true
    try {
      const res = await $fetch('/api/admin/cmoons')
      cmoonOptions.value = res?.cmoons || []
    } catch (e) {
      updateCMoonError.value = e?.data?.statusMessage || e?.message || 'Failed to load cMoons.'
    } finally {
      updateCMoonLoading.value = false
    }
  }
}
function closeUpdateCMoonModal() {
  showUpdateCMoonModal.value = false
  updateCMoonTarget.value = null
  updateCMoonValue.value = null
  updateCMoonError.value = ''
  updateCMoonWorking.value = false
}
async function saveUpdateCMoon() {
  if (!updateCMoonCanSave.value) return
  updateCMoonWorking.value = true
  updateCMoonError.value = ''
  try {
    const res = await $fetch(`/api/admin/users/${updateCMoonTarget.value.id}/update-cmoon`, {
      method: 'POST',
      body: { cMoonId: updateCMoonValue.value }
    })
    const idx = users.value.findIndex(x => x.id === updateCMoonTarget.value.id)
    if (idx !== -1) {
      users.value[idx] = {
        ...users.value[idx],
        cMoonId: res.cMoonId,
        cMoonName: res.cMoonName,
        cMoonColor: res.cMoonColor,
      }
    }
    closeUpdateCMoonModal()
  } catch (e) {
    updateCMoonError.value = e?.data?.statusMessage || e?.message || 'Failed to update cMoon.'
  } finally {
    updateCMoonWorking.value = false
  }
}

// Pending Trades state
const showPendingTradesModal = ref(false)
const pendingTradesTarget = ref(null)
const pendingTrades = ref([])
const pendingTradesLoading = ref(false)
const pendingTradesError = ref('')

function closePendingTradesModal() {
  showPendingTradesModal.value = false
  pendingTradesTarget.value = null
  pendingTrades.value = []
  pendingTradesError.value = ''
}

async function openPendingTrades(u) {
  pendingTradesTarget.value = u
  showPendingTradesModal.value = true
  pendingTrades.value = []
  pendingTradesError.value = ''
  pendingTradesLoading.value = true
  try {
    const res = await $fetch(`/api/admin/users/${u.id}/pending-trades`)
    pendingTrades.value = res?.items || []
  } catch (e) {
    pendingTradesError.value = e?.data?.statusMessage || e?.message || 'Failed to load pending trades.'
  } finally {
    pendingTradesLoading.value = false
  }
}

// ── Welcome email ────────────────────────────────────────────────────────────────────────
const showWelcomeModal = ref(false)
const welcomeTarget = ref(null)
const welcomeCodes = ref([])
const welcomeCodeId = ref(null)
const welcomeSearch = ref('')
const welcomeLoading = ref(false)
const welcomeSending = ref(false)
const welcomeError = ref('')
const welcomeSuccess = ref('')
const welcomePreviousCount = ref(0)
const welcomeLastSentAt = ref(null)

const welcomeCodesFiltered = computed(() => {
  const q = welcomeSearch.value.trim().toLowerCase()
  return q ? welcomeCodes.value.filter(c => c.code.toLowerCase().includes(q)) : welcomeCodes.value
})
// Mirrors the server-side refusal in welcome-email.post.js (banned / suspended / deactivated).
const welcomeBlockedReason = computed(() => {
  const u = welcomeTarget.value
  if (!u) return ''
  if (u.banned) return 'banned'
  if (isSuspended(u)) return 'suspended'
  if (u.active === false) return 'deactivated'
  return ''
})
const welcomeCanSend = computed(() =>
  !welcomeBlockedReason.value && !!welcomeTarget.value?.hasEmail && !!welcomeCodeId.value && !welcomeLoading.value && !welcomeSending.value
)

function closeWelcomeModal() {
  showWelcomeModal.value = false
  welcomeTarget.value = null
  welcomeCodes.value = []
  welcomeCodeId.value = null
  welcomeSearch.value = ''
  welcomeError.value = ''
  welcomeSuccess.value = ''
  welcomePreviousCount.value = 0
  welcomeLastSentAt.value = null
}

async function openWelcomeEmail(u) {
  closeWelcomeModal()
  welcomeTarget.value = u
  showWelcomeModal.value = true
  welcomeLoading.value = true
  try {
    const res = await $fetch('/api/admin/users/welcome-email-codes', { query: { userId: u.id } })
    welcomeCodes.value = res?.codes || []
    welcomePreviousCount.value = res?.previousCount || 0
    welcomeLastSentAt.value = res?.lastSentAt || null
  } catch (e) {
    welcomeError.value = e?.data?.statusMessage || e?.message || 'Failed to load codes.'
  } finally {
    welcomeLoading.value = false
  }
}

async function sendWelcomeEmail() {
  if (!welcomeCanSend.value) return
  welcomeSending.value = true
  welcomeError.value = ''
  try {
    await $fetch(`/api/admin/users/${welcomeTarget.value.id}/welcome-email`, {
      method: 'POST',
      body: { codeId: welcomeCodeId.value }
    })
    welcomeSuccess.value = `Welcome email sent to ${welcomeTarget.value.username || 'user'}.`
  } catch (e) {
    welcomeError.value = e?.data?.statusMessage || e?.message || 'Failed to send the email.'
  } finally {
    welcomeSending.value = false
  }
}

// Welcome Email Stats
const showWelcomeStatsModal = ref(false)
const welcomeStats = ref(null)
const welcomeStatsLoading = ref(false)
const welcomeStatsError = ref('')

function closeWelcomeStats() { showWelcomeStatsModal.value = false }

async function openWelcomeStats() {
  showWelcomeStatsModal.value = true
  welcomeStatsLoading.value = true
  welcomeStatsError.value = ''
  try {
    welcomeStats.value = await $fetch('/api/admin/users/welcome-email-stats')
  } catch (e) {
    welcomeStatsError.value = e?.data?.statusMessage || e?.message || 'Failed to load stats.'
  } finally {
    welcomeStatsLoading.value = false
  }
}

function welcomeStatusClass(status) {
  if (status === 'Redeemed') return 'bg-green-100 text-green-800'
  if (status === 'Opened') return 'bg-blue-100 text-blue-800'
  return 'bg-gray-100 text-gray-700'
}

// VPN Info state
const showVpnModal = ref(false)
const vpnTarget = ref(null)
const vpnLogs = ref([])
const vpnLoading = ref(false)
const vpnError = ref('')

function closeVpnModal() {
  showVpnModal.value = false
  vpnTarget.value = null
  vpnLogs.value = []
  vpnError.value = ''
}

async function openVpnInfo(u) {
  vpnTarget.value = u
  showVpnModal.value = true
  vpnLogs.value = []
  vpnError.value = ''
  vpnLoading.value = true
  try {
    const res = await $fetch(`/api/admin/users/${u.id}/vpn-details`)
    vpnLogs.value = Array.isArray(res) ? res : []
  } catch (e) {
    vpnError.value = e?.data?.statusMessage || e?.message || 'Failed to load VPN info.'
  } finally {
    vpnLoading.value = false
  }
}

// Kebab menu state
const menuOpenId = ref(null)
const menuStyle = ref({})
const menuUser = computed(() => users.value.find(x => x.id === menuOpenId.value) || null)
const MENU_WIDTH = 192 // matches sm:w-48
function toggleMenu(u, ev) {
  if (menuOpenId.value === u.id) return closeMenu()
  // Desktop/tablet: anchor a fixed popover to the button, flipped/clamped so it
  // always stays inside the viewport. Phones use the bottom sheet (CSS only).
  menuStyle.value = {}
  const btn = ev?.currentTarget
  if (btn && typeof window !== 'undefined' && window.innerWidth >= 640) {
    const r = btn.getBoundingClientRect()
    const vh = window.innerHeight
    const left = Math.max(8, Math.min(r.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8))
    const below = vh - r.bottom - 8
    const above = r.top - 8
    if (below >= 320 || below >= above) {
      menuStyle.value = { left: left + 'px', top: r.bottom + 4 + 'px', maxHeight: Math.max(below - 4, 160) + 'px' }
    } else {
      menuStyle.value = { left: left + 'px', bottom: vh - r.top + 4 + 'px', maxHeight: Math.max(above - 4, 160) + 'px' }
    }
  }
  menuOpenId.value = u.id
}
function closeMenu() { menuOpenId.value = null }
// The popover is position: fixed, so it would drift away from its button if the
// page scrolled or resized underneath it. (The phone bottom sheet is unaffected.)
function onViewportChange(e) {
  if (e?.target?.closest?.('[role="menu"]')) return
  if (window.innerWidth >= 640 || e?.type === 'resize') closeMenu()
}
watch(menuOpenId, (id) => {
  if (typeof window === 'undefined') return
  const fn = id ? 'addEventListener' : 'removeEventListener'
  window[fn]('scroll', onViewportChange, true)
  window[fn]('resize', onViewportChange)
})
onBeforeUnmount(() => {
  if (typeof window === 'undefined') return
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
})

async function makeAdmin(u) {
  try {
    await $fetch(`/api/admin/users/${u.id}/make-admin`, { method: 'POST' })
    const idx = users.value.findIndex(x => x.id === u.id)
    if (idx !== -1) users.value[idx] = { ...users.value[idx], isAdmin: true, adminRestricted: false, adminPermissions: [] }
  } catch (e) {
    alert(e?.data?.statusMessage || e?.message || 'Failed to make admin')
  }
}

async function removeAdmin(u) {
  try {
    await $fetch(`/api/admin/users/${u.id}/remove-admin`, { method: 'POST' })
    const idx = users.value.findIndex(x => x.id === u.id)
    if (idx !== -1) users.value[idx] = { ...users.value[idx], isAdmin: false, adminRestricted: false, adminPermissions: [] }
  } catch (e) {
    alert(e?.data?.statusMessage || e?.message || 'Failed to remove admin')
  }
}

async function activateUser(u) {
  try {
    await $fetch(`/api/admin/users/${u.id}/activate`, { method: 'POST' })
    const idx = users.value.findIndex(x => x.id === u.id)
    if (idx !== -1) users.value[idx] = { ...users.value[idx], active: true }
  } catch (e) {
    alert(e?.data?.statusMessage || e?.message || 'Failed to activate user')
  }
}

// Transfer modal state
const showTransferModal = ref(false)
const transferTarget = ref(null)

function openTransferModal(u) {
  transferTarget.value = u
  showTransferModal.value = true
}
function closeTransferModal() {
  showTransferModal.value = false
  transferTarget.value = null
}
function onTransferCompleted(summary) {
  if (!summary) return
  const sourceIdx = users.value.findIndex(x => x.username === summary.sourceUsername)
  if (sourceIdx !== -1) {
    users.value[sourceIdx] = { ...users.value[sourceIdx], active: false, points: 0, uniqueCtoons: 0, totalCtoons: 0 }
  }
  const targetIdx = users.value.findIndex(x => x.username === summary.targetUsername)
  if (targetIdx !== -1) {
    users.value[targetIdx] = {
      ...users.value[targetIdx],
      points: (users.value[targetIdx].points || 0) + (summary.pointsTransferred || 0),
    }
  }
}

// Dissolve logic
const showDissolveModal = ref(false)
const dissolveTarget = ref(null)
const dissolveWorking = ref(false)
const dissolveError = ref('')
const dissolvePhase = ref('confirm')
const dissolvePct = ref(0)
const dissolveStep = ref('')
const dissolveSummary = ref(null)
const dissolveCategoryCounts = ref(null)
let dissolvePoller = null

// Stop the dissolve status poller if this view is switched away from while a
// dissolve is still running (the modal-close handler only fires on modal close).
onBeforeUnmount(() => {
  if (dissolvePoller) { clearInterval(dissolvePoller); dissolvePoller = null }
})

function defaultStartLocal() {
  const now = new Date()
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const parts = fmt.formatToParts(tomorrow)
  const year  = parts.find(p => p.type === 'year').value
  const month = parts.find(p => p.type === 'month').value
  const day   = parts.find(p => p.type === 'day').value

  return `${year}-${month}-${day}T10:00`
}

function defaultDissolveSchedule() {
  return {
    startAtLocal:        defaultStartLocal(),
    featuredCadenceDays: 7,
    featuredPerCadence:  2,
    otherCadenceDays:    7,
    otherPerCadence:     10,
  }
}

const dissolveSchedule = ref(defaultDissolveSchedule())

async function openDissolveModal(u) {
  dissolveTarget.value = u
  dissolveError.value = ''
  dissolveWorking.value = false
  dissolvePhase.value = 'confirm'
  dissolvePct.value = 0
  dissolveStep.value = ''
  dissolveSummary.value = null
  dissolveCategoryCounts.value = null
  dissolveSchedule.value = defaultDissolveSchedule()
  showDissolveModal.value = true
  try {
    dissolveCategoryCounts.value = await $fetch(`/api/admin/users/${u.id}/ctoon-categories`)
  } catch {}
}
function closeDissolveModal() {
  if (dissolvePoller) { clearInterval(dissolvePoller); dissolvePoller = null }
  showDissolveModal.value = false
  dissolveTarget.value = null
  dissolveWorking.value = false
  dissolveError.value = ''
  dissolvePhase.value = 'confirm'
  dissolvePct.value = 0
  dissolveStep.value = ''
  dissolveSummary.value = null
  dissolveCategoryCounts.value = null
  dissolveSchedule.value = defaultDissolveSchedule()
}
function parseDissolveError(e) {
  const statusMessage = e?.data?.statusMessage || ''
  const low = String(statusMessage || e?.message || '').toLowerCase()
  if (statusMessage) return statusMessage
  if (low.includes('p2002') || low.includes('unique constraint')) {
    return 'Dissolve failed: duplicate user record conflict. Please contact engineering with the user ID.'
  }
  if (low.includes('p2003') || low.includes('foreign key')) {
    return 'Dissolve failed: user still has linked records (such as pending trades or active listings).'
  }
  return 'Failed to dissolve user due to a server error.'
}
function startDissolvePolling(userId) {
  dissolvePoller = setInterval(async () => {
    try {
      const status = await $fetch(`/api/admin/users/${userId}/dissolve-status`)
      dissolvePct.value = status.pct ?? 0
      dissolveStep.value = status.step ?? ''

      if (status.status === 'completed') {
        clearInterval(dissolvePoller); dissolvePoller = null
        dissolveSummary.value = status.summary || null
        dissolvePhase.value = 'done'
        dissolveWorking.value = false
        const idx = users.value.findIndex(x => x.id === userId)
        if (idx !== -1) {
          users.value[idx] = { ...users.value[idx], active: false, points: 0 }
        }
      } else if (status.status === 'failed') {
        clearInterval(dissolvePoller); dissolvePoller = null
        dissolveError.value = status.error || 'Dissolve job failed. Contact engineering.'
        dissolvePhase.value = 'confirm'
        dissolveWorking.value = false
      }
    } catch {}
  }, 1500)
}
async function confirmDissolve() {
  if (!dissolveTarget.value) return
  dissolveWorking.value = true
  dissolveError.value = ''
  try {
    const s = dissolveSchedule.value
    await $fetch(`/api/admin/users/${dissolveTarget.value.id}/dissolve`, {
      method: 'POST',
      body: {
        scheduleConfig: {
          startAtUtc:          new Date(s.startAtLocal + ':00-06:00').toISOString(),
          featuredCadenceDays: s.featuredCadenceDays,
          featuredPerCadence:  s.featuredPerCadence,
          otherCadenceDays:    s.otherCadenceDays,
          otherPerCadence:     s.otherPerCadence,
        }
      }
    })
    dissolvePhase.value = 'working'
    dissolvePct.value = 0
    dissolveStep.value = 'Queued…'
    startDissolvePolling(dissolveTarget.value.id)
  } catch (e) {
    dissolveError.value = parseDissolveError(e)
    dissolveWorking.value = false
  }
}
</script>

<style scoped>
.admin-manage-users {
  width: 100%;
  min-height: 100%;
  color: #111;
}

.tabular-nums { font-variant-numeric: tabular-nums; }
</style>
