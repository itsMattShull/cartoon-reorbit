<template>
  <div class="admin-cmoon-enemies bg-gray-50 text-xs" style="color-scheme: light;">
    <div class="px-2 py-2 space-y-4">
      <h1 class="text-base font-semibold">Manage cMoon Enemies</h1>
      <p class="text-gray-600">
        Build NPC factions that appear as a random site-wide battle popup. Each faction just groups
        its members for organization — HP, battle mode, cMoon points, and prizes are all set per
        member. Popup appearance rate and cooldown live on the
        <NuxtLink to="/admin/cMoon" class="text-indigo-600 hover:underline">cMoons</NuxtLink> page;
        results are recorded on the
        <NuxtLink to="/admin/cMoonBattleLogs" class="text-indigo-600 hover:underline">cMoon Battle Logs</NuxtLink> page.
      </p>

      <p v-if="loadError" class="text-red-600">{{ loadError }}</p>

      <!-- ── Global spawn behavior ────────────────────────────────── -->
      <section class="bg-white border rounded p-3 space-y-2">
        <h2 class="font-semibold text-sm">Encounter spawning</h2>
        <label class="flex items-start gap-2">
          <input type="checkbox" v-model="higherTierFirst" class="mt-0.5" @change="saveHigherTierFirst" :disabled="savingHigherTierFirst" />
          <span>
            <span class="font-medium">Higher tiered enemies first</span>
            <p class="text-[11px] text-gray-500 mt-0.5">
              When on, the popup roll only considers the HIGHEST rank currently available to a given
              player (not gatekept by "min. personal wins to unlock") — a Final Boss beats an
              Underboss beats an Enforcer beats a Goon, whenever one is actually offerable. When off
              (default), every eligible rank is offered together, weighted by each enemy's own
              occurrence weight below.
            </p>
          </span>
        </label>
        <p v-if="higherTierFirstError" class="text-red-600">{{ higherTierFirstError }}</p>

        <label class="flex items-start gap-2">
          <input type="checkbox" v-model="captainBoostEnabled" class="mt-0.5" @change="saveCaptainBoostEnabled" :disabled="savingCaptainBoostEnabled" />
          <span>
            <span class="font-medium">Captain boost effect</span>
            <p class="text-[11px] text-gray-500 mt-0.5">
              When on, any raid with a cMoon captain in the party shows an epic "Captain present!"
              overlay during the lobby and lowers the special-attack hit-streak needed to 2 (instead
              of 3) for every participant, for the whole raid. Off (default) leaves every raid
              unaffected — raid boss fights only; solo battles never change.
            </p>
          </span>
        </label>
        <p v-if="captainBoostEnabledError" class="text-red-600">{{ captainBoostEnabledError }}</p>

        <label class="flex items-start gap-2">
          <input type="checkbox" v-model="soloQueueEnabled" class="mt-0.5" @change="saveSoloQueueEnabled" :disabled="savingSoloQueueEnabled" />
          <span>
            <span class="font-medium">Allow solo raid queueing</span>
            <p class="text-[11px] text-gray-500 mt-0.5">
              On (default) lets a raid leader start combat alone — via "Start now" or the join
              window simply expiring — and earn the solo reward bonus. Off requires at least one
              more player before a raid can start: "Start now" is rejected while solo, and an
              expiring join window just re-opens instead of starting the fight.
            </p>
          </span>
        </label>
        <p v-if="soloQueueEnabledError" class="text-red-600">{{ soloQueueEnabledError }}</p>

        <label class="flex items-start gap-2">
          <input type="checkbox" v-model="privateLobbiesEnabled" class="mt-0.5" @change="savePrivateLobbiesEnabled" :disabled="savingPrivateLobbiesEnabled" />
          <span>
            <span class="font-medium">Allow private raid lobbies</span>
            <p class="text-[11px] text-gray-500 mt-0.5">
              On (default) lets a player mark a new raid as private/invite-only (not listed in the
              Raid Boss Lobby, reachable only via its link). Off forces every new raid public
              regardless of what a player requests — raids already created as private keep
              working as they were.
            </p>
          </span>
        </label>
        <p v-if="privateLobbiesEnabledError" class="text-red-600">{{ privateLobbiesEnabledError }}</p>

        <div class="pt-1 border-t">
          <span class="font-medium">Capture music</span>
          <p class="text-[11px] text-gray-500 mt-0.5">
            Plays the instant ANY cMoon enemy is captured via "Throw Pokeball" — one track for the whole
            site, regardless of faction, unlike each enemy's own appear/victory/defeat sounds.
          </p>
          <div class="flex items-center gap-4 flex-wrap mt-1">
            <audio v-if="captureMusicPath" :src="captureMusicPath" controls class="h-8" style="max-width: 220px;" />
            <span v-else class="text-[10px] text-gray-400">No sound</span>
            <div class="space-y-2 flex-1 min-w-[200px]">
              <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="block w-full" @change="uploadCaptureMusic" />
              <p v-if="captureMusicError" class="text-red-600">{{ captureMusicError }}</p>
              <button
                v-if="captureMusicPath" type="button" class="text-red-600 hover:underline disabled:opacity-40"
                :disabled="captureMusicSaving" @click="removeCaptureMusic"
              >Remove</button>
            </div>
          </div>
        </div>
      </section>

      <!-- ── Special attacks ──────────────────────────────────────── -->
      <section class="space-y-2">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <h2 class="font-semibold text-sm">Manage Special Attacks</h2>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
            @click="startNewSpecialAttack"
          >+ Add special attack</button>
        </div>
        <p class="text-gray-600">
          A reusable library — build attacks here, then assign one to any cMoon below (its own players can
          charge and fire it after 3 consecutive hits) and/or any enemy faction (its NPCs fire it back the
          same way). The same attack can be assigned to several cMoons/factions at once.
        </p>
        <div class="space-y-2">
          <select v-model="selectedSpecialAttackViewId" class="w-full border rounded px-2 py-1.5">
            <option value="">{{ specialAttacks.length ? 'Select a special attack to view/edit…' : 'No special attacks yet' }}</option>
            <option v-for="a in specialAttacks" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>

          <div v-if="selectedSpecialAttackView" class="bg-white rounded border p-3 space-y-1">
            <div class="flex items-center gap-3 flex-wrap">
              <div class="min-w-0 flex-1">
                <div class="font-semibold break-words">{{ selectedSpecialAttackView.name }}</div>
                <div class="text-[11px] text-gray-600">
                  {{ SPECIAL_ATTACK_EFFECT_LABELS[selectedSpecialAttackView.effectType] }} ({{ selectedSpecialAttackView.amount }})
                  <span v-if="selectedSpecialAttackView.cmoonUsageCount || selectedSpecialAttackView.enemyFactionUsageCount">
                    · used by {{ selectedSpecialAttackView.cmoonUsageCount }} cMoon(s), {{ selectedSpecialAttackView.enemyFactionUsageCount }} faction(s)
                  </span>
                </div>
              </div>
              <div class="flex items-center gap-3 flex-shrink-0">
                <button type="button" class="text-indigo-600 hover:underline" @click="startEditSpecialAttack(selectedSpecialAttackView)">Edit</button>
                <button
                  type="button" class="text-red-600 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                  :disabled="(selectedSpecialAttackView.cmoonUsageCount > 0 || selectedSpecialAttackView.enemyFactionUsageCount > 0) || deletingSpecialAttackId === selectedSpecialAttackView.id"
                  :title="(selectedSpecialAttackView.cmoonUsageCount > 0 || selectedSpecialAttackView.enemyFactionUsageCount > 0) ? 'Reassign every cMoon/faction using it first' : ''"
                  @click="removeSpecialAttack(selectedSpecialAttackView)"
                >{{ deletingSpecialAttackId === selectedSpecialAttackView.id ? 'Deleting…' : 'Delete' }}</button>
              </div>
            </div>

            <div class="border-t pt-2 text-[11px] text-gray-700 space-y-1">
              <p v-if="selectedSpecialAttackView.description" class="break-words">{{ selectedSpecialAttackView.description }}</p>
              <p v-else class="text-gray-500">No description set.</p>
              <p class="break-words">
                <span v-if="selectedSpecialAttackView.effectType === 'REFLECT_DAMAGE'">Reflects {{ selectedSpecialAttackView.reflectPercent }}% of the damage back.</span>
                <span v-if="selectedSpecialAttackView.effectType === 'SIPHON_HEALTH'">Heals the caster {{ selectedSpecialAttackView.siphonPercent }}% of the damage dealt.</span>
                <span v-if="selectedSpecialAttackView.effectType === 'POISON_OPPONENT'">Lasts {{ selectedSpecialAttackView.poisonDurationRounds }} round(s).</span>
                <span v-if="selectedSpecialAttackView.effectType === 'CLEANSE_SELF' && selectedSpecialAttackView.cleanseAlsoHeals">Also heals {{ selectedSpecialAttackView.amount }} HP.</span>
                <span v-if="(selectedSpecialAttackView.effectType === 'HEAL_SELF' || selectedSpecialAttackView.effectType === 'SIPHON_HEALTH' || selectedSpecialAttackView.effectType === 'CLEANSE_SELF') && selectedSpecialAttackView.healsAllies">Heals the whole party in raids.</span>
                <span v-if="selectedSpecialAttackView.effectType === 'REVIVE_ALLY'">{{ selectedSpecialAttackView.healsAllies ? 'Revives EVERY knocked-out ally' : 'Revives one random knocked-out ally' }} with {{ selectedSpecialAttackView.amount }} HP.</span>
                Needs {{ selectedSpecialAttackView.requiredHitStreak }} hit streak.
                <span v-if="selectedSpecialAttackView.accuracyPercent < 100">{{ selectedSpecialAttackView.accuracyPercent }}% accuracy.</span>
                <span v-if="selectedSpecialAttackView.playerChoice">Player choice.</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      <!-- ── Quick chat ───────────────────────────────────────────── -->
      <section class="space-y-2">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <h2 class="font-semibold text-sm">Manage Quick Chat Messages</h2>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
            @click="startNewQuickChat"
          >+ Add message</button>
        </div>
        <p class="text-gray-600">
          Canned lines a player can fire off in a raid lobby or live battle to coordinate without a
          free-text box to moderate — e.g. "I need heals!" Shown to everyone in that raid for 5 seconds,
          with a 2-second cooldown per player.
        </p>
        <div class="space-y-2">
          <select v-model="selectedQuickChatViewId" class="w-full border rounded px-2 py-1.5">
            <option value="">{{ quickChatMessages.length ? 'Select a quick-chat message to view/edit…' : 'No quick-chat messages yet' }}</option>
            <option v-for="m in quickChatMessages" :key="m.id" :value="m.id">{{ m.text }}{{ (m.cMoonIds?.length || m.captainOnly) ? ` (${quickChatScopeLabel(m)})` : '' }}</option>
          </select>

          <div v-if="selectedQuickChatView" class="bg-white rounded border p-3 flex items-center gap-3 flex-wrap">
            <div class="min-w-0 flex-1">
              <div class="font-semibold break-words">{{ selectedQuickChatView.text }}</div>
              <div class="text-[11px] text-gray-500 mt-0.5">{{ quickChatScopeLabel(selectedQuickChatView) }}</div>
            </div>
            <div class="flex items-center gap-3 flex-shrink-0">
              <button type="button" class="text-indigo-600 hover:underline" @click="startEditQuickChat(selectedQuickChatView)">Edit</button>
              <button
                type="button" class="text-red-600 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                :disabled="deletingQuickChatId === selectedQuickChatView.id"
                @click="removeQuickChat(selectedQuickChatView)"
              >{{ deletingQuickChatId === selectedQuickChatView.id ? 'Deleting…' : 'Delete' }}</button>
            </div>
          </div>
        </div>
      </section>

      <!-- ── Elements ─────────────────────────────────────────────── -->
      <section class="space-y-2">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <h2 class="font-semibold text-sm">Manage Elements</h2>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
            @click="startNewElement"
          >+ Add element</button>
        </div>
        <p class="text-gray-600">
          A typing system (Fire/Water/Grass-style) for combat. Click an element to see and manage its
          matchups — each can be configured as weak to and/or strong against any other element, each with
          its own damage percent (100 = no change); set either side, both, or neither per pairing, both
          stack together when both are set. Assign an element to an enemy below to show its badge on that
          enemy's own ID card and give it real combat effect; toggle Player Choice on so players can pick
          it for themselves in their own settings.
        </p>
        <div class="space-y-2">
          <div v-for="el in elements" :key="el.id" class="bg-white rounded border overflow-hidden">
            <div class="p-3 flex items-center gap-3 flex-wrap cursor-pointer" @click="toggleElementExpanded(el.id)">
              <span
                class="text-gray-400 transition-transform flex-shrink-0 inline-block"
                :class="expandedElementId === el.id ? 'rotate-90' : ''"
              >▸</span>
              <span class="inline-block w-4 h-4 rounded-full border flex-shrink-0" :style="{ backgroundColor: el.color }"></span>
              <div class="min-w-0 flex-1">
                <div class="font-semibold break-words">{{ el.name }}</div>
                <div class="text-[11px] text-gray-600">
                  {{ el.color }}
                  <span v-if="el.playerChoice"> · player choice</span>
                  <span v-if="el.playerUsageCount || el.enemyMemberUsageCount">
                    · used by {{ el.playerUsageCount }} player(s), {{ el.enemyMemberUsageCount }} enemy member(s)
                  </span>
                  <span> · {{ el.matchups.length }} matchup{{ el.matchups.length === 1 ? '' : 's' }}</span>
                </div>
              </div>
              <div class="flex items-center gap-3 flex-shrink-0" @click.stop>
                <button type="button" class="text-indigo-600 hover:underline" @click="startEditElement(el)">Edit</button>
                <button
                  type="button" class="text-red-600 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                  :disabled="deletingElementId === el.id" @click="removeElement(el)"
                >{{ deletingElementId === el.id ? 'Deleting…' : 'Delete' }}</button>
              </div>
            </div>

            <div v-if="expandedElementId === el.id" class="border-t bg-gray-50 p-3 space-y-2">
              <h3 class="font-semibold text-xs">Matchups for {{ el.name }}</h3>
              <div v-if="el.matchups.length" class="text-[11px] text-gray-700 space-y-1">
                <div v-for="m in el.matchups" :key="m.id" class="flex items-center gap-2">
                  <span>{{ m.kind === 'WEAK_TO' ? 'Weak to' : 'Strong against' }}</span>
                  <span class="inline-block w-2.5 h-2.5 rounded-full border flex-shrink-0" :style="{ backgroundColor: m.otherElementColor }"></span>
                  <span class="font-medium">{{ m.otherElementName }}</span>
                  <span>— {{ m.value }}%</span>
                  <button
                    type="button" class="text-red-600 hover:underline disabled:opacity-40"
                    :disabled="deletingMatchupId === m.id" @click="removeMatchup(m.id)"
                  >{{ deletingMatchupId === m.id ? 'Removing…' : 'Remove' }}</button>
                </div>
              </div>

              <p v-else class="text-gray-500 text-[11px]">No matchups yet.</p>
              <div class="flex items-end gap-2 flex-wrap">
                <div class="w-36 flex-shrink-0">
                  <label class="block text-[10px] font-medium mb-1">Kind</label>
                  <select v-model="draftFor(el.id).kind" class="w-full border rounded px-2 py-1 text-xs">
                    <option value="WEAK_TO">Weak to</option>
                    <option value="STRONG_AGAINST">Strong against</option>
                  </select>
                </div>
                <div class="flex-1 min-w-[140px]">
                  <label class="block text-[10px] font-medium mb-1">Other element</label>
                  <select v-model="draftFor(el.id).otherElementId" class="w-full border rounded px-2 py-1 text-xs">
                    <option value="" disabled>Pick one…</option>
                    <option v-for="other in elements.filter(o => o.id !== el.id)" :key="other.id" :value="other.id">{{ other.name }}</option>
                  </select>
                </div>
                <div class="w-24 flex-shrink-0">
                  <label class="block text-[10px] font-medium mb-1">Value %</label>
                  <input v-model.number="draftFor(el.id).value" type="number" min="1" max="500" class="w-full border rounded px-2 py-1 text-xs" />
                </div>
                <button
                  type="button" class="px-2 py-1 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  :disabled="matchupSavingByElement[el.id]" @click="addMatchup(el.id)"
                >{{ matchupSavingByElement[el.id] ? 'Adding…' : 'Add matchup' }}</button>
              </div>
              <p v-if="matchupErrorByElement[el.id]" class="text-red-600 text-[11px]">{{ matchupErrorByElement[el.id] }}</p>
            </div>
          </div>
          <p v-if="!loading && !elements.length" class="text-gray-500">No elements yet.</p>
        </div>
      </section>

      <!-- ── Factions ─────────────────────────────────────────────── -->
      <section class="space-y-2">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <h2 class="font-semibold text-sm">Factions</h2>
          <button
            type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
            @click="startNewFaction"
          >+ Add faction</button>
        </div>
        <p class="text-[11px] text-gray-500">Click a faction to see and manage its enemies.</p>
        <div class="space-y-2">
          <div v-for="f in factions" :key="f.id" class="bg-white rounded border overflow-hidden">
            <div class="p-3 flex items-center gap-3 flex-wrap cursor-pointer" @click="toggleFactionExpanded(f.id)">
              <span
                class="text-gray-400 transition-transform flex-shrink-0 inline-block"
                :class="expandedFactionId === f.id ? 'rotate-90' : ''"
              >▸</span>
              <div class="w-20 h-14 rounded border flex-shrink-0 overflow-hidden bg-gray-100 flex items-center justify-center">
                <img v-if="f.bannerImagePath" :src="f.bannerImagePath" alt="" class="w-full h-full object-cover" />
                <span v-else class="text-gray-400 text-[10px]">No banner</span>
              </div>
              <div class="min-w-0 flex-1">
                <div class="font-semibold break-words">{{ f.name }}<span v-if="!f.active" class="ml-2 text-[10px] font-normal text-gray-500">(inactive)</span></div>
                <div v-if="f.description" class="text-[11px] text-gray-600 break-words">{{ f.description }}</div>
                <div class="text-[11px] text-gray-600">
                  {{ f.memberCount }} member{{ f.memberCount === 1 ? '' : 's' }}
                  <span v-if="f.appearEffect"> · Appear effect: {{ f.appearEffect.name }}</span>
                </div>
              </div>
              <div class="flex items-center gap-3 flex-shrink-0" @click.stop>
                <button type="button" class="text-indigo-600 hover:underline" @click="startEditFaction(f)">Edit</button>
                <button
                  type="button" class="text-red-600 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                  :disabled="f.memberCount > 0 || deletingFactionId === f.id"
                  :title="f.memberCount > 0 ? 'Delete or move its members first' : ''"
                  @click="removeFaction(f)"
                >{{ deletingFactionId === f.id ? 'Deleting…' : 'Delete' }}</button>
              </div>
            </div>

            <div v-if="expandedFactionId === f.id" class="border-t bg-gray-50 p-3 space-y-2">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <h3 class="font-semibold text-xs">Enemies in {{ f.name }}</h3>
                <button
                  type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
                  @click="startNewMember(f.id)"
                >+ Add enemy</button>
              </div>
              <div class="space-y-2">
              <div v-for="m in membersInFaction(f.id)" :key="m.id" class="bg-white rounded border p-3 space-y-2">
                <div class="flex items-center gap-3 flex-wrap">
                  <div class="w-14 h-14 rounded border flex-shrink-0 overflow-hidden bg-gray-100 flex items-center justify-center">
                    <img v-if="m.imagePath" :src="m.imagePath" alt="" class="max-w-full max-h-full object-contain" />
                    <span v-else class="text-gray-400 text-[10px]">No art</span>
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="font-semibold break-words">
                      {{ m.name }}
                      <span v-if="!m.active" class="ml-1 text-[10px] font-normal text-gray-500">(inactive)</span>
                      <span v-if="m.defeatedAt" class="ml-1 text-[10px] font-normal text-red-600">(defeated)</span>
                      <span v-if="raidBossStatus(m)" class="ml-1 text-[10px] font-normal text-red-600">({{ raidBossStatus(m) }})</span>
                    </div>
                    <div class="text-[11px] text-gray-600 break-words">
                      <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold" :class="RANK_BADGE_CLASS[m.rank]">{{ RANK_LABELS[m.rank] }}</span>
                      <span v-if="m.isRaidBoss" class="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-600 text-white ml-1">🐲 Raid Boss</span> ·
                      {{ m.faction?.name }} · {{ m.battleMode === 'SHARED_POOL' ? 'Shared pool' : 'Per player' }} ·
                      HP {{ m.battleMode === 'SHARED_POOL' ? `${m.currentHp}/${m.maxHp}` : m.maxHp }} ·
                      {{ m.cMoonPointsReward }} cMoon pts · {{ m.rewardCount }} prize row{{ m.rewardCount === 1 ? '' : 's' }} ·
                      {{ m.battleCount }} battle{{ m.battleCount === 1 ? '' : 's' }} fought
                      <span v-if="m.minPriorDefeats > 0"> · requires {{ m.minPriorDefeats }} prior win{{ m.minPriorDefeats === 1 ? '' : 's' }}</span>
                      <span v-if="m.isRaidBoss && m.raidOneTime"> · one-time raid boss</span>
                      <span v-else-if="m.isRaidBoss && m.raidCooldownMinutes > 0"> · {{ formatCooldown(m.raidCooldownMinutes) }} raid cooldown</span>
                    </div>
                  </div>
                  <div class="flex items-center gap-3 flex-shrink-0">
                    <button
                      v-if="(m.battleMode === 'SHARED_POOL' && m.defeatedAt) || !!raidBossStatus(m)"
                      type="button" class="text-indigo-600 hover:underline disabled:opacity-40"
                      :disabled="resettingId === m.id" @click="resetMember(m)"
                    >{{ resettingId === m.id ? 'Reviving…' : 'Revive' }}</button>
                    <button type="button" class="text-purple-600 hover:underline" @click="previewMemberId = m.id">Preview</button>
                    <button
                      v-if="m.isRaidBoss" type="button" class="text-purple-600 hover:underline disabled:opacity-40"
                      :disabled="startingRaidPreviewId === m.id" @click="startRaidPreview(m)"
                      title="Live-test the co-op raid flow — other admins get notified and can join, nothing is real"
                    >{{ startingRaidPreviewId === m.id ? 'Starting…' : 'Preview Raid' }}</button>
                    <button type="button" class="text-indigo-600 hover:underline" @click="startEditMember(m)">Edit</button>
                    <button
                      type="button" class="text-red-600 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                      :disabled="m.hasBattles || deletingMemberId === m.id"
                      :title="m.hasBattles ? 'Has battle history — deactivate instead of deleting' : ''"
                      @click="removeMember(m)"
                    >{{ deletingMemberId === m.id ? 'Deleting…' : 'Delete' }}</button>
                  </div>
                </div>
              </div>
                <p v-if="!loading && !membersInFaction(f.id).length" class="text-gray-500 text-[11px]">No enemies in this faction yet.</p>
              </div>
            </div>
          </div>
          <p v-if="!loading && !factions.length" class="text-gray-500">No enemy factions yet.</p>
        </div>
      </section>
    </div>

    <!-- ── Edit/create special attack modal ────────────────────────── -->
    <div v-if="showSpecialAttackModal" class="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" :aria-label="specialAttackForm.id ? 'Edit special attack' : 'New special attack'">
      <div class="absolute inset-0 bg-black/50" @click="resetSpecialAttackForm"></div>
      <div class="relative bg-white w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-lg shadow-lg flex flex-col overflow-hidden text-xs">
        <div class="flex items-start gap-3 px-4 pt-4 pb-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ specialAttackForm.id ? 'Edit special attack' : 'New special attack' }}</h3>
          <button type="button" class="ml-auto h-7 w-7 shrink-0 grid place-items-center rounded text-gray-500 hover:bg-gray-100" aria-label="Close" @click="resetSpecialAttackForm">✕</button>
        </div>
        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <p v-if="specialAttackFormError" class="text-red-600">{{ specialAttackFormError }}</p>

          <div>
            <label class="block text-xs font-medium mb-1">Name</label>
            <input v-model="specialAttackForm.name" maxlength="60" class="w-full border rounded px-2 py-1" placeholder="e.g. Toxic Bite" />
          </div>
          <div>
            <label class="block text-xs font-medium mb-1">Description (optional, shown in the player's "?" tooltip, {{ specialAttackForm.description.length }}/300)</label>
            <textarea v-model="specialAttackForm.description" maxlength="300" rows="2" class="w-full border rounded px-2 py-1"></textarea>
          </div>
          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Effect</label>
              <select v-model="specialAttackForm.effectType" class="w-full border rounded px-2 py-1">
                <option v-for="t in SPECIAL_ATTACK_EFFECT_TYPES" :key="t" :value="t">{{ SPECIAL_ATTACK_EFFECT_LABELS[t] }}</option>
              </select>
            </div>
            <div v-if="specialAttackForm.effectType !== 'CATCH_ATTEMPT' && specialAttackForm.effectType !== 'TAUNT'" class="w-28 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Amount (1-999)</label>
              <input v-model.number="specialAttackForm.amount" type="number" min="1" max="999" class="w-full border rounded px-2 py-1" />
            </div>
          </div>
          <p class="text-[11px] text-gray-500">{{ SPECIAL_ATTACK_EFFECT_HELP[specialAttackForm.effectType] }}</p>

          <div v-if="specialAttackForm.effectType === 'RAISE_ALLY_ATTACK'" class="w-40">
            <label class="block text-xs font-medium mb-1">Raise duration in a raid, rounds (1-300)</label>
            <input v-model.number="specialAttackForm.raiseDurationRounds" type="number" min="1" max="300" class="w-full border rounded px-2 py-1" />
            <p class="text-[10px] text-gray-500 mt-1">
              In a co-op raid, this attack's raise lasts this many rounds and can't stack with itself or another
              attack-raise — only one can be active for the party at a time. In a solo fight this is ignored; the
              raise still lasts the rest of the battle there.
            </p>
          </div>

          <div v-if="specialAttackForm.effectType === 'REFLECT_DAMAGE'" class="w-40">
            <label class="block text-xs font-medium mb-1">Reflect percent (1-500)</label>
            <input v-model.number="specialAttackForm.reflectPercent" type="number" min="1" max="500" class="w-full border rounded px-2 py-1" />
            <p class="text-[10px] text-gray-500 mt-1">
              What percent of the real damage the enemy deals this round reflects back onto them. Can go above
              100% to hit back harder than they hit. In a raid this can't stack within the same round — if several
              party members all cast it at once, only the first to resolve takes effect.
            </p>
          </div>

          <div v-if="specialAttackForm.effectType === 'SIPHON_HEALTH'" class="w-40">
            <label class="block text-xs font-medium mb-1">Siphon heal percent (1-100)</label>
            <input v-model.number="specialAttackForm.siphonPercent" type="number" min="1" max="100" class="w-full border rounded px-2 py-1" />
            <p class="text-[10px] text-gray-500 mt-1">
              What percent of Amount (the damage this attack deals once it lands) converts into healing for the
              caster. Same raid non-stacking rule as Reflect Damage above.
            </p>
          </div>

          <div v-if="specialAttackForm.effectType === 'POISON_OPPONENT'" class="w-40">
            <label class="block text-xs font-medium mb-1">Poison duration, rounds (1-20)</label>
            <input v-model.number="specialAttackForm.poisonDurationRounds" type="number" min="1" max="20" class="w-full border rounded px-2 py-1" />
            <p class="text-[10px] text-gray-500 mt-1">
              The target takes Amount damage at the end of each round for this many rounds. Re-casting on an
              already-poisoned target refreshes it to this amount/duration rather than stacking a second tick.
            </p>
          </div>

          <label v-if="specialAttackForm.effectType === 'HEAL_SELF' || specialAttackForm.effectType === 'SIPHON_HEALTH' || specialAttackForm.effectType === 'CLEANSE_SELF'" class="flex items-start gap-2">
            <input type="checkbox" v-model="specialAttackForm.healsAllies" class="mt-0.5" />
            <span>
              <span class="text-xs font-medium">Also heals allies in co-op raids</span>
              <p class="text-[10px] text-gray-500 mt-0.5">
                In a solo fight this changes nothing — the caster is always the only one healed/cleansed either way.
                In a raid, off means only the caster is affected; on extends the same to every other alive party
                member too. For Cleanse Self, this only governs the Poison side of the cure — the Paralyze side
                always cures the whole party regardless of this toggle.
              </p>
            </span>
          </label>

          <label v-if="specialAttackForm.effectType === 'REVIVE_ALLY'" class="flex items-start gap-2">
            <input type="checkbox" v-model="specialAttackForm.healsAllies" class="mt-0.5" />
            <span>
              <span class="text-xs font-medium">Revive EVERY knocked-out ally (instead of just one)</span>
              <p class="text-[10px] text-gray-500 mt-0.5">
                Off (default): revives one random currently knocked-out ally. On: revives every knocked-out ally on
                the caster's own side at once — much stronger, especially against an enemy with multiple specials
                landing per round. Either way the revived ally (or allies) comes back with Amount HP (capped at
                their own max HP) and sits out the round they were revived in, same as anyone else who couldn't
                submit an action that round.
              </p>
            </span>
          </label>

          <label v-if="specialAttackForm.effectType === 'CLEANSE_SELF'" class="flex items-start gap-2">
            <input type="checkbox" v-model="specialAttackForm.cleanseAlsoHeals" class="mt-0.5" />
            <span>
              <span class="text-xs font-medium">Also heals for Amount HP</span>
              <p class="text-[10px] text-gray-500 mt-0.5">
                Off (default) makes this a pure status cure with no HP change. On also heals whoever's poison just
                got cleared (self, or the whole party if "Also heals allies" above is on) by Amount HP.
              </p>
            </span>
          </label>

          <label class="flex items-start gap-2">
            <input type="checkbox" v-model="specialAttackForm.playerChoice" class="mt-0.5" />
            <span>
              <span class="text-xs font-medium">Player Choice</span>
              <p class="text-[10px] text-gray-500 mt-0.5">
                Lets a player pick this attack for themselves (in their own settings page), overriding whichever
                special attack their cMoon has assigned — the "choose cMoon special attack" button there only
                offers attacks with this on.
              </p>
            </span>
          </label>

          <label class="flex items-start gap-2">
            <input type="checkbox" v-model="specialAttackForm.pvpEligible" class="mt-0.5" />
            <span>
              <span class="text-xs font-medium">PvP eligible</span>
              <p class="text-[10px] text-gray-500 mt-0.5">
                On (default) lets this attack fire in cMoon PvP matches. Turn off to pull a specific
                attack from PvP without touching its solo/raid balance — values here (especially
                Amount/Required hit streak) were tuned for a boss fight, which can be very different
                from PvP's symmetric player-vs-player scale.
              </p>
            </span>
          </label>

          <div class="flex gap-2">
            <div class="w-44 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Required hit streak (1-10)</label>
              <input v-model.number="specialAttackForm.requiredHitStreak" type="number" min="1" max="10" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                Consecutive landed hits needed to charge this attack (replaces the old fixed "3 hits"). A captain's
                presence in a raid still lowers this by 1 on top, same as before.
              </p>
            </div>
            <div v-if="specialAttackForm.effectType !== 'CATCH_ATTEMPT'" class="w-40 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Accuracy percent (0-100)</label>
              <input v-model.number="specialAttackForm.accuracyPercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                Chance this attack actually lands once fired. 100 (default) always lands, same as every attack
                before this existed.
              </p>
            </div>
            <p v-else class="text-[10px] text-gray-500 flex-1">
              No Amount or Accuracy for this effect — the only roll is the target enemy's own catch rate (set
              on its own member page).
            </p>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Sound (optional, MP3/OGG/WAV, max 3MB)</label>
            <div class="flex items-center gap-4 flex-wrap">
              <audio v-if="specialAttackSavedSoundPath" :src="specialAttackSavedSoundPath" controls class="h-8" style="max-width: 220px;" />
              <span v-else class="text-[10px] text-gray-400">No sound</span>
              <div class="space-y-2 flex-1 min-w-[200px]">
                <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="block w-full" @change="onSpecialAttackSoundFile" />
                <p class="text-[10px] text-gray-500">Plays the instant this attack fires, for whichever side cast it.</p>
                <p v-if="specialAttackSoundError" class="text-red-600">{{ specialAttackSoundError }}</p>
                <button
                  v-if="specialAttackForm.id" type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  :disabled="!specialAttackPendingSoundFile || specialAttackUploadingSound" @click="uploadSpecialAttackSound"
                >{{ specialAttackUploadingSound ? 'Uploading…' : 'Upload sound' }}</button>
                <p v-else-if="specialAttackPendingSoundFile" class="text-[11px] text-gray-500">Uploads together with "Create attack" below.</p>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-3 flex-wrap pt-1">
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="specialAttackSaving" @click="saveSpecialAttack"
            >{{ specialAttackSaving ? 'Saving…' : (specialAttackForm.id ? 'Save changes' : 'Create attack') }}</button>
            <button type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50" @click="resetSpecialAttackForm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
    <!-- ── Edit/create quick-chat message modal ─────────────────────── -->
    <div v-if="showQuickChatModal" class="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" :aria-label="quickChatForm.id ? 'Edit quick-chat message' : 'New quick-chat message'">
      <div class="absolute inset-0 bg-black/50" @click="resetQuickChatForm"></div>
      <div class="relative bg-white w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-md sm:rounded-lg shadow-lg flex flex-col overflow-hidden text-xs">
        <div class="flex items-start gap-3 px-4 pt-4 pb-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ quickChatForm.id ? 'Edit quick-chat message' : 'New quick-chat message' }}</h3>
          <button type="button" class="ml-auto h-7 w-7 shrink-0 grid place-items-center rounded text-gray-500 hover:bg-gray-100" aria-label="Close" @click="resetQuickChatForm">✕</button>
        </div>
        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <p v-if="quickChatFormError" class="text-red-600">{{ quickChatFormError }}</p>

          <div>
            <label class="block text-xs font-medium mb-1">Text ({{ quickChatForm.text.length }}/{{ QUICK_CHAT_TEXT_MAX_LENGTH }})</label>
            <input
              v-model="quickChatForm.text" :maxlength="QUICK_CHAT_TEXT_MAX_LENGTH" class="w-full border rounded px-2 py-1"
              placeholder="e.g. I need heals!"
            />
            <p class="text-[10px] text-gray-500 mt-1">Kept short on purpose — this renders as a button and as a fading on-screen bubble, on phones too.</p>
          </div>
          <div class="w-28">
            <label class="block text-xs font-medium mb-1">Sort order</label>
            <input v-model.number="quickChatForm.sortOrder" type="number" class="w-full border rounded px-2 py-1" />
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">cMoons</label>
            <p class="text-[10px] text-gray-500 mb-1">
              Leave every box unchecked to offer this line to every cMoon (and players not on a
              team) — the default. Check specific cMoons to restrict it to just them.
            </p>
            <div class="border rounded p-2 max-h-40 overflow-y-auto space-y-1">
              <label v-for="c in cmoonTeams" :key="c.id" class="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" :value="c.id" v-model="quickChatForm.cMoonIds" />
                <span class="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0" :style="{ background: c.color }"></span>
                <span>{{ c.name }}</span>
              </label>
              <p v-if="!cmoonTeams.length" class="text-gray-500">No cMoons configured yet.</p>
            </div>
          </div>

          <div>
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" v-model="quickChatForm.captainOnly" />
              <span class="text-xs font-medium">Captains only</span>
            </label>
            <p class="text-[10px] text-gray-500 mt-1">
              Only a player currently captaining a cMoon may send this line — of the cMoons
              checked above, or of ANY cMoon if none are checked.
            </p>
          </div>

          <div class="flex items-center gap-3 flex-wrap pt-1">
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="quickChatSaving" @click="saveQuickChat"
            >{{ quickChatSaving ? 'Saving…' : (quickChatForm.id ? 'Save changes' : 'Create message') }}</button>
            <button type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50" @click="resetQuickChatForm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
    <!-- ── Edit/create element modal ────────────────────────────────── -->
    <div v-if="showElementModal" class="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" :aria-label="elementForm.id ? 'Edit element' : 'New element'">
      <div class="absolute inset-0 bg-black/50" @click="resetElementForm"></div>
      <div class="relative bg-white w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-md sm:rounded-lg shadow-lg flex flex-col overflow-hidden text-xs">
        <div class="flex items-start gap-3 px-4 pt-4 pb-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ elementForm.id ? 'Edit element' : 'New element' }}</h3>
          <button type="button" class="ml-auto h-7 w-7 shrink-0 grid place-items-center rounded text-gray-500 hover:bg-gray-100" aria-label="Close" @click="resetElementForm">✕</button>
        </div>
        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <p v-if="elementFormError" class="text-red-600">{{ elementFormError }}</p>

          <div class="flex gap-2 flex-wrap">
            <div class="flex-1 min-w-[160px]">
              <label class="block text-xs font-medium mb-1">Name</label>
              <input v-model="elementForm.name" maxlength="40" class="w-full border rounded px-2 py-1" placeholder="e.g. Fire" />
            </div>
            <div class="w-28 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Color</label>
              <input v-model="elementForm.color" type="color" class="w-full border rounded px-2 py-1 h-[34px]" />
            </div>
            <div class="w-28 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Sort order</label>
              <input v-model.number="elementForm.sortOrder" type="number" class="w-full border rounded px-2 py-1" />
            </div>
          </div>

          <label class="flex items-start gap-2">
            <input type="checkbox" v-model="elementForm.playerChoice" class="mt-0.5" />
            <span>
              <span class="text-xs font-medium">Player Choice</span>
              <p class="text-[10px] text-gray-500 mt-0.5">
                Lets a player pick this element for themselves in their own settings page — the picker there only
                offers elements with this on.
              </p>
            </span>
          </label>

          <div class="flex items-center gap-3 flex-wrap pt-1">
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="elementSaving" @click="saveElement"
            >{{ elementSaving ? 'Saving…' : (elementForm.id ? 'Save changes' : 'Create element') }}</button>
            <button type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50" @click="resetElementForm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
    <!-- ── Edit/create faction modal ───────────────────────────────── -->
    <div v-if="showFactionModal" class="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" :aria-label="factionForm.id ? 'Edit faction' : 'New faction'">
      <div class="absolute inset-0 bg-black/50" @click="resetFactionForm"></div>
      <div class="relative bg-white w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-lg shadow-lg flex flex-col overflow-hidden text-xs">
        <div class="flex items-start gap-3 px-4 pt-4 pb-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ factionForm.id ? 'Edit faction' : 'New faction' }}</h3>
          <button type="button" class="ml-auto h-7 w-7 shrink-0 grid place-items-center rounded text-gray-500 hover:bg-gray-100" aria-label="Close" @click="resetFactionForm">✕</button>
        </div>
        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <p v-if="factionFormError" class="text-red-600">{{ factionFormError }}</p>

          <div>
            <label class="block text-xs font-medium mb-1">Name</label>
            <input v-model="factionForm.name" maxlength="60" class="w-full border rounded px-2 py-1" placeholder="e.g. The Void Syndicate" />
          </div>
          <div>
            <label class="block text-xs font-medium mb-1">Description (optional, {{ factionForm.description.length }}/500)</label>
            <textarea v-model="factionForm.description" maxlength="500" rows="2" class="w-full border rounded px-2 py-1"></textarea>
          </div>
          <div class="flex gap-2">
            <div class="w-24 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Order</label>
              <input v-model.number="factionForm.sortOrder" type="number" class="w-full border rounded px-2 py-1" />
            </div>
            <div class="flex items-end pb-1.5">
              <label class="flex items-center gap-2">
                <input type="checkbox" v-model="factionForm.active" />
                <span class="text-xs font-medium">Active</span>
              </label>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Appear effect (optional)</label>
            <select v-model="factionForm.appearEffectId" class="w-full border rounded px-2 py-1">
              <option value="">No effect — popup shows immediately</option>
              <option v-for="fx in joinEffects" :key="fx.id" :value="fx.id">{{ fx.name }}</option>
            </select>
            <p class="text-[10px] text-gray-500 mt-1">
              Full-screen effect played the moment the battle popup first offers a member of this faction. Built in
              <NuxtLink to="/admin/cMoonJoinEffects" class="text-indigo-600 hover:underline">Manage cMoon Join Effects</NuxtLink>.
            </p>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Special attack (optional)</label>
            <select v-model="factionForm.specialAttackId" class="w-full border rounded px-2 py-1">
              <option value="">None — this faction's NPCs never fire one</option>
              <option v-for="a in specialAttacks" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select>
            <p class="text-[10px] text-gray-500 mt-1">
              Every member of this faction charges and fires this one attack after landing 3 consecutive hits on a
              player. Built above in "Manage Special Attacks".
            </p>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Default map (optional)</label>
            <select v-model="factionForm.defaultMapId" class="w-full border rounded px-2 py-1">
              <option value="">None — raids roll a map from the random pool</option>
              <option v-for="m in enemyMaps" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
            <p class="text-[10px] text-gray-500 mt-1">
              Every raid against a member of this faction uses this map, unless that specific boss has
              its own override map set below. Built in
              <NuxtLink to="/admin/cMoonEnemyMaps" class="text-indigo-600 hover:underline">Manage cMoon Enemy Maps</NuxtLink>.
            </p>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Banner (optional, static or animated GIF)</label>
            <div class="flex items-center gap-4 flex-wrap">
              <div class="w-32 h-[42px] bg-gray-100 border rounded flex items-center justify-center overflow-hidden shrink-0">
                <img v-if="factionPreviewImageSrc" :src="factionPreviewImageSrc" alt="" class="w-full h-full object-cover" />
                <span v-else class="text-gray-400 text-[10px]">No banner</span>
              </div>
              <div class="space-y-2 flex-1 min-w-[200px]">
                <input type="file" accept="image/png,image/jpeg,.jpg,.jpeg,.png,image/webp,.webp,image/gif,.gif" class="block w-full" @change="onFactionFile" />
                <p class="text-[10px] text-gray-500">PNG, JPEG, WEBP, or animated GIF. Max 5MB. Cropped to fill a 3:1 banner.</p>
                <p v-if="factionImageError" class="text-red-600">{{ factionImageError }}</p>
                <button
                  v-if="factionForm.id" type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  :disabled="!factionPendingFile || factionUploadingImage" @click="uploadFactionImage"
                >{{ factionUploadingImage ? 'Uploading…' : 'Upload banner' }}</button>
                <p v-else class="text-[11px] text-gray-500">Picking a file here uploads it together with "Create faction" below.</p>
              </div>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Battle music (optional, MP3/OGG/WAV, max 3MB)</label>
            <div class="flex items-center gap-4 flex-wrap">
              <audio v-if="factionSavedMusicPath" :src="factionSavedMusicPath" controls class="h-8" style="max-width: 240px;" />
              <span v-else class="text-[10px] text-gray-400">No music</span>
              <div class="space-y-2 flex-1 min-w-[200px]">
                <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="block w-full" @change="onFactionMusicFile" />
                <p class="text-[10px] text-gray-500">Loops for as long as a player is fighting any member of this faction.</p>
                <p v-if="factionMusicError" class="text-red-600">{{ factionMusicError }}</p>
                <button
                  v-if="factionForm.id" type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  :disabled="!factionPendingMusicFile || factionUploadingMusic" @click="uploadFactionMusic"
                >{{ factionUploadingMusic ? 'Uploading…' : 'Upload music' }}</button>
                <p v-else-if="factionPendingMusicFile" class="text-[11px] text-gray-500">Uploads together with "Create faction" below.</p>
              </div>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Default battle sounds (optional, MP3/OGG/WAV, max 3MB each)</label>
            <p class="text-[10px] text-gray-500 mb-2">
              Used by any member of this faction that hasn't uploaded its own sound for that moment — a member's
              own upload always overrides this.
            </p>
            <div class="space-y-2">
              <div v-for="slot in FACTION_SOUND_SLOTS" :key="slot.key" class="border rounded p-2 flex items-center gap-3 flex-wrap">
                <div class="w-40 flex-shrink-0">
                  <div class="font-medium">{{ slot.label }}</div>
                  <div class="text-[10px] text-gray-500">{{ slot.help }}</div>
                </div>
                <audio v-if="factionSoundState[slot.key].savedPath" :src="factionSoundState[slot.key].savedPath" controls class="h-8 flex-shrink-0" style="max-width: 220px;" />
                <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No default sound</span>
                <div class="space-y-1 flex-1 min-w-[180px]">
                  <input
                    type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="block w-full text-[11px]"
                    @change="onFactionSoundFile(slot.key, $event)"
                  />
                  <p v-if="factionSoundState[slot.key].error" class="text-red-600">{{ factionSoundState[slot.key].error }}</p>
                  <button
                    v-if="factionForm.id" type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    :disabled="!factionSoundState[slot.key].pendingFile || factionSoundState[slot.key].uploading" @click="uploadFactionSound(slot.key)"
                  >{{ factionSoundState[slot.key].uploading ? 'Uploading…' : 'Upload' }}</button>
                  <p v-else-if="factionSoundState[slot.key].pendingFile" class="text-[11px] text-gray-500">Uploads together with "Create faction" below.</p>
                </div>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-3 flex-wrap pt-1">
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="factionSaving" @click="saveFaction"
            >{{ factionSaving ? 'Saving…' : (factionForm.id ? 'Save changes' : 'Create faction') }}</button>
            <button type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50" @click="resetFactionForm">Cancel</button>
          </div>

          <!-- Taunts can only attach to an already-created faction (needs its id) -->
          <div v-if="factionForm.id" class="pt-2 border-t space-y-3">
            <div v-for="group in TAUNT_TRIGGER_GROUPS" :key="group.key">
              <h4 class="font-semibold text-xs">{{ group.label }}</h4>
              <p class="text-[10px] text-gray-500 mb-1">{{ group.help }}</p>
              <div v-if="factionTauntsByTrigger[group.key].length" class="space-y-1">
                <div v-for="t in factionTauntsByTrigger[group.key]" :key="t.id" class="border rounded p-2 space-y-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <label class="flex items-center gap-1 flex-shrink-0">
                      <input type="checkbox" :checked="t.active" @change="toggleTauntActive(t, $event.target.checked)" />
                      <span class="text-[10px]">Active</span>
                    </label>
                    <template v-if="tauntRowState[t.id]?.editingText">
                      <input
                        v-model="tauntRowState[t.id].textDraft" maxlength="200"
                        class="flex-1 min-w-[120px] border rounded px-1.5 py-0.5 text-[11px]"
                      />
                      <button
                        type="button" class="text-indigo-600 hover:underline text-[11px] flex-shrink-0"
                        :disabled="tauntRowState[t.id].savingEdit" @click="saveTauntText(t)"
                      >{{ tauntRowState[t.id].savingEdit ? 'Saving…' : 'Save' }}</button>
                      <button type="button" class="text-gray-500 hover:underline text-[11px] flex-shrink-0" @click="cancelTauntTextEdit(t)">Cancel</button>
                    </template>
                    <template v-else>
                      <span class="flex-1 min-w-0 break-words text-[11px]">{{ t.text }}</span>
                      <button type="button" class="text-indigo-600 hover:underline text-[11px] flex-shrink-0" @click="startTauntTextEdit(t)">Edit</button>
                    </template>
                    <button
                      type="button" class="text-red-600 hover:underline text-[11px] flex-shrink-0"
                      :disabled="tauntRowState[t.id]?.deleting" @click="removeTaunt(t)"
                    >{{ tauntRowState[t.id]?.deleting ? 'Removing…' : 'Remove' }}</button>
                  </div>
                  <div class="flex items-center gap-2 flex-wrap pl-5">
                    <audio v-if="t.soundPath" :src="t.soundPath" controls class="h-7 flex-shrink-0" style="max-width: 200px;" />
                    <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No sound</span>
                    <input
                      type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
                      class="text-[10px] flex-1 min-w-[140px]" @change="onTauntSoundFile(t.id, $event)"
                    />
                    <button
                      type="button" class="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                      :disabled="!tauntRowState[t.id]?.pendingSoundFile || tauntRowState[t.id]?.uploadingSound"
                      @click="uploadTauntSound(t.id)"
                    >{{ tauntRowState[t.id]?.uploadingSound ? 'Uploading…' : 'Upload' }}</button>
                  </div>
                  <p v-if="tauntRowState[t.id]?.error" class="text-red-600 text-[10px] pl-5">{{ tauntRowState[t.id].error }}</p>
                </div>
              </div>
              <p v-else class="text-gray-500 text-[11px]">None yet.</p>
            </div>

            <div class="border rounded p-2 space-y-2 bg-gray-50">
              <h5 class="font-semibold text-[11px]">New taunt</h5>
              <p v-if="tauntFormError" class="text-red-600 text-[11px]">{{ tauntFormError }}</p>
              <div class="flex gap-2">
                <select v-model="tauntForm.trigger" class="border rounded px-2 py-1 text-[11px] w-28 flex-shrink-0">
                  <option v-for="group in TAUNT_TRIGGER_GROUPS" :key="group.key" :value="group.key">{{ group.label }}</option>
                </select>
                <input
                  v-model="tauntForm.text" maxlength="200" class="flex-1 border rounded px-2 py-1 text-[11px]"
                  placeholder="e.g. You call that a punch?"
                />
              </div>
              <button
                type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                :disabled="tauntSaving" @click="addTaunt"
              >{{ tauntSaving ? 'Adding…' : 'Add taunt' }}</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Edit/create enemy member modal ──────────────────────────── -->
    <div v-if="showMemberModal" class="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" :aria-label="memberForm.id ? 'Edit member' : 'New member'">
      <div class="absolute inset-0 bg-black/50" @click="resetMemberForm"></div>
      <div class="relative bg-white w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-lg shadow-lg flex flex-col overflow-hidden text-xs">
        <div class="flex items-start gap-3 px-4 pt-4 pb-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ memberForm.id ? 'Edit member' : 'New member' }}</h3>
          <button type="button" class="ml-auto h-7 w-7 shrink-0 grid place-items-center rounded text-gray-500 hover:bg-gray-100" aria-label="Close" @click="resetMemberForm">✕</button>
        </div>
        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <p v-if="memberFormError" class="text-red-600">{{ memberFormError }}</p>

          <div>
            <label class="block text-xs font-medium mb-1">Faction</label>
            <select v-model="memberForm.factionId" class="w-full border rounded px-2 py-1">
              <option value="" disabled>Select a faction…</option>
              <option v-for="f in factions" :key="f.id" :value="f.id">{{ f.name }}</option>
            </select>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Name</label>
            <input v-model="memberForm.name" maxlength="60" class="w-full border rounded px-2 py-1" placeholder="e.g. Grim Sentinel" />
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Battle mode</label>
            <select v-model="memberForm.battleMode" class="w-full border rounded px-2 py-1" :disabled="editingMemberHasBattles">
              <option value="PER_PLAYER">Per player — every player fights their own fresh copy</option>
              <option value="SHARED_POOL">Shared pool — all players chip away at one HP total</option>
            </select>
            <p v-if="editingMemberHasBattles" class="text-[11px] text-gray-500 mt-1">Can't change once this enemy has been fought.</p>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Rank</label>
            <select v-model="memberForm.rank" class="w-full border rounded px-2 py-1" :disabled="editingMemberHasBattles">
              <option v-for="r in RANKS" :key="r" :value="r">{{ RANK_LABELS[r] }}</option>
            </select>
            <p class="text-[11px] text-gray-500 mt-1">Cosmetic tier badge shown to admins and players — doesn't affect HP, crit chance, or rewards, but achievements can require wins by rank.</p>
            <p v-if="editingMemberHasBattles" class="text-[11px] text-gray-500 mt-1">Can't change once this enemy has been fought — rank-scoped achievements count wins against the member's current rank.</p>
          </div>

          <div v-if="memberForm.rank === 'FINAL_BOSS'" class="border rounded p-2 space-y-2 bg-red-50/50">
            <label class="flex items-center gap-2">
              <input type="checkbox" v-model="memberForm.isRaidBoss" />
              <span class="text-xs font-medium">Group raid boss</span>
            </label>
            <p class="text-[11px] text-gray-500">
              The first eligible player to encounter this boss can start a raid instead of fighting solo: other eligible
              players from any cMoon get a join window to join before it auto-starts (configurable below and in the
              cMoons page's Raid Settings), everyone sees each other's moves live, and a party win grants the same
              shared prize to everyone who joined.
            </p>
            <div v-if="memberForm.isRaidBoss">
              <label class="block text-[11px] font-medium mb-1">Discord announcement (optional)</label>
              <textarea
                v-model="memberForm.raidAnnouncementText" rows="2" maxlength="500"
                class="w-full border rounded px-2 py-1 text-xs"
                placeholder="🚨 A raid boss ({enemy}) is being fought in {cmoon}! Up to 4 members can join the fight."
              ></textarea>
              <p class="text-[10px] text-gray-500 mt-1">Posted the moment a raid starts. {cmoon} and {enemy} are replaced automatically. Leave blank to use the default wording above.</p>
            </div>
            <div v-if="memberForm.isRaidBoss" class="pt-1">
              <label class="flex items-center gap-2">
                <input type="checkbox" v-model="memberForm.raidOneTime" />
                <span class="text-[11px] font-medium">One-time raid boss</span>
              </label>
              <p class="text-[10px] text-gray-500 mt-1">
                Once defeated, this boss can never be raided again until an admin hits "Revive" below — overrides the
                cooldown, if one is also set.
              </p>
            </div>
            <div v-if="memberForm.isRaidBoss && !memberForm.raidOneTime">
              <label class="block text-[11px] font-medium mb-1">Raid cooldown after a win, in minutes (0-43200)</label>
              <input v-model.number="memberForm.raidCooldownMinutes" type="number" min="0" max="43200" class="w-full border rounded px-2 py-1 text-xs" />
              <p class="text-[10px] text-gray-500 mt-1">0 means it can be raided again immediately. Automatically becomes raidable again once the cooldown passes — no admin action needed.</p>
            </div>
            <div v-if="memberForm.isRaidBoss">
              <label class="block text-[11px] font-medium mb-1">Max participants (1-8)</label>
              <input v-model.number="memberForm.maxParticipants" type="number" min="1" max="8" class="w-full border rounded px-2 py-1 text-xs" />
              <p class="text-[10px] text-gray-500 mt-1">How many players this raid's party can hold. Changing this only affects raids started after you save.</p>
            </div>
            <div v-if="memberForm.isRaidBoss">
              <label class="block text-[11px] font-medium mb-1">Round limit (50-10000)</label>
              <input v-model.number="memberForm.raidRoundLimit" type="number" min="50" max="10000" class="w-full border rounded px-2 py-1 text-xs" />
              <p class="text-[10px] text-gray-500 mt-1">
                If the raid reaches this many rounds with neither side defeated, it ends with no clear winner.
                Changing this only affects raids started after you save.
              </p>
            </div>
            <div v-if="memberForm.isRaidBoss" class="pt-1">
              <label class="flex items-center gap-2">
                <input type="checkbox" v-model="memberForm.windUpEnabled" />
                <span class="text-[11px] font-medium">Wind-up / telegraph moves</span>
              </label>
              <p class="text-[10px] text-gray-500 mt-1">
                When on, this boss can telegraph an incoming high/low attack (configured below) that the whole
                party can block for a bonus. Requires at least one move configured below to actually fire.
              </p>
            </div>
            <div v-if="memberForm.isRaidBoss" class="pt-1">
              <label class="block text-[11px] font-medium mb-1">Override map (optional)</label>
              <select v-model="memberForm.overrideMapId" class="w-full border rounded px-2 py-1 text-xs">
                <option value="">None — uses the faction's default map, or the random pool</option>
                <option v-for="m in enemyMaps" :key="m.id" :value="m.id">{{ m.name }}</option>
              </select>
              <p class="text-[10px] text-gray-500 mt-1">
                Wins outright over the faction's own default map — whenever this boss is raided, this map
                always shows up. Built in
                <NuxtLink to="/admin/cMoonEnemyMaps" class="text-indigo-600 hover:underline">Manage cMoon Enemy Maps</NuxtLink>.
              </p>
            </div>

            <div class="pt-2 border-t">
              <p class="text-xs font-semibold mb-2">Epic feel — long-fight escalation (all optional, independent of each other)</p>

              <div class="pt-1">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidPhasesEnabled" />
                  <span class="text-[11px] font-medium">HP-phase breakpoints</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">Crossing 75% / 50% / 25% HP permanently ramps up the boss's attack chance and damage, and opens a brief party damage "stagger" window.</p>
                <div v-if="memberForm.raidPhasesEnabled" class="grid grid-cols-2 gap-2 mt-1">
                  <div><label class="block text-[10px] mb-0.5">Attack-chance step (0-100)</label><input v-model.number="memberForm.raidPhaseAttackChanceStep" type="number" min="0" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Base-damage step (0-100)</label><input v-model.number="memberForm.raidPhaseBaseDamageStep" type="number" min="0" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Stagger rounds (0-20)</label><input v-model.number="memberForm.raidPhaseStaggerRounds" type="number" min="0" max="20" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Stagger damage bonus (0-50)</label><input v-model.number="memberForm.raidPhaseStaggerDamageBonus" type="number" min="0" max="50" class="w-full border rounded px-2 py-1 text-xs" /></div>
                </div>
              </div>

              <div class="pt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidMomentumEnabled" />
                  <span class="text-[11px] font-medium">Momentum / overdrive meter</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">Cumulative landed party hits build toward a temporary damage-boost window — never resets except by charging.</p>
                <div v-if="memberForm.raidMomentumEnabled" class="grid grid-cols-2 gap-2 mt-1">
                  <div><label class="block text-[10px] mb-0.5">Hits to charge (1-1000)</label><input v-model.number="memberForm.raidMomentumHitsToCharge" type="number" min="1" max="1000" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Damage bonus (0-50)</label><input v-model.number="memberForm.raidMomentumDamageBonus" type="number" min="0" max="50" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Duration, rounds (1-50)</label><input v-model.number="memberForm.raidMomentumDurationRounds" type="number" min="1" max="50" class="w-full border rounded px-2 py-1 text-xs" /></div>
                </div>
              </div>

              <div class="pt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidEnrageEnabled" />
                  <span class="text-[11px] font-medium">Boss enrage timer</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">After this many rounds, the boss permanently gets meaner once — independent of its HP. Keeps a slow, cautious fight from dragging forever.</p>
                <div v-if="memberForm.raidEnrageEnabled" class="grid grid-cols-2 gap-2 mt-1">
                  <div><label class="block text-[10px] mb-0.5">Rounds before enrage (1-10000)</label><input v-model.number="memberForm.raidEnrageAfterRounds" type="number" min="1" max="10000" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Attack-chance step (0-100)</label><input v-model.number="memberForm.raidEnrageAttackChanceStep" type="number" min="0" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Base-damage step (0-100)</label><input v-model.number="memberForm.raidEnrageBaseDamageStep" type="number" min="0" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                </div>
              </div>

              <div class="pt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidUltimateEnabled" />
                  <span class="text-[11px] font-medium">Scripted ultimate</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">A periodic bigger AoE hit on the whole party, telegraphed a few rounds in advance for atmosphere — fires on a fixed round cadence regardless of HP or actions.</p>
                <div v-if="memberForm.raidUltimateEnabled" class="grid grid-cols-2 gap-2 mt-1">
                  <div><label class="block text-[10px] mb-0.5">Fires every N rounds (2-10000)</label><input v-model.number="memberForm.raidUltimateEveryRounds" type="number" min="2" max="10000" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Base damage (1-100)</label><input v-model.number="memberForm.raidUltimateBaseDamage" type="number" min="1" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Telegraph rounds ahead (1-10)</label><input v-model.number="memberForm.raidUltimateTelegraphRounds" type="number" min="1" max="10" class="w-full border rounded px-2 py-1 text-xs" /></div>
                </div>
                <p v-if="memberForm.raidUltimateEnabled && memberForm.raidUltimateTelegraphRounds >= memberForm.raidUltimateEveryRounds" class="text-[10px] text-red-600 mt-1">Telegraph rounds must be fewer than the round interval.</p>
              </div>

              <div class="pt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidTeamComboEnabled" />
                  <span class="text-[11px] font-medium">Team-combo burst</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">When enough of the party lands a hit in the same round, pays out bonus damage on top — rewards everyone timing it together.</p>
                <div v-if="memberForm.raidTeamComboEnabled" class="grid grid-cols-2 gap-2 mt-1">
                  <div><label class="block text-[10px] mb-0.5">Min. hitters this round (2-8)</label><input v-model.number="memberForm.raidTeamComboMinHitters" type="number" min="2" max="8" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Bonus damage (1-100)</label><input v-model.number="memberForm.raidTeamComboBonusDamage" type="number" min="1" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                </div>
              </div>

              <div class="pt-2">
                <label class="block text-[11px] font-medium mb-1">Flat party damage bonus (0-50)</label>
                <input v-model.number="memberForm.raidDamageBonus" type="number" min="0" max="50" class="w-full border rounded px-2 py-1 text-xs" />
                <p class="text-[10px] text-gray-500 mt-1">Always-on tier-scaled bonus damage for the whole party against this one boss — 0 means no bonus.</p>
              </div>

              <div class="pt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidMilestonesEnabled" />
                  <span class="text-[11px] font-medium">HP-milestone celebration bursts</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">Purely cosmetic — announces when the boss drops under 90/75/50/25/10% HP. No gameplay effect.</p>
              </div>

              <div class="pt-2 border-t mt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidSizeScalingEnabled" />
                  <span class="text-[11px] font-medium">Scale down for smaller parties</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">
                  Addresses "waiting for a full party takes too long" / "starting below the limit is too hard": shrinks this boss's
                  HP, cMoon points, and every non-gated prize's drop chance together, the fewer players are actually in the party
                  when combat starts versus the max participants above. A full party always gets 100% either way.
                </p>
                <div v-if="memberForm.raidSizeScalingEnabled" class="mt-1">
                  <label class="block text-[10px] mb-0.5">Minimum % at party size 1 (1-100)</label>
                  <input v-model.number="memberForm.raidSizeScalingMinPercent" type="number" min="1" max="100" class="w-24 border rounded px-2 py-1 text-xs" />
                </div>
              </div>

              <div class="pt-2 border-t mt-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="memberForm.raidDifficultyTiersEnabled" />
                  <span class="text-[11px] font-medium">Let players choose Easy/Medium/Hard</span>
                </label>
                <p class="text-[10px] text-gray-500 mt-1">
                  Whoever starts the raid picks a difficulty for the whole lobby. Each tier's percent scales this boss's HP,
                  cMoon points, and every non-gated prize's drop chance the same way "Scale down for smaller parties" above
                  does — the two STACK, so a half-full party at Easy is Easy's own percent times the party-size percent, not
                  just whichever is lower. Off by default; a boss with this off is fought exactly as before, at one flat
                  difficulty.
                </p>
                <div v-if="memberForm.raidDifficultyTiersEnabled" class="grid grid-cols-3 gap-2 mt-1">
                  <div><label class="block text-[10px] mb-0.5">Easy %</label><input v-model.number="memberForm.raidDifficultyEasyPercent" type="number" min="1" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Medium %</label><input v-model.number="memberForm.raidDifficultyMediumPercent" type="number" min="1" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                  <div><label class="block text-[10px] mb-0.5">Hard %</label><input v-model.number="memberForm.raidDifficultyHardPercent" type="number" min="1" max="100" class="w-full border rounded px-2 py-1 text-xs" /></div>
                </div>
              </div>
            </div>
          </div>
          <p v-else-if="memberForm.isRaidBoss" class="text-[11px] text-amber-600">This member is marked as a raid boss but is no longer Final Boss rank — switch it back to Final Boss to keep raid mode, or it will be turned off on save.</p>

          <div>
            <label class="block text-xs font-medium mb-1">Min. personal wins to unlock (0-100000)</label>
            <input v-model.number="memberForm.minPriorDefeats" type="number" min="0" max="100000" class="w-full border rounded px-2 py-1" />
            <p class="text-[11px] text-gray-500 mt-1">This player's OWN lifetime cMoon Enemy Battle win count, not the team's or the server's — 0 means anyone can encounter this enemy. Safe to change anytime.</p>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Occurrence weight (1-100)</label>
            <input v-model.number="memberForm.occurrencePercent" type="number" min="1" max="100" class="w-full border rounded px-2 py-1" />
            <p class="text-[11px] text-gray-500 mt-1">
              A RELATIVE weight against whichever other eligible enemies are offered alongside this one in the
              same roll — not a probability out of 100, and it doesn't need to sum to 100 across your roster. An
              enemy at 90 is offered roughly 9x as often as one at 10 in the same roll. Every enemy defaults to
              50, so leaving this alone keeps the roll exactly as even as it's always been.
            </p>
          </div>

          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Max HP (1-10000)</label>
              <input v-model.number="memberForm.maxHp" type="number" min="1" max="10000" class="w-full border rounded px-2 py-1" />
            </div>
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">cMoon points on win (0-5000)</label>
              <input v-model.number="memberForm.cMoonPointsReward" type="number" min="0" max="5000" class="w-full border rounded px-2 py-1" />
            </div>
          </div>

          <div class="border rounded p-2 space-y-2 bg-blue-50/50">
            <label class="flex items-center gap-2">
              <input type="checkbox" v-model="memberForm.catchable" />
              <span class="text-xs font-medium">Catchable (solo battles only)</span>
            </label>
            <p class="text-[11px] text-gray-500">
              Lets a player assigned a "Throw Pokeball" special attack (effect type CATCH_ATTEMPT, set up
              under Special Attacks below) capture this enemy instead of defeating it — ends the fight
              immediately with its own music/modal and its own "Capture rewards" drop table further down,
              not the normal win rewards. Solo battles only; a raid boss or PvP never honors this.
            </p>
            <div v-if="memberForm.catchable">
              <label class="block text-[11px] font-medium mb-1">Catch rate (0-100%)</label>
              <input v-model.number="memberForm.catchRatePercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1 text-xs" />
              <p class="text-[10px] text-gray-500 mt-1">The chance a fired Throw Pokeball actually captures this enemy.</p>
            </div>
            <p v-else class="text-[10px] text-gray-500">Catch rate is grayed out and forced to 0 while this is off.</p>
          </div>

          <div v-if="memberForm.isRaidBoss" class="pt-1">
            <div class="flex items-center gap-2 mb-2">
              <label class="text-[11px] font-medium">Target win rate</label>
              <input
                v-model.number="autoBalanceTargetWinRate" type="number" min="1" max="99"
                class="w-16 border rounded px-2 py-1 text-xs"
              />
              <span class="text-[10px] text-gray-500">1-99%</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50"
                :disabled="!memberForm.maxHp || autoBalancing" @click="autoBalanceDifficulty"
              >{{ autoBalancing ? 'Calculating…' : 'Automate difficulty' }}</button>
            </div>
            <p class="text-[10px] text-gray-500 mt-1">
              Keeps Max HP as entered above and sets attack chance / crit chance against / crit chance from (resets
              accuracy to 100%, base damage to 1) AND every epic-feel escalation below (phases, momentum, enrage,
              ultimate, team combo — enabled at reasonable starting magnitudes) so that a deliberately punishing
              benchmark party — 8 players, 27 hp each, every one running a special that heals the whole party
              instead of ever damaging you — has roughly the target win rate above against this boss, plus
              whatever wind-up moves are already saved below. Fills every field below for you to review; doesn't
              save by itself.
            </p>
            <p v-if="autoBalanceResult" class="text-[10px] mt-1" :class="autoBalanceResult.targetReached ? 'text-green-700' : 'text-amber-600'">
              {{ autoBalanceResult.targetReached ? 'Tuned for' : 'Closest reachable:' }} ~{{ autoBalanceResult.achievedWinRatePercent }}% win rate vs. 8× 27hp group-heal players.
              <span v-if="!autoBalanceResult.targetReached">Couldn't reach exactly {{ autoBalanceTargetWinRate }}% at this HP even at the most lenient/hardest bounds — try nudging Max HP and running it again.</span>
            </p>
            <p v-if="autoBalanceError" class="text-[10px] text-red-600 mt-1">{{ autoBalanceError }}</p>
          </div>

          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Crit chance against (0-100%)</label>
              <input v-model.number="memberForm.critChanceAgainstPercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">Chance the player's attack lands as a critical (2x damage) against this enemy.</p>
            </div>
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Crit chance from (0-100%)</label>
              <input v-model.number="memberForm.critChanceFromPercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">Chance this enemy's attack lands as a critical (2x damage) against the player.</p>
            </div>
          </div>

          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Attack accuracy (0-100%)</label>
              <input v-model.number="memberForm.attackAccuracyPercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                Chance this enemy's own NORMAL attack actually connects once it would otherwise land (the
                player chose the wrong lane) — a correct block always stops it regardless. 100 (default)
                always lands, same as before this existed. Shown to players as a "MISS!" the same way a
                critical hit gets its own badge. Doesn't affect a special attack's own accuracy, set
                separately on that attack.
              </p>
            </div>
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Base damage (1-100)</label>
              <input v-model.number="memberForm.baseDamage" type="number" min="1" max="100" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                Flat damage this enemy's own landed normal attack deals to the player — a critical hit always
                deals exactly double this. 1 (default) matches every enemy's damage before this existed. Never
                affects the player's own damage against this enemy, which stays fixed.
              </p>
            </div>
          </div>

          <div class="flex gap-2 items-end">
            <div class="w-52 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Element</label>
              <div class="flex items-center gap-2">
                <span
                  v-if="memberForm.elementId" class="inline-block w-4 h-4 rounded-full border flex-shrink-0"
                  :style="{ backgroundColor: elements.find(e => e.id === memberForm.elementId)?.color || '#ccc' }"
                ></span>
                <select v-model="memberForm.elementId" class="w-full border rounded px-2 py-1">
                  <option value="">None</option>
                  <option v-for="el in elements" :key="el.id" :value="el.id">{{ el.name }}</option>
                </select>
              </div>
              <p class="text-[10px] text-gray-500 mt-1">
                Shown as a badge on this enemy's own ID card and used for elemental damage bonuses/penalties
                against whichever element the player has chosen (see Manage Elements above).
              </p>
            </div>
          </div>

          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Attack chance (0-100%)</label>
              <input v-model.number="memberForm.attackChancePercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                How often this enemy's own rolled move is an attack rather than a block (split evenly
                between high/low either way). 50 (the default) is the original even roll — raise it for
                an aggressive enemy, lower it for a defensive one.
              </p>
            </div>
          </div>

          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Reward pity threshold (0 = off)</label>
              <input v-model.number="memberForm.pityThreshold" type="number" min="0" max="50" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                If set, a player who wins this many times in a row against this enemy with NO reward
                rolling is guaranteed one reward on that Nth win (picked from the rows below, ignoring
                their drop chance). Solo battles only.
              </p>
            </div>
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">First-win bonus points (0-5000)</label>
              <input v-model.number="memberForm.firstWinBonusPoints" type="number" min="0" max="5000" class="w-full border rounded px-2 py-1" />
              <p class="text-[10px] text-gray-500 mt-1">
                Extra cMoon points (on top of the win reward above) awarded only the very first time a
                player ever beats this specific enemy. Solo battles only.
              </p>
            </div>
          </div>

          <div class="flex gap-2">
            <div class="w-24 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Order</label>
              <input v-model.number="memberForm.sortOrder" type="number" class="w-full border rounded px-2 py-1" />
            </div>
            <div class="flex items-end pb-1.5">
              <label class="flex items-center gap-2">
                <input type="checkbox" v-model="memberForm.active" />
                <span class="text-xs font-medium">Active</span>
              </label>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Portrait (optional, static or animated GIF)</label>
            <div class="flex items-center gap-4 flex-wrap">
              <div class="w-24 h-24 bg-gray-100 border rounded flex items-center justify-center overflow-hidden shrink-0">
                <img v-if="memberPreviewImageSrc" :src="memberPreviewImageSrc" alt="" class="max-w-full max-h-full object-contain" />
                <span v-else class="text-gray-400 text-[10px]">No art</span>
              </div>
              <div class="space-y-2 flex-1 min-w-[200px]">
                <input type="file" accept="image/png,image/jpeg,.jpg,.jpeg,.png,image/webp,.webp,image/gif,.gif" class="block w-full" @change="onMemberFile" />
                <p class="text-[10px] text-gray-500">PNG, JPEG, WEBP, or animated GIF. Max 5MB. Letterboxed, never cropped.</p>
                <p v-if="memberImageError" class="text-red-600">{{ memberImageError }}</p>
                <button
                  v-if="memberForm.id" type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  :disabled="!memberPendingFile || memberUploadingImage" @click="uploadMemberImage"
                >{{ memberUploadingImage ? 'Uploading…' : 'Upload portrait' }}</button>
                <p v-else class="text-[11px] text-gray-500">Picking a file here uploads it together with "Create member" below.</p>
              </div>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Battle sounds (optional, MP3/OGG/WAV, max 3MB each)</label>
            <div class="space-y-2">
              <div v-for="slot in SOUND_SLOTS" :key="slot.key" class="border rounded p-2 flex items-center gap-3 flex-wrap">
                <div class="w-40 flex-shrink-0">
                  <div class="font-medium">{{ slot.label }}</div>
                  <div class="text-[10px] text-gray-500">{{ slot.help }}</div>
                </div>
                <audio v-if="memberSoundState[slot.key].savedPath" :src="memberSoundState[slot.key].savedPath" controls class="h-8 flex-shrink-0" style="max-width: 220px;" />
                <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No sound</span>
                <div class="space-y-1 flex-1 min-w-[180px]">
                  <input
                    type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="block w-full text-[11px]"
                    @change="onSoundFile(slot.key, $event)"
                  />
                  <p v-if="memberSoundState[slot.key].error" class="text-red-600">{{ memberSoundState[slot.key].error }}</p>
                  <button
                    v-if="memberForm.id" type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    :disabled="!memberSoundState[slot.key].pendingFile || memberSoundState[slot.key].uploading" @click="uploadSound(slot.key)"
                  >{{ memberSoundState[slot.key].uploading ? 'Uploading…' : 'Upload' }}</button>
                  <p v-else-if="memberSoundState[slot.key].pendingFile" class="text-[11px] text-gray-500">Uploads together with "Create member" below.</p>
                </div>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-3 flex-wrap pt-1">
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="memberSaving" @click="saveMember"
            >{{ memberSaving ? 'Saving…' : (memberForm.id ? 'Save changes' : 'Create member') }}</button>
            <button type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50" @click="resetMemberForm">Cancel</button>
          </div>

          <!-- Rewards can only attach to an already-created member (needs its id) -->
          <div v-if="memberForm.id" class="pt-2 border-t space-y-2">
            <h4 class="font-semibold text-xs">Potential prizes on a win (each rolled independently)</h4>
            <div v-if="editingMemberRewards.length" class="space-y-1">
              <div v-for="r in editingMemberRewards" :key="r.id" class="flex items-center gap-2 text-[11px] bg-gray-50 rounded px-2 py-1">
                <span class="flex-1 min-w-0 break-words">
                  {{ rewardLabel(r) }} — {{ r.dropChancePercent }}% chance<span v-if="r.rewardType === 'CTOON' || r.rewardType === 'PACK'"> · x{{ r.quantity }}</span>
                  <span v-if="r.requiresFullParty" class="text-purple-700 font-medium"> · full party only</span>
                  <span v-if="r.requiresMinDifficulty" class="text-purple-700 font-medium"> · {{ r.requiresMinDifficulty === 'HARD' ? 'Hard only' : (r.requiresMinDifficulty === 'MEDIUM' ? 'Medium+' : 'Easy+') }}</span>
                </span>
                <button type="button" class="text-red-600 hover:underline flex-shrink-0" :disabled="deletingRewardId === r.id" @click="removeReward(r)">
                  {{ deletingRewardId === r.id ? 'Removing…' : 'Remove' }}
                </button>
              </div>
            </div>
            <p v-else class="text-gray-500">No prizes configured yet — a win still awards cMoon points either way.</p>

            <p v-if="rewardFormError" class="text-red-600">{{ rewardFormError }}</p>
            <div class="flex gap-2 flex-wrap items-end">
              <div class="w-32 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Prize type</label>
                <select v-model="rewardForm.rewardType" class="w-full border rounded px-2 py-1">
                  <option value="CTOON">cToon</option>
                  <option value="AVATAR">Avatar</option>
                  <option value="BACKGROUND">Background</option>
                  <option value="POINTS">Points</option>
                  <option value="PACK">Pack</option>
                </select>
              </div>
              <div class="w-24 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Drop % (0-100)</label>
                <input v-model.number="rewardForm.dropChancePercent" type="number" min="0" max="100" step="0.1" class="w-full border rounded px-2 py-1" />
              </div>
              <div v-if="rewardForm.rewardType === 'CTOON' || rewardForm.rewardType === 'PACK'" class="w-20 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Qty (1-20)</label>
                <input v-model.number="rewardForm.quantity" type="number" min="1" max="20" class="w-full border rounded px-2 py-1" />
              </div>
              <div v-if="rewardForm.rewardType === 'POINTS'" class="w-28 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Points (1-5000)</label>
                <input v-model.number="rewardForm.pointsAmount" type="number" min="1" max="5000" class="w-full border rounded px-2 py-1" />
              </div>
              <div v-if="memberForm.isRaidBoss" class="flex-shrink-0">
                <label class="flex items-center gap-1.5">
                  <input type="checkbox" v-model="rewardForm.requiresFullParty" />
                  <span class="text-[11px] font-medium">Full party only</span>
                </label>
              </div>
              <div v-if="memberForm.isRaidBoss && memberForm.raidDifficultyTiersEnabled" class="w-32 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Min. difficulty</label>
                <select v-model="rewardForm.requiresMinDifficulty" class="w-full border rounded px-2 py-1">
                  <option value="">Any</option>
                  <option value="EASY">Easy+</option>
                  <option value="MEDIUM">Medium+</option>
                  <option value="HARD">Hard only</option>
                </select>
              </div>
            </div>
            <p v-if="memberForm.isRaidBoss && rewardForm.requiresFullParty" class="text-[10px] text-gray-500">
              This prize is excluded from the roll entirely unless the raid reached this boss's full max participants — never just less likely.
            </p>
            <p v-if="memberForm.isRaidBoss && memberForm.raidDifficultyTiersEnabled && rewardForm.requiresMinDifficulty" class="text-[10px] text-gray-500">
              This prize is excluded from the roll entirely unless the raid was fought at {{ rewardForm.requiresMinDifficulty === 'EASY' ? 'Easy' : rewardForm.requiresMinDifficulty === 'MEDIUM' ? 'Medium' : 'Hard' }} or higher — never just less likely.
            </p>

            <p v-if="rewardForm.rewardType === 'POINTS'" class="text-[11px] text-gray-500">
              Plain site points, separate from the cMoon points on win above — not tied to any cMoon team.
            </p>

            <div v-if="rewardForm.rewardType === 'CTOON'">
              <label class="block text-[11px] font-medium mb-1">cToon</label>
              <input
                v-model="rewardCtoonSearch"
                class="w-full border rounded px-2 py-1"
                :placeholder="rewardForm.ctoonId ? rewardCtoonSelectedName : 'Type 3+ characters of a cToon'"
                autocapitalize="none" autocorrect="off" spellcheck="false"
              />
              <div v-if="rewardCtoonSuggestions.length" class="mt-1 border rounded divide-y bg-white max-h-32 overflow-y-auto">
                <button
                  v-for="c in rewardCtoonSuggestions" :key="c.id" type="button"
                  class="w-full text-left px-2 py-1 text-[11px] hover:bg-gray-100"
                  @click="selectRewardCtoon(c)"
                >{{ c.name }}</button>
              </div>
            </div>
            <div v-else-if="rewardForm.rewardType === 'AVATAR'">
              <label class="block text-[11px] font-medium mb-1">Avatar</label>
              <select v-model="rewardForm.avatarId" class="w-full border rounded px-2 py-1">
                <option value="">Select an avatar…</option>
                <option v-for="av in avatarsCatalog" :key="av.id" :value="av.id">{{ av.label || av.filename }}</option>
              </select>
            </div>
            <div v-else-if="rewardForm.rewardType === 'BACKGROUND'">
              <label class="block text-[11px] font-medium mb-1">Background</label>
              <select v-model="rewardForm.backgroundId" class="w-full border rounded px-2 py-1">
                <option value="">Select a background…</option>
                <option v-for="bg in backgrounds" :key="bg.id" :value="bg.id">{{ bg.label || bg.filename }}</option>
              </select>
            </div>
            <div v-else-if="rewardForm.rewardType === 'PACK'">
              <label class="block text-[11px] font-medium mb-1">Pack</label>
              <select v-model="rewardForm.packId" class="w-full border rounded px-2 py-1">
                <option value="">Select a pack…</option>
                <option v-for="p in packsCatalog" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <!-- POINTS needs no catalog picker — its amount is the "Points (1-5000)" input above. -->

            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="rewardSaving" @click="addReward"
            >{{ rewardSaving ? 'Adding…' : 'Add prize' }}</button>
          </div>

          <!-- Capture-only prizes ("Throw Pokeball") — a WHOLLY SEPARATE pool from the win-reward
               table above, rolled only on a successful capture. Same shape, own endpoints. -->
          <div v-if="memberForm.id" class="pt-2 border-t">
            <CMoonEnemyRewardEditor
              :rows="editingMemberCaptureRewards"
              title="Capture prizes ('Throw Pokeball', each rolled independently — never the win rewards above)"
              empty-message="No capture prizes configured yet — a successful capture still ends the fight either way."
              :add-url="`/api/admin/cmoon-enemy-members/${memberForm.id}/capture-rewards`"
              delete-url-base="/api/admin/cmoon-enemy-capture-rewards"
              :ctoons-catalog="ctoonsCatalog" :avatars-catalog="avatarsCatalog" :backgrounds="backgrounds" :packs-catalog="packsCatalog"
              @changed="onCaptureRewardsChanged"
            />
          </div>

          <!-- Wind-up/telegraph moves — only for a raid boss that's already been created, same
               "add one, remove one, no in-place edit" shape as the prizes block above. -->
          <div v-if="memberForm.id && memberForm.isRaidBoss" class="pt-2 border-t space-y-2">
            <h4 class="font-semibold text-xs">Wind-up / telegraph moves</h4>
            <div v-if="editingMemberWindUpMoves.length" class="space-y-1">
              <div v-for="w in editingMemberWindUpMoves" :key="w.id" class="flex items-center gap-2 text-[11px] bg-gray-50 rounded px-2 py-1">
                <span class="flex-1 min-w-0 break-words">{{ windUpMoveLabel(w) }}</span>
                <button type="button" class="text-red-600 hover:underline flex-shrink-0" :disabled="deletingWindUpMoveId === w.id" @click="removeWindUpMove(w)">
                  {{ deletingWindUpMoveId === w.id ? 'Removing…' : 'Remove' }}
                </button>
              </div>
            </div>
            <p v-else class="text-gray-500">No wind-up moves configured yet — this boss never telegraphs.</p>

            <p v-if="windUpMoveFormError" class="text-red-600">{{ windUpMoveFormError }}</p>
            <div>
              <label class="block text-[11px] font-medium mb-1">Telegraph message (shown to the whole party)</label>
              <input
                v-model="windUpMoveForm.telegraphMessage" maxlength="300" class="w-full border rounded px-2 py-1"
                placeholder="The boss rears back for a devastating high strike!"
              />
            </div>
            <div class="flex gap-2 flex-wrap items-end">
              <div class="w-28 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Direction</label>
                <select v-model="windUpMoveForm.direction" class="w-full border rounded px-2 py-1">
                  <option value="HIGH">High</option>
                  <option value="LOW">Low</option>
                </select>
              </div>
              <div class="w-32 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Occurrence % (0-100)</label>
                <input v-model.number="windUpMoveForm.occurrencePercent" type="number" min="0" max="100" class="w-full border rounded px-2 py-1" />
              </div>
              <div class="w-36 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Bonus on perfect block</label>
                <select v-model="windUpMoveForm.bonusType" class="w-full border rounded px-2 py-1">
                  <option value="HEAL_PARTY">Heal party</option>
                  <option value="DAMAGE_ENEMY">Damage boss</option>
                </select>
              </div>
              <div class="w-24 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Amount (1-999)</label>
                <input v-model.number="windUpMoveForm.bonusAmount" type="number" min="1" max="999" class="w-full border rounded px-2 py-1" />
              </div>
            </div>
            <p class="text-[10px] text-gray-500">
              This chance is an INDEPENDENT per-round roll for this one move — not a relative weight like the
              occurrence weight field above. If every alive party member blocks the telegraphed direction, the
              bonus applies.
            </p>
            <button
              type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              :disabled="windUpMoveSaving" @click="addWindUpMove"
            >{{ windUpMoveSaving ? 'Adding…' : 'Add wind-up move' }}</button>
          </div>

          <!-- Special-attack overrides (CMoonEnemyMemberSpecialAttack) — give THIS member its own
               pool of one or more special attacks, independent of its faction's single shared
               specialAttack. Only for an already-created member, same "add one, remove one" shape
               as the prizes/wind-up blocks above. Works for a solo enemy or a raid boss alike. -->
          <div v-if="memberForm.id" class="pt-2 border-t space-y-2">
            <h4 class="font-semibold text-xs">Special attack overrides</h4>
            <p class="text-[10px] text-gray-500">
              When this member has one or more rows here, they ALWAYS replace its faction's shared special
              attack — a fresh weighted pick happens every time this member's hit-streak charges up, so with
              several rows configured it can fire a different one each time. With no rows here, this member
              keeps using its faction's own special attack exactly as before.
            </p>
            <div v-if="editingMemberSpecialAttacks.length" class="space-y-1">
              <div v-for="s in editingMemberSpecialAttacks" :key="s.id" class="flex items-center gap-2 text-[11px] bg-gray-50 rounded px-2 py-1">
                <span class="flex-1 min-w-0 break-words">{{ s.specialAttack?.name || 'Unknown attack' }} — weight {{ s.usePercent }}</span>
                <button type="button" class="text-red-600 hover:underline flex-shrink-0" :disabled="deletingMemberSpecialAttackId === s.id" @click="removeMemberSpecialAttack(s)">
                  {{ deletingMemberSpecialAttackId === s.id ? 'Removing…' : 'Remove' }}
                </button>
              </div>
            </div>
            <p v-else class="text-gray-500">No overrides yet — this member uses its faction's special attack.</p>

            <p v-if="memberSpecialAttackFormError" class="text-red-600">{{ memberSpecialAttackFormError }}</p>
            <div class="flex gap-2 flex-wrap items-end">
              <div class="flex-1 min-w-[160px]">
                <label class="block text-[11px] font-medium mb-1">Special attack</label>
                <select v-model="memberSpecialAttackForm.specialAttackId" class="w-full border rounded px-2 py-1">
                  <option value="">Select…</option>
                  <option v-for="a in specialAttacks" :key="a.id" :value="a.id">{{ a.name }}</option>
                </select>
              </div>
              <div class="w-28 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Weight (1-100)</label>
                <input v-model.number="memberSpecialAttackForm.usePercent" type="number" min="1" max="100" class="w-full border rounded px-2 py-1" />
              </div>
              <button
                type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                :disabled="memberSpecialAttackSaving" @click="addMemberSpecialAttack"
              >{{ memberSpecialAttackSaving ? 'Adding…' : 'Add override' }}</button>
            </div>
          </div>

          <!-- Element shifts (CMoonEnemyElementShift) — give THIS member one or more rules that
               swap its element mid-fight at a given round number or HP percent, to spice up a
               long fight. Only for an already-created member, same "add one, remove one" shape
               as the special-attack overrides block above. Works for a solo enemy or a raid boss
               alike. -->
          <div v-if="memberForm.id" class="pt-2 border-t space-y-2">
            <h4 class="font-semibold text-xs">Element shifts</h4>
            <p class="text-[10px] text-gray-500">
              Each row swaps this enemy's element once the fight reaches a given round number, or once its
              HP first drops to a given percent. A shift never un-fires — once it triggers, the new element
              stays for the rest of that fight. If more than one row crosses in the same round, the row with
              the HIGHEST priority wins.
            </p>
            <p v-if="memberForm.battleMode === 'SHARED_POOL'" class="text-[10px] text-amber-600">
              This member is Shared pool — rows configured here never fire, since different players would
              see the shared boss shift at different moments. Switch to Per player, or assign a static
              element above instead (which does display for everyone).
            </p>
            <div v-if="editingMemberElementShifts.length" class="space-y-1">
              <div v-for="s in editingMemberElementShifts" :key="s.id" class="flex items-center gap-2 text-[11px] bg-gray-50 rounded px-2 py-1">
                <span class="flex-1 min-w-0 break-words">
                  {{ s.trigger === 'ROUND' ? `At round ${s.value}` : `At ${s.value}% HP` }} → shift to
                  <span class="inline-block w-2.5 h-2.5 rounded-full border flex-shrink-0 align-middle" :style="{ backgroundColor: s.toElement?.color }"></span>
                  {{ s.toElement?.name || 'Unknown element' }}
                  <span class="text-gray-400">(priority {{ s.sortOrder }})</span>
                </span>
                <button type="button" class="text-red-600 hover:underline flex-shrink-0" :disabled="deletingMemberElementShiftId === s.id" @click="removeMemberElementShift(s)">
                  {{ deletingMemberElementShiftId === s.id ? 'Removing…' : 'Remove' }}
                </button>
              </div>
            </div>
            <p v-else class="text-gray-500">No element shifts yet — this enemy's element never changes mid-fight.</p>

            <p v-if="memberElementShiftFormError" class="text-red-600">{{ memberElementShiftFormError }}</p>
            <div class="flex gap-2 flex-wrap items-end">
              <div class="w-40 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">Trigger</label>
                <select v-model="memberElementShiftForm.trigger" class="w-full border rounded px-2 py-1">
                  <option value="ROUND">At round number</option>
                  <option value="HP_PERCENT">At HP %</option>
                </select>
              </div>
              <div class="w-32 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1">{{ memberElementShiftForm.trigger === 'ROUND' ? 'Round (1-500)' : 'HP % (1-99)' }}</label>
                <input
                  v-model.number="memberElementShiftForm.value" type="number"
                  :min="1" :max="memberElementShiftForm.trigger === 'ROUND' ? 500 : 99"
                  class="w-full border rounded px-2 py-1"
                />
              </div>
              <div class="flex-1 min-w-[160px]">
                <label class="block text-[11px] font-medium mb-1">Shift to element</label>
                <select v-model="memberElementShiftForm.toElementId" class="w-full border rounded px-2 py-1">
                  <option value="">Select…</option>
                  <option v-for="el in elements" :key="el.id" :value="el.id">{{ el.name }}</option>
                </select>
              </div>
              <div class="w-32 flex-shrink-0">
                <label class="block text-[11px] font-medium mb-1" title="When two rows cross in the same round, the one with the HIGHER priority wins.">Priority (tie-break)</label>
                <input v-model.number="memberElementShiftForm.sortOrder" type="number" class="w-full border rounded px-2 py-1" />
              </div>
              <button
                type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                :disabled="memberElementShiftSaving" @click="addMemberElementShift"
              >{{ memberElementShiftSaving ? 'Adding…' : 'Add shift' }}</button>
            </div>
          </div>

          <!-- Member taunts (CMoonEnemyMemberTaunt) — this member's own unique taunt pool, merged
               with its faction's shared pool at battle time (see mergeTauntPools). Only for an
               already-created member, same shape as the faction taunts block above. -->
          <div v-if="memberForm.id" class="pt-2 border-t space-y-3">
            <h4 class="font-semibold text-xs">Unique taunts (this member only)</h4>
            <p class="text-[10px] text-gray-500">
              These are added to this member's faction taunts, not a replacement for them — both pools are
              combined and picked from at random during battles and raids featuring this member.
            </p>
            <div v-for="group in TAUNT_TRIGGER_GROUPS" :key="group.key">
              <h5 class="font-semibold text-xs">{{ group.label }}</h5>
              <p class="text-[10px] text-gray-500 mb-1">{{ group.help }}</p>
              <div v-if="memberTauntsByTrigger[group.key].length" class="space-y-1">
                <div v-for="t in memberTauntsByTrigger[group.key]" :key="t.id" class="border rounded p-2 space-y-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <label class="flex items-center gap-1 flex-shrink-0">
                      <input type="checkbox" :checked="t.active" @change="toggleMemberTauntActive(t, $event.target.checked)" />
                      <span class="text-[10px]">Active</span>
                    </label>
                    <template v-if="memberTauntRowState[t.id]?.editingText">
                      <input
                        v-model="memberTauntRowState[t.id].textDraft" maxlength="200"
                        class="flex-1 min-w-[120px] border rounded px-1.5 py-0.5 text-[11px]"
                      />
                      <button
                        type="button" class="text-indigo-600 hover:underline text-[11px] flex-shrink-0"
                        :disabled="memberTauntRowState[t.id].savingEdit" @click="saveMemberTauntText(t)"
                      >{{ memberTauntRowState[t.id].savingEdit ? 'Saving…' : 'Save' }}</button>
                      <button type="button" class="text-gray-500 hover:underline text-[11px] flex-shrink-0" @click="cancelMemberTauntTextEdit(t)">Cancel</button>
                    </template>
                    <template v-else>
                      <span class="flex-1 min-w-0 break-words text-[11px]">{{ t.text }}</span>
                      <button type="button" class="text-indigo-600 hover:underline text-[11px] flex-shrink-0" @click="startMemberTauntTextEdit(t)">Edit</button>
                    </template>
                    <button
                      type="button" class="text-red-600 hover:underline text-[11px] flex-shrink-0"
                      :disabled="memberTauntRowState[t.id]?.deleting" @click="removeMemberTaunt(t)"
                    >{{ memberTauntRowState[t.id]?.deleting ? 'Removing…' : 'Remove' }}</button>
                  </div>
                  <div class="flex items-center gap-2 flex-wrap pl-5">
                    <audio v-if="t.soundPath" :src="t.soundPath" controls class="h-7 flex-shrink-0" style="max-width: 200px;" />
                    <span v-else class="text-[10px] text-gray-400 flex-shrink-0">No sound</span>
                    <input
                      type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
                      class="text-[10px] flex-1 min-w-[140px]" @change="onMemberTauntSoundFile(t.id, $event)"
                    />
                    <button
                      type="button" class="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                      :disabled="!memberTauntRowState[t.id]?.pendingSoundFile || memberTauntRowState[t.id]?.uploadingSound"
                      @click="uploadMemberTauntSound(t.id)"
                    >{{ memberTauntRowState[t.id]?.uploadingSound ? 'Uploading…' : 'Upload' }}</button>
                  </div>
                  <p v-if="memberTauntRowState[t.id]?.error" class="text-red-600 text-[10px] pl-5">{{ memberTauntRowState[t.id].error }}</p>
                </div>
              </div>
              <p v-else class="text-gray-500 text-[11px]">None yet.</p>
            </div>

            <div class="border rounded p-2 space-y-2 bg-gray-50">
              <h5 class="font-semibold text-[11px]">New unique taunt</h5>
              <p v-if="memberTauntFormError" class="text-red-600 text-[11px]">{{ memberTauntFormError }}</p>
              <div class="flex gap-2">
                <select v-model="memberTauntForm.trigger" class="border rounded px-2 py-1 text-[11px] w-28 flex-shrink-0">
                  <option v-for="group in TAUNT_TRIGGER_GROUPS" :key="group.key" :value="group.key">{{ group.label }}</option>
                </select>
                <input
                  v-model="memberTauntForm.text" maxlength="200" class="flex-1 border rounded px-2 py-1 text-[11px]"
                  placeholder="e.g. You call that a punch?"
                />
              </div>
              <button
                type="button" class="px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                :disabled="memberTauntSaving" @click="addMemberTaunt"
              >{{ memberTauntSaving ? 'Adding…' : 'Add taunt' }}</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <CMoonEnemyPreviewModal v-if="previewMemberId" :member-id="previewMemberId" @close="previewMemberId = null" />
  </div>
</template>

<script setup>
const factions = ref([])
const members = ref([])
const backgrounds = ref([])
const avatarsCatalog = ref([])
const ctoonsCatalog = ref([])
const packsCatalog = ref([])
const joinEffects = ref([])
const specialAttacks = ref([])
const enemyMaps = ref([])
const elements = ref([])
const quickChatMessages = ref([])
// Every cMoon team, for the quick-chat cMoon-assignment checkboxes below — reuses the same
// /api/admin/cmoons payload's own `cmoons` array (already fetched for other sections of this
// page), never a second request.
const cmoonTeams = ref([])
const loading = ref(false)
const loadError = ref('')

// Mirrors server/utils/cmoonEnemy.js's SPECIAL_ATTACK_EFFECT_TYPES — duplicated client-side
// since that file is server-only, same as RANKS/RANK_LABELS below.
const SPECIAL_ATTACK_EFFECT_TYPES = [
  'DAMAGE_OPPONENT', 'HEAL_SELF', 'PARALYZE_OPPONENT', 'LOWER_OPPONENT_ATTACK', 'RAISE_ALLY_ATTACK',
  'REFLECT_DAMAGE', 'SIPHON_HEALTH', 'POISON_OPPONENT', 'CLEANSE_SELF', 'SHIELD_PARTY', 'REVIVE_ALLY', 'TAUNT', 'CATCH_ATTEMPT',
]
const SPECIAL_ATTACK_EFFECT_LABELS = {
  DAMAGE_OPPONENT: 'Damage opponent',
  HEAL_SELF: 'Heal self',
  PARALYZE_OPPONENT: 'Paralyze opponent',
  LOWER_OPPONENT_ATTACK: "Lower opponent's attack",
  RAISE_ALLY_ATTACK: 'Raise own attack',
  REFLECT_DAMAGE: 'Reflect damage',
  SIPHON_HEALTH: 'Siphon health',
  POISON_OPPONENT: 'Poison opponent (raids only)',
  CLEANSE_SELF: 'Cleanse self (+allies in raids)',
  SHIELD_PARTY: 'Shield party (raids only)',
  REVIVE_ALLY: 'Revive ally (raids + PvP only)',
  TAUNT: 'Taunt (raids only)',
  CATCH_ATTEMPT: 'Throw Pokeball (solo only)',
}
const SPECIAL_ATTACK_EFFECT_HELP = {
  DAMAGE_OPPONENT: 'Deals Amount flat damage to the enemy, bypassing block entirely.',
  HEAL_SELF: 'Heals the caster for Amount HP.',
  PARALYZE_OPPONENT: 'The enemy cannot attack or block for Amount upcoming rounds.',
  LOWER_OPPONENT_ATTACK: "Reduces the enemy's own landed-hit damage by Amount for the rest of the fight.",
  RAISE_ALLY_ATTACK: "Increases the caster's own landed-hit damage by Amount for the rest of the fight.",
  REFLECT_DAMAGE: "Reflects a percent of whatever REAL damage the enemy deals to the caster's side this round back onto the enemy — if the enemy blocks instead of attacking, nothing reflects. Amount is unused for this effect.",
  SIPHON_HEALTH: 'Deals Amount flat damage to the enemy and heals the caster by a percent of it — UNLIKE every other effect above, this one fails outright (no damage, no heal) if the enemy blocks.',
  POISON_OPPONENT: 'Deals Amount damage at the end of each round for a configurable number of rounds. Re-casting on an already-poisoned target refreshes it (replaces amount/duration) rather than stacking a second tick. Only has an effect in a RAID — a solo fight has no case for it, the attack just fires and announces.',
  CLEANSE_SELF: "Cures the caster's own active Paralyze, plus Poison in a raid (self only, unless \"Also heals allies\" below is on — solo has no poison to clear either way). The player/boss can be paralyzed or poisoned again right after — this is a one-time cure, not temporary immunity. Works in BOTH solo and raids; \"Also heals allies\" only matters in a raid (no allies to extend to solo).",
  SHIELD_PARTY: "Negates ALL damage the party would otherwise take this round — the normal attack exchange AND any boss special that would deal damage, cast by any party member. Only works when cast by a PLAYER in a RAID; assigning this to an enemy faction's own special just makes it fire and announce with no effect, since by the time the boss could cast it the round's damage already happened.",
  REVIVE_ALLY: "Revives a currently knocked-out ally with Amount HP (capped at their own max HP) — one random one by default, or every knocked-out ally at once with \"Revive EVERY knocked-out ally\" below. Only has an effect in a RAID or PvP match — a solo fight has no teammates, so the attack just fires and announces. Has no sensible boss-side meaning either (the boss has no teammates, and its own death ends the raid outright); assigning it to an enemy faction's own special just fires and announces with no effect.",
  TAUNT: "The boss's shared attack this round lands ONLY on the caster — every other party member takes zero damage from it. Costs the caster their own action that round, same as any other special. Amount is unused for this effect; Accuracy percent still applies (a taunt that misses protects nobody). Only has an effect in a RAID — a solo fight has nobody else to protect, so the attack just fires and announces. Has no sensible boss-side meaning either (the boss has no teammates); assigning it to an enemy faction's own special just fires and announces with no effect.",
  CATCH_ATTEMPT: "Deals no damage. Gives a chance to CAPTURE the target enemy instead of fighting it — only works in a SOLO battle, and only against an enemy toggled \"Catchable\" with a nonzero catch rate (set on that enemy's own member page, not here). Amount and Accuracy percent are both ignored — the only roll that matters is the target's own catch rate. Fires and announces with no effect in a raid or PvP, same as the raid-only effects above do in solo.",
}

// ── Special attack picker + edit modal — ONE dropdown listing every attack by name rather than
// a row per attack (an admin with a couple dozen of these found even the collapsed-by-default
// accordion rows ate too much vertical space); picking one shows its own detail panel below,
// same info an expanded accordion row used to show, with Edit/Delete right there. The create/edit
// form itself still lives in a modal (showSpecialAttackModal below), unchanged.
const selectedSpecialAttackViewId = ref('')
const selectedSpecialAttackView = computed(() => specialAttacks.value.find(a => a.id === selectedSpecialAttackViewId.value) || null)
const showSpecialAttackModal = ref(false)
function startNewSpecialAttack() {
  resetSpecialAttackForm()
  showSpecialAttackModal.value = true
}

// ── Faction accordion + faction/member edit modals ──────────────────────────────────────
// Enemies are listed/edited per faction (expand a faction row to see and manage its own
// members) rather than in one flat cross-faction list, and both the faction and member forms
// now live in a modal instead of being permanently rendered inline — see showFactionModal/
// showMemberModal below, toggled from resetFactionForm/resetMemberForm (close) and
// startNewFaction/startEditFaction/startNewMember/startEditMember (open), so every existing
// open/close code path (Cancel buttons, successful saves, deleting the row you're editing)
// keeps working exactly as it did when the forms were always visible.
const expandedFactionId = ref('')
function toggleFactionExpanded(id) {
  expandedFactionId.value = expandedFactionId.value === id ? '' : id
}
function membersInFaction(factionId) {
  return members.value.filter(m => m.factionId === factionId)
}

const showFactionModal = ref(false)
function startNewFaction() {
  resetFactionForm()
  showFactionModal.value = true
}

const showMemberModal = ref(false)
function startNewMember(factionId) {
  resetMemberForm()
  memberForm.factionId = factionId
  showMemberModal.value = true
}

// ── Global spawn behavior ─────────────────────────────────────────
// GlobalGameConfig.cMoonEnemyHigherTierFirst — lives on the same row as every other cMoon Enemy
// Battles toggle (cMoonEnemyBattlesEnabled, popup chance/cooldown, default HP), surfaced here
// instead of the Manage cMoons page since it's specifically about THIS page's roster.
const higherTierFirst = ref(false)
const savingHigherTierFirst = ref(false)
const higherTierFirstError = ref('')

async function saveHigherTierFirst() {
  higherTierFirstError.value = ''
  const next = higherTierFirst.value
  savingHigherTierFirst.value = true
  try {
    await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonEnemyHigherTierFirst: next } })
  } catch (e) {
    higherTierFirst.value = !next // revert the optimistic checkbox toggle on failure
    higherTierFirstError.value = e?.data?.statusMessage || 'Failed to save'
  } finally {
    savingHigherTierFirst.value = false
  }
}

// GlobalGameConfig.cMoonCaptainBoostEnabled — same shape/row/pattern as higherTierFirst above.
const captainBoostEnabled = ref(false)
const savingCaptainBoostEnabled = ref(false)
const captainBoostEnabledError = ref('')

async function saveCaptainBoostEnabled() {
  captainBoostEnabledError.value = ''
  const next = captainBoostEnabled.value
  savingCaptainBoostEnabled.value = true
  try {
    await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonCaptainBoostEnabled: next } })
  } catch (e) {
    captainBoostEnabled.value = !next // revert the optimistic checkbox toggle on failure
    captainBoostEnabledError.value = e?.data?.statusMessage || 'Failed to save'
  } finally {
    savingCaptainBoostEnabled.value = false
  }
}

// GlobalGameConfig.cMoonRaidSoloQueueEnabled / cMoonRaidPrivateLobbiesEnabled — same shape/row/
// pattern as captainBoostEnabled above, just default TRUE (an opt-OUT toggle for pre-existing
// behavior, not an opt-in new feature).
const soloQueueEnabled = ref(true)
const savingSoloQueueEnabled = ref(false)
const soloQueueEnabledError = ref('')

async function saveSoloQueueEnabled() {
  soloQueueEnabledError.value = ''
  const next = soloQueueEnabled.value
  savingSoloQueueEnabled.value = true
  try {
    await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonRaidSoloQueueEnabled: next } })
  } catch (e) {
    soloQueueEnabled.value = !next
    soloQueueEnabledError.value = e?.data?.statusMessage || 'Failed to save'
  } finally {
    savingSoloQueueEnabled.value = false
  }
}

const privateLobbiesEnabled = ref(true)
const savingPrivateLobbiesEnabled = ref(false)
const privateLobbiesEnabledError = ref('')

async function savePrivateLobbiesEnabled() {
  privateLobbiesEnabledError.value = ''
  const next = privateLobbiesEnabled.value
  savingPrivateLobbiesEnabled.value = true
  try {
    await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonRaidPrivateLobbiesEnabled: next } })
  } catch (e) {
    privateLobbiesEnabled.value = !next
    privateLobbiesEnabledError.value = e?.data?.statusMessage || 'Failed to save'
  } finally {
    savingPrivateLobbiesEnabled.value = false
  }
}

// GlobalGameConfig.cMoonEnemyCaptureMusicPath — ONE site-wide track, uploaded/cleared via its own
// dedicated endpoints (not cmoon-settings, which only handles plain toggle/number fields) — same
// magic-byte-sniffed upload shape as a special attack's own sound, just targeting the singleton
// global config row instead of a per-row model.
const captureMusicPath = ref('')
const captureMusicSaving = ref(false)
const captureMusicError = ref('')

async function uploadCaptureMusic(ev) {
  captureMusicError.value = ''
  const f = ev.target.files?.[0] || null
  if (!f) return
  if (!['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    captureMusicError.value = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f.size > 3 * 1024 * 1024) {
    captureMusicError.value = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  captureMusicSaving.value = true
  try {
    const fd = new FormData()
    fd.append('audio', f)
    const res = await $fetch('/api/admin/cmoon-settings/capture-music', { method: 'POST', body: fd })
    captureMusicPath.value = res.cMoonEnemyCaptureMusicPath || ''
  } catch (e) {
    captureMusicError.value = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    captureMusicSaving.value = false
    ev.target.value = ''
  }
}

async function removeCaptureMusic() {
  if (!confirm('Remove the capture music track?')) return
  captureMusicError.value = ''
  captureMusicSaving.value = true
  try {
    await $fetch('/api/admin/cmoon-settings/capture-music', { method: 'DELETE' })
    captureMusicPath.value = ''
  } catch (e) {
    captureMusicError.value = e?.data?.statusMessage || 'Failed to remove'
  } finally {
    captureMusicSaving.value = false
  }
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [factionsData, membersData, backgroundsData, avatarsData, ctoonsData, joinEffectsData, cmoonsData, specialAttacksData, packsData, enemyMapsData, elementsData, quickChatData] = await Promise.all([
      $fetch('/api/admin/cmoon-enemy-factions'),
      $fetch('/api/admin/cmoon-enemy-members'),
      $fetch('/api/admin/backgrounds'),
      $fetch('/api/admin/avatars'),
      $fetch('/api/admin/list-ctoons'),
      $fetch('/api/admin/cmoon-join-effects'),
      $fetch('/api/admin/cmoons'),
      $fetch('/api/admin/cmoon-special-attacks'),
      $fetch('/api/admin/packs', { query: { limit: 200 } }),
      $fetch('/api/admin/cmoon-enemy-maps'),
      $fetch('/api/admin/cmoon-elements'),
      $fetch('/api/admin/cmoon-quick-chat-messages'),
    ])
    factions.value = factionsData?.factions || []
    members.value = membersData?.members || []
    backgrounds.value = backgroundsData || []
    avatarsCatalog.value = avatarsData || []
    ctoonsCatalog.value = ctoonsData || []
    // /api/admin/packs returns { items, total, page, limit }, unlike the bare-array catalogs above.
    packsCatalog.value = packsData?.items || []
    joinEffects.value = joinEffectsData?.effects || []
    higherTierFirst.value = !!cmoonsData?.cMoonEnemyHigherTierFirst
    captainBoostEnabled.value = !!cmoonsData?.cMoonCaptainBoostEnabled
    // Default true (not false) if somehow absent — these are opt-OUT toggles, same reasoning as
    // their own ref initializers above.
    soloQueueEnabled.value = cmoonsData?.cMoonRaidSoloQueueEnabled !== false
    privateLobbiesEnabled.value = cmoonsData?.cMoonRaidPrivateLobbiesEnabled !== false
    captureMusicPath.value = cmoonsData?.cMoonEnemyCaptureMusicPath || ''
    specialAttacks.value = specialAttacksData?.attacks || []
    enemyMaps.value = enemyMapsData?.maps || []
    elements.value = elementsData?.elements || []
    quickChatMessages.value = quickChatData?.messages || []
    cmoonTeams.value = cmoonsData?.cmoons || []
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to load cMoon enemies'
  } finally {
    loading.value = false
  }
}

// ── Special attacks (library CRUD, assigned by id on the faction/cMoon forms) ──────────────
const specialAttackSaving = ref(false)
const specialAttackFormError = ref('')
const deletingSpecialAttackId = ref('')
const specialAttackPendingSoundFile = ref(null)
const specialAttackUploadingSound = ref(false)
const specialAttackSoundError = ref('')
const specialAttackSavedSoundPath = ref('')

const emptySpecialAttackForm = () => ({
  id: '', name: '', description: '', effectType: 'DAMAGE_OPPONENT', amount: 10,
  raiseDurationRounds: 300, reflectPercent: 100, siphonPercent: 50, poisonDurationRounds: 3,
  healsAllies: false, cleanseAlsoHeals: false, playerChoice: false, pvpEligible: true,
  requiredHitStreak: 3, accuracyPercent: 100,
})
const specialAttackForm = reactive(emptySpecialAttackForm())

function resetSpecialAttackForm() {
  specialAttackFormError.value = ''
  specialAttackPendingSoundFile.value = null
  specialAttackUploadingSound.value = false
  specialAttackSoundError.value = ''
  specialAttackSavedSoundPath.value = ''
  Object.assign(specialAttackForm, emptySpecialAttackForm())
  showSpecialAttackModal.value = false
}

function startEditSpecialAttack(a) {
  resetSpecialAttackForm()
  specialAttackForm.id = a.id
  specialAttackForm.name = a.name
  specialAttackForm.description = a.description || ''
  specialAttackForm.effectType = a.effectType
  specialAttackForm.amount = a.amount
  specialAttackForm.raiseDurationRounds = a.raiseDurationRounds ?? 300
  specialAttackForm.reflectPercent = a.reflectPercent ?? 100
  specialAttackForm.siphonPercent = a.siphonPercent ?? 50
  specialAttackForm.poisonDurationRounds = a.poisonDurationRounds ?? 3
  specialAttackForm.healsAllies = !!a.healsAllies
  specialAttackForm.cleanseAlsoHeals = !!a.cleanseAlsoHeals
  specialAttackForm.playerChoice = !!a.playerChoice
  specialAttackForm.pvpEligible = a.pvpEligible !== false
  specialAttackForm.requiredHitStreak = a.requiredHitStreak ?? 3
  specialAttackForm.accuracyPercent = a.accuracyPercent ?? 100
  specialAttackSavedSoundPath.value = a.soundPath || ''
  showSpecialAttackModal.value = true
}

function onSpecialAttackSoundFile(ev) {
  specialAttackSoundError.value = ''
  const f = ev.target.files?.[0] || null
  if (f && !['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    specialAttackSoundError.value = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    specialAttackSoundError.value = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  specialAttackPendingSoundFile.value = f
}

async function uploadSpecialAttackSoundFor(id) {
  if (!specialAttackPendingSoundFile.value || !id) return
  specialAttackUploadingSound.value = true
  specialAttackSoundError.value = ''
  try {
    const fd = new FormData()
    fd.append('audio', specialAttackPendingSoundFile.value)
    const res = await $fetch(`/api/admin/cmoon-special-attacks/${id}/sound`, { method: 'POST', body: fd })
    specialAttackSavedSoundPath.value = res.soundPath || specialAttackSavedSoundPath.value
    specialAttackPendingSoundFile.value = null
  } catch (e) {
    specialAttackSoundError.value = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    specialAttackUploadingSound.value = false
  }
}

async function uploadSpecialAttackSound() {
  if (!specialAttackForm.id) return
  await uploadSpecialAttackSoundFor(specialAttackForm.id)
  await load()
}

async function saveSpecialAttack() {
  specialAttackFormError.value = ''
  if (!specialAttackForm.name.trim()) { specialAttackFormError.value = 'Name is required.'; return }
  const amount = Math.trunc(Number(specialAttackForm.amount))
  if (!Number.isInteger(amount) || amount < 1 || amount > 999) {
    specialAttackFormError.value = 'Amount must be between 1 and 999.'
    return
  }
  const raiseDurationRounds = Math.trunc(Number(specialAttackForm.raiseDurationRounds)) || 300
  if (specialAttackForm.effectType === 'RAISE_ALLY_ATTACK' && (!Number.isInteger(raiseDurationRounds) || raiseDurationRounds < 1 || raiseDurationRounds > 300)) {
    specialAttackFormError.value = 'Raise duration must be between 1 and 300 rounds.'
    return
  }
  // Deliberately NOT `|| 100`/`|| 50` here — that would silently coerce an admin-typed 0 into
  // the valid default BEFORE the range check below ever saw it, masking exactly the input the
  // check exists to reject. When this effectType isn't selected the value is irrelevant anyway
  // (the server normalizes it away regardless of what's sent), so there's nothing to fall back to.
  const reflectPercent = Math.trunc(Number(specialAttackForm.reflectPercent))
  if (specialAttackForm.effectType === 'REFLECT_DAMAGE' && (!Number.isInteger(reflectPercent) || reflectPercent < 1 || reflectPercent > 500)) {
    specialAttackFormError.value = 'Reflect percent must be between 1 and 500.'
    return
  }
  const siphonPercent = Math.trunc(Number(specialAttackForm.siphonPercent))
  if (specialAttackForm.effectType === 'SIPHON_HEALTH' && (!Number.isInteger(siphonPercent) || siphonPercent < 1 || siphonPercent > 100)) {
    specialAttackFormError.value = 'Siphon percent must be between 1 and 100.'
    return
  }
  const poisonDurationRounds = Math.trunc(Number(specialAttackForm.poisonDurationRounds))
  if (specialAttackForm.effectType === 'POISON_OPPONENT' && (!Number.isInteger(poisonDurationRounds) || poisonDurationRounds < 1 || poisonDurationRounds > 20)) {
    specialAttackFormError.value = 'Poison duration must be between 1 and 20 rounds.'
    return
  }
  // Applies to EVERY effectType, unlike every field above — see this field's own schema comment.
  const requiredHitStreak = Math.trunc(Number(specialAttackForm.requiredHitStreak))
  if (!Number.isInteger(requiredHitStreak) || requiredHitStreak < 1 || requiredHitStreak > 10) {
    specialAttackFormError.value = 'Required hit streak must be between 1 and 10.'
    return
  }
  const accuracyPercent = Math.trunc(Number(specialAttackForm.accuracyPercent))
  if (!Number.isInteger(accuracyPercent) || accuracyPercent < 0 || accuracyPercent > 100) {
    specialAttackFormError.value = 'Accuracy percent must be between 0 and 100.'
    return
  }

  specialAttackSaving.value = true
  try {
    const body = {
      name: specialAttackForm.name.trim(),
      description: specialAttackForm.description.trim() || null,
      effectType: specialAttackForm.effectType,
      amount,
      raiseDurationRounds,
      reflectPercent,
      siphonPercent,
      poisonDurationRounds,
      healsAllies: ['HEAL_SELF', 'SIPHON_HEALTH', 'CLEANSE_SELF', 'REVIVE_ALLY'].includes(specialAttackForm.effectType) ? specialAttackForm.healsAllies : false,
      cleanseAlsoHeals: specialAttackForm.effectType === 'CLEANSE_SELF' ? specialAttackForm.cleanseAlsoHeals : false,
      playerChoice: specialAttackForm.playerChoice,
      pvpEligible: specialAttackForm.pvpEligible,
      requiredHitStreak,
      accuracyPercent,
    }
    if (specialAttackForm.id) {
      await $fetch(`/api/admin/cmoon-special-attacks/${specialAttackForm.id}`, { method: 'PUT', body })
    } else {
      const res = await $fetch('/api/admin/cmoon-special-attacks', { method: 'POST', body })
      specialAttackForm.id = res.id
    }
    if (specialAttackPendingSoundFile.value) await uploadSpecialAttackSoundFor(specialAttackForm.id)
    // Select it in the dropdown so saving (create or edit alike) shows its own detail panel
    // right away instead of leaving the picker back at the placeholder.
    selectedSpecialAttackViewId.value = specialAttackForm.id
    resetSpecialAttackForm()
    await load()
  } catch (e) {
    specialAttackFormError.value = e?.data?.statusMessage || 'Failed to save special attack'
  } finally {
    specialAttackSaving.value = false
  }
}

async function removeSpecialAttack(a) {
  if (a.cmoonUsageCount > 0 || a.enemyFactionUsageCount > 0) return
  if (!confirm(`Delete special attack "${a.name}"? This can't be undone.`)) return
  deletingSpecialAttackId.value = a.id
  try {
    await $fetch(`/api/admin/cmoon-special-attacks/${a.id}`, { method: 'DELETE' })
    if (specialAttackForm.id === a.id) resetSpecialAttackForm()
    if (selectedSpecialAttackViewId.value === a.id) selectedSpecialAttackViewId.value = ''
    await load()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete special attack'
  } finally {
    deletingSpecialAttackId.value = ''
  }
}

// ── Quick chat (CMoonQuickChatMessage) — admin-configurable canned lines a player can fire off
// in a raid lobby or live battle (see components/newsite/CMoonQuickChat.vue). Same dropdown-picker
// pattern as special attacks above — one <select> listing every message by text, picking one shows
// its own detail panel below — rather than a row per message. The create/edit form itself still
// lives in a modal (showQuickChatModal below), unchanged.
const QUICK_CHAT_TEXT_MAX_LENGTH = 40
const selectedQuickChatViewId = ref('')
const selectedQuickChatView = computed(() => quickChatMessages.value.find(m => m.id === selectedQuickChatViewId.value) || null)
const quickChatSaving = ref(false)
const quickChatFormError = ref('')
const deletingQuickChatId = ref('')
const showQuickChatModal = ref(false)
const emptyQuickChatForm = () => ({ id: '', text: '', sortOrder: 0, cMoonIds: [], captainOnly: false })
const quickChatForm = reactive(emptyQuickChatForm())

function resetQuickChatForm() {
  quickChatFormError.value = ''
  Object.assign(quickChatForm, emptyQuickChatForm())
  showQuickChatModal.value = false
}

function startNewQuickChat() {
  resetQuickChatForm()
  showQuickChatModal.value = true
}

function startEditQuickChat(m) {
  resetQuickChatForm()
  quickChatForm.id = m.id
  quickChatForm.text = m.text
  quickChatForm.sortOrder = m.sortOrder ?? 0
  quickChatForm.cMoonIds = [...(m.cMoonIds || [])]
  quickChatForm.captainOnly = !!m.captainOnly
  showQuickChatModal.value = true
}

// Display helper for the view-card/select list below — "All cMoons" (the default, and what
// every message had before this feature existed) vs. the specific teams it's restricted to.
function quickChatCMoonsLabel(m) {
  if (!m?.cMoonIds?.length) return 'All cMoons'
  const names = m.cMoonIds.map(id => cmoonTeams.value.find(c => c.id === id)?.name || 'Unknown cMoon')
  return names.join(', ')
}

// Display helper — folds the captainOnly flag into the same cMoon-scope label so the select
// option and detail card both show one combined line (e.g. "Team A only · Captains only").
function quickChatScopeLabel(m) {
  const base = quickChatCMoonsLabel(m)
  return m?.captainOnly ? `${base} · Captains only` : base
}

async function saveQuickChat() {
  quickChatFormError.value = ''
  const text = quickChatForm.text.trim()
  if (!text) { quickChatFormError.value = 'Text is required.'; return }
  if (text.length > QUICK_CHAT_TEXT_MAX_LENGTH) {
    quickChatFormError.value = `Text must be ${QUICK_CHAT_TEXT_MAX_LENGTH} characters or fewer.`
    return
  }
  const sortOrder = Math.trunc(Number(quickChatForm.sortOrder)) || 0

  quickChatSaving.value = true
  try {
    const body = { text, sortOrder, cMoonIds: quickChatForm.cMoonIds, captainOnly: quickChatForm.captainOnly }
    if (quickChatForm.id) {
      await $fetch(`/api/admin/cmoon-quick-chat-messages/${quickChatForm.id}`, { method: 'PUT', body })
    } else {
      const res = await $fetch('/api/admin/cmoon-quick-chat-messages', { method: 'POST', body })
      quickChatForm.id = res.id
    }
    // Select it in the dropdown so saving (create or edit alike) shows its own detail panel
    // right away instead of leaving the picker back at the placeholder.
    selectedQuickChatViewId.value = quickChatForm.id
    resetQuickChatForm()
    await load()
  } catch (e) {
    quickChatFormError.value = e?.data?.statusMessage || 'Failed to save quick-chat message'
  } finally {
    quickChatSaving.value = false
  }
}

async function removeQuickChat(m) {
  if (!confirm(`Delete quick-chat message "${m.text}"? This can't be undone.`)) return
  deletingQuickChatId.value = m.id
  try {
    await $fetch(`/api/admin/cmoon-quick-chat-messages/${m.id}`, { method: 'DELETE' })
    if (quickChatForm.id === m.id) resetQuickChatForm()
    if (selectedQuickChatViewId.value === m.id) selectedQuickChatViewId.value = ''
    await load()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete quick-chat message'
  } finally {
    deletingQuickChatId.value = ''
  }
}

// ── Elements (typing catalog — weak-to/strong-against matchups, assigned by id on the enemy
// member form below and chosen by players in their own settings) ─────────────────────────────
const elementSaving = ref(false)
const elementFormError = ref('')
const deletingElementId = ref('')
// Keyed per element id (same reasoning as matchupDrafts below) — an in-flight add or a
// validation error on one element's own mini-form must never disable the button or show an
// error message on every OTHER element's card too.
const matchupSavingByElement = reactive({})
const matchupErrorByElement = reactive({})
const deletingMatchupId = ref('')

const emptyElementForm = () => ({ id: '', name: '', color: '#e67e22', playerChoice: false, sortOrder: 0 })
const elementForm = reactive(emptyElementForm())

// A fresh "add a matchup" row, keyed per element id so each element card's own inline add-matchup
// mini-form has an independent draft — typing into one card must never leak into, or be submitted
// from, another card's inputs.
const emptyMatchupDraft = () => ({ otherElementId: '', kind: 'WEAK_TO', value: 150 })
const matchupDrafts = reactive({})
function draftFor(elementId) {
  if (!matchupDrafts[elementId]) matchupDrafts[elementId] = emptyMatchupDraft()
  return matchupDrafts[elementId]
}

// Elements expand (same accordion pattern as factions below) to show/manage their own
// matchups; the element's own name/color/sort/player-choice fields moved into a modal.
const expandedElementId = ref('')
function toggleElementExpanded(id) {
  expandedElementId.value = expandedElementId.value === id ? '' : id
}

const showElementModal = ref(false)
function startNewElement() {
  resetElementForm()
  showElementModal.value = true
}

function resetElementForm() {
  elementFormError.value = ''
  Object.assign(elementForm, emptyElementForm())
  showElementModal.value = false
}

function startEditElement(el) {
  resetElementForm()
  elementForm.id = el.id
  elementForm.name = el.name
  elementForm.color = el.color
  elementForm.playerChoice = !!el.playerChoice
  elementForm.sortOrder = el.sortOrder ?? 0
  showElementModal.value = true
}

async function saveElement() {
  elementFormError.value = ''
  if (!elementForm.name.trim()) { elementFormError.value = 'Name is required.'; return }
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(elementForm.color.trim())) {
    elementFormError.value = 'Color must be a hex value like #e67e22.'
    return
  }
  const sortOrder = Math.trunc(Number(elementForm.sortOrder)) || 0

  elementSaving.value = true
  try {
    const body = { name: elementForm.name.trim(), color: elementForm.color.trim(), playerChoice: elementForm.playerChoice, sortOrder }
    if (elementForm.id) {
      await $fetch(`/api/admin/cmoon-elements/${elementForm.id}`, { method: 'PUT', body })
    } else {
      const res = await $fetch('/api/admin/cmoon-elements', { method: 'POST', body })
      elementForm.id = res.id
    }
    resetElementForm()
    await load()
  } catch (e) {
    elementFormError.value = e?.data?.statusMessage || 'Failed to save element'
  } finally {
    elementSaving.value = false
  }
}

async function removeElement(el) {
  const usage = []
  if (el.playerUsageCount) usage.push(`${el.playerUsageCount} player(s)`)
  if (el.enemyMemberUsageCount) usage.push(`${el.enemyMemberUsageCount} enemy member(s)`)
  const usageNote = usage.length ? ` ${usage.join(' and ')} currently have it chosen/assigned — they'll simply lose it.` : ''
  if (!confirm(`Delete element "${el.name}"? This can't be undone.${usageNote}`)) return
  deletingElementId.value = el.id
  try {
    await $fetch(`/api/admin/cmoon-elements/${el.id}`, { method: 'DELETE' })
    if (elementForm.id === el.id) resetElementForm()
    await load()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete element'
  } finally {
    deletingElementId.value = ''
  }
}

async function addMatchup(elementId) {
  matchupErrorByElement[elementId] = ''
  const draft = draftFor(elementId)
  const value = Math.trunc(Number(draft.value))
  if (!draft.otherElementId) { matchupErrorByElement[elementId] = 'Pick the other element.'; return }
  if (!Number.isInteger(value) || value < 1 || value > 500) {
    matchupErrorByElement[elementId] = 'Value must be between 1 and 500.'
    return
  }
  matchupSavingByElement[elementId] = true
  try {
    await $fetch(`/api/admin/cmoon-elements/${elementId}/matchups`, {
      method: 'POST', body: { otherElementId: draft.otherElementId, kind: draft.kind, value },
    })
    Object.assign(draft, emptyMatchupDraft())
    await load()
  } catch (e) {
    matchupErrorByElement[elementId] = e?.data?.statusMessage || 'Failed to add matchup'
  } finally {
    matchupSavingByElement[elementId] = false
  }
}

async function removeMatchup(matchupId) {
  deletingMatchupId.value = matchupId
  try {
    await $fetch(`/api/admin/cmoon-element-matchups/${matchupId}`, { method: 'DELETE' })
    await load()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to remove matchup'
  } finally {
    deletingMatchupId.value = ''
  }
}

// ── Factions ───────────────────────────────────────────────────────
const factionSaving = ref(false)
const factionFormError = ref('')
const deletingFactionId = ref('')
const factionPendingFile = ref(null)
const factionPendingFilePreviewUrl = ref(null)
const factionUploadingImage = ref(false)
const factionImageError = ref('')
const factionSavedImagePath = ref('')
const factionPendingMusicFile = ref(null)
const factionUploadingMusic = ref(false)
const factionMusicError = ref('')
const factionSavedMusicPath = ref('')

// ── Faction default battle sounds (six slots, uploaded via cmoon-enemy-factions/[id]/sound —
// FACTION_DEFAULT_SOUND_SLOTS in server/utils/cmoonEnemy.js is the source of truth for the field
// names; kept in sync here by hand, same as SOUND_SLOTS/MEMBER_SOUND_SLOTS below) ──────────────
const FACTION_SOUND_SLOTS = [
  { key: 'appear', field: 'defaultAppearSoundPath', label: 'Appearance', help: 'Default for a member with no appearance sound of its own.' },
  { key: 'damageTaken', field: 'defaultDamageTakenSoundPath', label: 'Damage taken', help: "Default for a member with no damage-taken sound of its own." },
  { key: 'damageAvoided', field: 'defaultDamageAvoidedSoundPath', label: 'Damage avoided', help: 'Default for a member with no damage-avoided sound of its own.' },
  { key: 'attacking', field: 'defaultAttackingSoundPath', label: 'Attacking', help: "Default for a member with no attacking sound of its own." },
  { key: 'victory', field: 'defaultVictorySoundPath', label: 'Victory (enemy defeated)', help: 'Default for a member with no victory sound of its own.' },
  { key: 'defeat', field: 'defaultDefeatSoundPath', label: 'Defeat (enemy wins)', help: 'Default for a member with no defeat sound of its own.' },
]
const emptyFactionSoundState = () => ({ pendingFile: null, uploading: false, error: '', savedPath: '' })
const factionSoundState = reactive(Object.fromEntries(FACTION_SOUND_SLOTS.map(s => [s.key, emptyFactionSoundState()])))

function resetFactionSoundState() {
  for (const s of FACTION_SOUND_SLOTS) Object.assign(factionSoundState[s.key], emptyFactionSoundState())
}

function onFactionSoundFile(slotKey, ev) {
  const state = factionSoundState[slotKey]
  state.error = ''
  const f = ev.target.files?.[0] || null
  if (f && !['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    state.error = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    state.error = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  state.pendingFile = f
}

async function uploadFactionSoundFor(slotKey, id) {
  const slot = FACTION_SOUND_SLOTS.find(s => s.key === slotKey)
  const state = factionSoundState[slotKey]
  if (!state.pendingFile || !id) return
  state.uploading = true
  state.error = ''
  try {
    const fd = new FormData()
    fd.append('audio', state.pendingFile)
    fd.append('slot', slot.field)
    const res = await $fetch(`/api/admin/cmoon-enemy-factions/${id}/sound`, { method: 'POST', body: fd })
    state.savedPath = res.soundPath || state.savedPath
    state.pendingFile = null
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    state.uploading = false
  }
}

async function uploadFactionSound(slotKey) {
  if (!factionForm.id) return
  await uploadFactionSoundFor(slotKey, factionForm.id)
  await load()
}

const emptyFactionForm = () => ({ id: '', name: '', description: '', active: true, sortOrder: 0, appearEffectId: '', specialAttackId: '', defaultMapId: '' })
const factionForm = reactive(emptyFactionForm())
const factionPreviewImageSrc = computed(() => factionPendingFilePreviewUrl.value || factionSavedImagePath.value || '')

function clearFactionPendingFile() {
  if (factionPendingFilePreviewUrl.value) { try { URL.revokeObjectURL(factionPendingFilePreviewUrl.value) } catch {} }
  factionPendingFile.value = null
  factionPendingFilePreviewUrl.value = null
}

function resetFactionForm() {
  factionFormError.value = ''
  factionImageError.value = ''
  clearFactionPendingFile()
  factionSavedImagePath.value = ''
  factionPendingMusicFile.value = null
  factionMusicError.value = ''
  factionSavedMusicPath.value = ''
  resetFactionSoundState()
  Object.assign(factionForm, emptyFactionForm())
  showFactionModal.value = false
}

function startEditFaction(f) {
  resetFactionForm()
  factionForm.id = f.id
  factionForm.name = f.name
  factionForm.description = f.description || ''
  factionForm.active = !!f.active
  factionForm.sortOrder = f.sortOrder
  factionForm.appearEffectId = f.appearEffectId || ''
  factionForm.specialAttackId = f.specialAttackId || ''
  factionForm.defaultMapId = f.defaultMapId || ''
  factionSavedImagePath.value = f.bannerImagePath || ''
  factionSavedMusicPath.value = f.battleMusicPath || ''
  for (const s of FACTION_SOUND_SLOTS) factionSoundState[s.key].savedPath = f[s.field] || ''
  showFactionModal.value = true
}

function onFactionMusicFile(ev) {
  factionMusicError.value = ''
  const f = ev.target.files?.[0] || null
  if (f && !['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    // A fast client-side hint only — the real check is server-side magic-byte sniffing
    // (audioUploadValidation.js), since browsers are inconsistent about audio MIME types.
    factionMusicError.value = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    factionMusicError.value = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  factionPendingMusicFile.value = f
}

async function uploadFactionMusicFor(id) {
  if (!factionPendingMusicFile.value || !id) return
  factionUploadingMusic.value = true
  factionMusicError.value = ''
  try {
    const fd = new FormData()
    fd.append('audio', factionPendingMusicFile.value)
    const res = await $fetch(`/api/admin/cmoon-enemy-factions/${id}/music`, { method: 'POST', body: fd })
    factionSavedMusicPath.value = res.battleMusicPath || factionSavedMusicPath.value
    factionPendingMusicFile.value = null
  } catch (e) {
    factionMusicError.value = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    factionUploadingMusic.value = false
  }
}

async function uploadFactionMusic() {
  if (!factionPendingMusicFile.value || !factionForm.id) return
  await uploadFactionMusicFor(factionForm.id)
  await load()
}

function onFactionFile(ev) {
  factionImageError.value = ''
  const f = ev.target.files?.[0] || null
  if (f && !['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(f.type)) {
    factionImageError.value = 'PNG, JPEG, WEBP, or GIF only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 5 * 1024 * 1024) {
    factionImageError.value = 'Image must be 5MB or smaller.'
    ev.target.value = ''
    return
  }
  clearFactionPendingFile()
  factionPendingFile.value = f
  factionPendingFilePreviewUrl.value = f ? URL.createObjectURL(f) : null
}

async function uploadFactionImageFor(id) {
  if (!factionPendingFile.value || !id) return
  factionUploadingImage.value = true
  factionImageError.value = ''
  try {
    const fd = new FormData()
    fd.append('image', factionPendingFile.value)
    const res = await $fetch(`/api/admin/cmoon-enemy-factions/${id}/image`, { method: 'POST', body: fd })
    factionSavedImagePath.value = res.bannerImagePath || factionSavedImagePath.value
    clearFactionPendingFile()
  } catch (e) {
    factionImageError.value = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    factionUploadingImage.value = false
  }
}

async function uploadFactionImage() {
  if (!factionPendingFile.value || !factionForm.id) return
  await uploadFactionImageFor(factionForm.id)
  await load()
}

async function saveFaction() {
  factionFormError.value = ''
  if (!factionForm.name.trim()) { factionFormError.value = 'Name is required.'; return }

  factionSaving.value = true
  try {
    const body = {
      name: factionForm.name.trim(),
      description: factionForm.description.trim() || null,
      active: factionForm.active,
      sortOrder: Math.trunc(Number(factionForm.sortOrder)) || 0,
      appearEffectId: factionForm.appearEffectId || null,
      specialAttackId: factionForm.specialAttackId || null,
      defaultMapId: factionForm.defaultMapId || null,
    }
    if (factionForm.id) {
      await $fetch(`/api/admin/cmoon-enemy-factions/${factionForm.id}`, { method: 'PUT', body })
    } else {
      const res = await $fetch('/api/admin/cmoon-enemy-factions', { method: 'POST', body })
      factionForm.id = res.id
    }
    if (factionPendingFile.value) await uploadFactionImageFor(factionForm.id)
    if (factionPendingMusicFile.value) await uploadFactionMusicFor(factionForm.id)
    for (const s of FACTION_SOUND_SLOTS) {
      if (factionSoundState[s.key].pendingFile) await uploadFactionSoundFor(s.key, factionForm.id)
    }
    resetFactionForm()
    await load()
  } catch (e) {
    factionFormError.value = e?.data?.statusMessage || 'Failed to save faction'
  } finally {
    factionSaving.value = false
  }
}

async function removeFaction(f) {
  if (f.memberCount > 0) return
  if (!confirm(`Delete faction "${f.name}"? This can't be undone.`)) return
  deletingFactionId.value = f.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-factions/${f.id}`, { method: 'DELETE' })
    if (factionForm.id === f.id) resetFactionForm()
    await load()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete faction'
  } finally {
    deletingFactionId.value = ''
  }
}

// ── Faction taunts (CMoonEnemyTaunt) — server/utils/cmoonEnemy.js#TAUNT_TRIGGERS is the source
// of truth for the trigger values; kept in sync here by hand, same as every other enum list in
// this file. Taunts can only attach to an already-created faction (same "needs its id" gate
// rewards/sounds above use), so this whole section is hidden while factionForm.id is empty. ────
const TAUNT_TRIGGER_GROUPS = [
  { key: 'APPEAR', label: 'Appear taunts', help: "One is shown (and played, if it has a sound) at random whenever the battle popup first reveals a member of this faction." },
  { key: 'CRIT', label: 'Crit taunts', help: 'One is shown (and played) at random whenever a member of this faction lands a critical hit on the player.' },
]
const factionTauntsByTrigger = computed(() => {
  const all = factions.value.find(f => f.id === factionForm.id)?.taunts || []
  return {
    APPEAR: all.filter(t => t.trigger === 'APPEAR'),
    CRIT: all.filter(t => t.trigger === 'CRIT'),
  }
})

const emptyTauntForm = () => ({ trigger: 'APPEAR', text: '' })
const tauntForm = reactive(emptyTauntForm())
const tauntFormError = ref('')
const tauntSaving = ref(false)
// Per-row UI state, lazily created — keyed by taunt id rather than folded into the taunt object
// itself, same "server data and local edit-draft state stay separate" discipline the sound-slot
// states above follow.
const tauntRowState = reactive({})
function ensureTauntRowState(id) {
  if (!tauntRowState[id]) {
    tauntRowState[id] = {
      editingText: false, textDraft: '', savingEdit: false,
      pendingSoundFile: null, uploadingSound: false,
      deleting: false, error: '',
    }
  }
  return tauntRowState[id]
}

async function addTaunt() {
  tauntFormError.value = ''
  if (!factionForm.id) return
  if (!tauntForm.text.trim()) { tauntFormError.value = 'Text is required.'; return }
  tauntSaving.value = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-factions/${factionForm.id}/taunts`, {
      method: 'POST', body: { trigger: tauntForm.trigger, text: tauntForm.text.trim() },
    })
    Object.assign(tauntForm, emptyTauntForm())
    await load()
  } catch (e) {
    tauntFormError.value = e?.data?.statusMessage || 'Failed to add taunt'
  } finally {
    tauntSaving.value = false
  }
}

function startTauntTextEdit(t) {
  const state = ensureTauntRowState(t.id)
  state.textDraft = t.text
  state.editingText = true
  state.error = ''
}
function cancelTauntTextEdit(t) {
  const state = ensureTauntRowState(t.id)
  state.editingText = false
}
async function saveTauntText(t) {
  const state = ensureTauntRowState(t.id)
  if (!state.textDraft.trim()) { state.error = 'Text is required.'; return }
  state.savingEdit = true
  state.error = ''
  try {
    await $fetch(`/api/admin/cmoon-enemy-taunts/${t.id}`, { method: 'PUT', body: { text: state.textDraft.trim() } })
    state.editingText = false
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Failed to save'
  } finally {
    state.savingEdit = false
  }
}

async function toggleTauntActive(t, active) {
  const state = ensureTauntRowState(t.id)
  state.error = ''
  try {
    await $fetch(`/api/admin/cmoon-enemy-taunts/${t.id}`, { method: 'PUT', body: { active } })
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Failed to save'
  }
}

function onTauntSoundFile(id, ev) {
  const state = ensureTauntRowState(id)
  state.error = ''
  const f = ev.target.files?.[0] || null
  if (f && !['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    state.error = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    state.error = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  state.pendingSoundFile = f
}

async function uploadTauntSound(id) {
  const state = ensureTauntRowState(id)
  if (!state.pendingSoundFile) return
  state.uploadingSound = true
  state.error = ''
  try {
    const fd = new FormData()
    fd.append('audio', state.pendingSoundFile)
    await $fetch(`/api/admin/cmoon-enemy-taunts/${id}/sound`, { method: 'POST', body: fd })
    state.pendingSoundFile = null
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    state.uploadingSound = false
  }
}

async function removeTaunt(t) {
  if (!confirm('Remove this taunt?')) return
  const state = ensureTauntRowState(t.id)
  state.deleting = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-taunts/${t.id}`, { method: 'DELETE' })
    delete tauntRowState[t.id]
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Failed to remove taunt'
    state.deleting = false
  }
}

// ── Members ────────────────────────────────────────────────────────
const memberSaving = ref(false)
const memberFormError = ref('')
const deletingMemberId = ref('')
const resettingId = ref('')
const previewMemberId = ref(null)
const startingRaidPreviewId = ref('')
const editingMemberHasBattles = ref(false)
const editingMemberRewards = ref([])
const editingMemberCaptureRewards = ref([])
const editingMemberWindUpMoves = ref([])
const editingMemberSpecialAttacks = ref([])
const editingMemberElementShifts = ref([])
const memberPendingFile = ref(null)
const memberPendingFilePreviewUrl = ref(null)
const memberUploadingImage = ref(false)
const memberImageError = ref('')
const memberSavedImagePath = ref('')

// ── Battle sounds (six independent slots, uploaded via cmoon-enemy-members/[id]/sound —
// server/utils/cmoonEnemy.js#MEMBER_SOUND_SLOTS is the source of truth for the field names; kept
// in sync here by hand since that file is server-only) ──────────────
// Mirrors server/utils/cmoonEnemy.js's ENEMY_RANKS/RANK_LABELS (named RANKS here since this
// file has no blackjackEngine.js-style collision to avoid) — duplicated client-side rather than
// imported, since that file is server-only and can't be imported client-side.
const RANKS = ['GOON', 'ENFORCER', 'UNDERBOSS', 'FINAL_BOSS']
const RANK_LABELS = { GOON: 'Goon', ENFORCER: 'Enforcer', UNDERBOSS: 'Underboss', FINAL_BOSS: 'Final Boss' }
const RANK_BADGE_CLASS = {
  GOON: 'bg-gray-200 text-gray-700',
  ENFORCER: 'bg-blue-100 text-blue-700',
  UNDERBOSS: 'bg-purple-100 text-purple-700',
  FINAL_BOSS: 'bg-red-100 text-red-700',
}

const SOUND_SLOTS = [
  { key: 'appear', field: 'appearSoundPath', label: 'Appearance', help: 'Plays when this enemy first appears in the popup.' },
  { key: 'damageTaken', field: 'damageTakenSoundPath', label: 'Damage taken', help: "Plays when the player's attack lands on this enemy." },
  { key: 'damageAvoided', field: 'damageAvoidedSoundPath', label: 'Damage avoided', help: "Plays when this enemy blocks the player's attack." },
  { key: 'attacking', field: 'attackingSoundPath', label: 'Attacking', help: "Plays when this enemy's attack lands on the player." },
  { key: 'victory', field: 'victorySoundPath', label: 'Victory (enemy defeated)', help: 'Plays when the player defeats this enemy.' },
  { key: 'defeat', field: 'defeatSoundPath', label: 'Defeat (enemy wins)', help: 'Plays when this enemy defeats the player.' },
]
const emptySoundState = () => ({ pendingFile: null, uploading: false, error: '', savedPath: '' })
const memberSoundState = reactive(Object.fromEntries(SOUND_SLOTS.map(s => [s.key, emptySoundState()])))

function resetMemberSoundState() {
  for (const s of SOUND_SLOTS) Object.assign(memberSoundState[s.key], emptySoundState())
}

function onSoundFile(slotKey, ev) {
  const state = memberSoundState[slotKey]
  state.error = ''
  const f = ev.target.files?.[0] || null
  if (f && !['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    // A fast client-side hint only — browsers are inconsistent about the MIME type they report
    // for audio, so the real check is server-side magic-byte sniffing (audioUploadValidation.js).
    state.error = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    state.error = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  state.pendingFile = f
}

async function uploadSoundFor(slotKey, id) {
  const slot = SOUND_SLOTS.find(s => s.key === slotKey)
  const state = memberSoundState[slotKey]
  if (!state.pendingFile || !id) return
  state.uploading = true
  state.error = ''
  try {
    const fd = new FormData()
    fd.append('audio', state.pendingFile)
    fd.append('slot', slot.field)
    const res = await $fetch(`/api/admin/cmoon-enemy-members/${id}/sound`, { method: 'POST', body: fd })
    state.savedPath = res.soundPath || state.savedPath
    state.pendingFile = null
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    state.uploading = false
  }
}

async function uploadSound(slotKey) {
  if (!memberForm.id) return
  await uploadSoundFor(slotKey, memberForm.id)
  await load()
}

const emptyMemberForm = () => ({
  id: '', factionId: '', name: '', maxHp: 5, battleMode: 'PER_PLAYER', rank: 'GOON', minPriorDefeats: 0,
  occurrencePercent: 50,
  cMoonPointsReward: 10, critChanceAgainstPercent: 0, critChanceFromPercent: 0,
  attackAccuracyPercent: 100, baseDamage: 1, elementId: '',
  attackChancePercent: 50, pityThreshold: 0, firstWinBonusPoints: 0,
  active: true, sortOrder: 0,
  isRaidBoss: false, raidAnnouncementText: '', raidOneTime: false, raidCooldownMinutes: 0,
  maxParticipants: 4, raidRoundLimit: 300, windUpEnabled: false, overrideMapId: '',
  catchable: false, catchRatePercent: 0,
  raidPhasesEnabled: false, raidPhaseAttackChanceStep: 10, raidPhaseBaseDamageStep: 1, raidPhaseStaggerRounds: 2, raidPhaseStaggerDamageBonus: 1,
  raidMomentumEnabled: false, raidMomentumHitsToCharge: 15, raidMomentumDamageBonus: 1, raidMomentumDurationRounds: 5,
  raidEnrageEnabled: false, raidEnrageAfterRounds: 25, raidEnrageAttackChanceStep: 15, raidEnrageBaseDamageStep: 1,
  raidUltimateEnabled: false, raidUltimateEveryRounds: 12, raidUltimateBaseDamage: 2, raidUltimateTelegraphRounds: 1,
  raidTeamComboEnabled: false, raidTeamComboMinHitters: 3, raidTeamComboBonusDamage: 2,
  raidDamageBonus: 0, raidMilestonesEnabled: false,
  raidSizeScalingEnabled: true, raidSizeScalingMinPercent: 50,
  raidDifficultyTiersEnabled: false, raidDifficultyEasyPercent: 50, raidDifficultyMediumPercent: 75, raidDifficultyHardPercent: 100,
})
const memberForm = reactive(emptyMemberForm())
const memberPreviewImageSrc = computed(() => memberPendingFilePreviewUrl.value || memberSavedImagePath.value || '')

function clearMemberPendingFile() {
  if (memberPendingFilePreviewUrl.value) { try { URL.revokeObjectURL(memberPendingFilePreviewUrl.value) } catch {} }
  memberPendingFile.value = null
  memberPendingFilePreviewUrl.value = null
}

function resetMemberForm() {
  memberFormError.value = ''
  memberImageError.value = ''
  clearMemberPendingFile()
  memberSavedImagePath.value = ''
  resetMemberSoundState()
  editingMemberHasBattles.value = false
  editingMemberRewards.value = []
  editingMemberCaptureRewards.value = []
  editingMemberWindUpMoves.value = []
  editingMemberSpecialAttacks.value = []
  editingMemberElementShifts.value = []
  resetRewardForm()
  resetWindUpMoveForm()
  resetMemberSpecialAttackForm()
  resetMemberElementShiftForm()
  autoBalanceResult.value = null
  autoBalanceError.value = ''
  Object.assign(memberForm, emptyMemberForm())
  showMemberModal.value = false
}

// Ticked every 30s purely to force raidBossStatus()/the Revive button's re-evaluation as a
// cooldown actually elapses — without this, an admin watching the page would keep seeing a stale
// "on cooldown" label (and a hidden Revive button) for a boss that's already raidable again,
// until some unrelated reactive update or a page reload happened to refresh it.
const nowTick = ref(Date.now())
let nowTickTimer = null

// Mirrors checkRaidBossAvailability (server/utils/cmoonEnemyRaid.js) purely for display — the
// server is always the authority on whether a raid can actually start, this just tells an admin
// at a glance why one might currently be blocked.
function raidBossStatus(m) {
  if (!m.isRaidBoss || !m.raidDefeatedAt) return null
  if (m.raidOneTime) return 'raid defeated — awaiting revive'
  if (m.raidCooldownMinutes > 0) {
    const availableAt = new Date(m.raidDefeatedAt).getTime() + m.raidCooldownMinutes * 60000
    if (availableAt > nowTick.value) return `raid cooldown until ${new Date(availableAt).toLocaleString()}`
  }
  return null
}
function formatCooldown(minutes) {
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`
  return `${Math.round(minutes / 1440)}d`
}

function startEditMember(m) {
  resetMemberForm()
  Object.assign(memberForm, {
    id: m.id, factionId: m.factionId, name: m.name, maxHp: m.maxHp, battleMode: m.battleMode, rank: m.rank || 'GOON',
    minPriorDefeats: m.minPriorDefeats ?? 0, occurrencePercent: m.occurrencePercent ?? 50,
    cMoonPointsReward: m.cMoonPointsReward, critChanceAgainstPercent: m.critChanceAgainstPercent ?? 0,
    critChanceFromPercent: m.critChanceFromPercent ?? 0,
    attackAccuracyPercent: m.attackAccuracyPercent ?? 100,
    baseDamage: m.baseDamage ?? 1, elementId: m.elementId || '',
    attackChancePercent: m.attackChancePercent ?? 50, pityThreshold: m.pityThreshold ?? 0,
    firstWinBonusPoints: m.firstWinBonusPoints ?? 0,
    active: !!m.active, sortOrder: m.sortOrder,
    isRaidBoss: !!m.isRaidBoss, raidAnnouncementText: m.raidAnnouncementText || '',
    raidOneTime: !!m.raidOneTime, raidCooldownMinutes: m.raidCooldownMinutes ?? 0,
    maxParticipants: m.maxParticipants ?? 4, raidRoundLimit: m.raidRoundLimit ?? 300, windUpEnabled: !!m.windUpEnabled,
    overrideMapId: m.overrideMapId || '',
    catchable: !!m.catchable, catchRatePercent: m.catchRatePercent ?? 0,
    raidPhasesEnabled: !!m.raidPhasesEnabled,
    raidPhaseAttackChanceStep: m.raidPhaseAttackChanceStep ?? 10, raidPhaseBaseDamageStep: m.raidPhaseBaseDamageStep ?? 1,
    raidPhaseStaggerRounds: m.raidPhaseStaggerRounds ?? 2, raidPhaseStaggerDamageBonus: m.raidPhaseStaggerDamageBonus ?? 1,
    raidMomentumEnabled: !!m.raidMomentumEnabled,
    raidMomentumHitsToCharge: m.raidMomentumHitsToCharge ?? 15, raidMomentumDamageBonus: m.raidMomentumDamageBonus ?? 1,
    raidMomentumDurationRounds: m.raidMomentumDurationRounds ?? 5,
    raidEnrageEnabled: !!m.raidEnrageEnabled,
    raidEnrageAfterRounds: m.raidEnrageAfterRounds ?? 25, raidEnrageAttackChanceStep: m.raidEnrageAttackChanceStep ?? 15,
    raidEnrageBaseDamageStep: m.raidEnrageBaseDamageStep ?? 1,
    raidUltimateEnabled: !!m.raidUltimateEnabled,
    raidUltimateEveryRounds: m.raidUltimateEveryRounds ?? 12, raidUltimateBaseDamage: m.raidUltimateBaseDamage ?? 2,
    raidUltimateTelegraphRounds: m.raidUltimateTelegraphRounds ?? 1,
    raidTeamComboEnabled: !!m.raidTeamComboEnabled,
    raidTeamComboMinHitters: m.raidTeamComboMinHitters ?? 3, raidTeamComboBonusDamage: m.raidTeamComboBonusDamage ?? 2,
    raidDamageBonus: m.raidDamageBonus ?? 0, raidMilestonesEnabled: !!m.raidMilestonesEnabled,
    raidSizeScalingEnabled: m.raidSizeScalingEnabled !== false, raidSizeScalingMinPercent: m.raidSizeScalingMinPercent ?? 50,
    raidDifficultyTiersEnabled: !!m.raidDifficultyTiersEnabled,
    raidDifficultyEasyPercent: m.raidDifficultyEasyPercent ?? 50,
    raidDifficultyMediumPercent: m.raidDifficultyMediumPercent ?? 75,
    raidDifficultyHardPercent: m.raidDifficultyHardPercent ?? 100,
  })
  memberSavedImagePath.value = m.imagePath || ''
  for (const s of SOUND_SLOTS) memberSoundState[s.key].savedPath = m[s.field] || ''
  editingMemberHasBattles.value = !!m.hasBattles
  editingMemberRewards.value = m.rewards || []
  editingMemberCaptureRewards.value = m.captureRewards || []
  editingMemberWindUpMoves.value = m.windUpMoves || []
  editingMemberSpecialAttacks.value = m.specialAttacks || []
  editingMemberElementShifts.value = m.elementShifts || []
  showMemberModal.value = true
}

function onMemberFile(ev) {
  memberImageError.value = ''
  const f = ev.target.files?.[0] || null
  if (f && !['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(f.type)) {
    memberImageError.value = 'PNG, JPEG, WEBP, or GIF only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 5 * 1024 * 1024) {
    memberImageError.value = 'Image must be 5MB or smaller.'
    ev.target.value = ''
    return
  }
  clearMemberPendingFile()
  memberPendingFile.value = f
  memberPendingFilePreviewUrl.value = f ? URL.createObjectURL(f) : null
}

async function uploadMemberImageFor(id) {
  if (!memberPendingFile.value || !id) return
  memberUploadingImage.value = true
  memberImageError.value = ''
  try {
    const fd = new FormData()
    fd.append('image', memberPendingFile.value)
    const res = await $fetch(`/api/admin/cmoon-enemy-members/${id}/image`, { method: 'POST', body: fd })
    memberSavedImagePath.value = res.imagePath || memberSavedImagePath.value
    clearMemberPendingFile()
  } catch (e) {
    memberImageError.value = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    memberUploadingImage.value = false
  }
}

async function uploadMemberImage() {
  if (!memberPendingFile.value || !memberForm.id) return
  await uploadMemberImageFor(memberForm.id)
  await load()
}

async function saveMember() {
  memberFormError.value = ''
  if (!memberForm.factionId) { memberFormError.value = 'Pick a faction.'; return }
  if (!memberForm.name.trim()) { memberFormError.value = 'Name is required.'; return }
  const maxHp = Math.trunc(Number(memberForm.maxHp))
  if (!Number.isInteger(maxHp) || maxHp < 1 || maxHp > 10000) { memberFormError.value = 'Max HP must be between 1 and 10000.'; return }
  const cMoonPointsReward = Math.trunc(Number(memberForm.cMoonPointsReward))
  if (!Number.isInteger(cMoonPointsReward) || cMoonPointsReward < 0 || cMoonPointsReward > 5000) {
    memberFormError.value = 'cMoon points reward must be between 0 and 5000.'
    return
  }
  const critChanceAgainstPercent = Math.trunc(Number(memberForm.critChanceAgainstPercent))
  if (!Number.isInteger(critChanceAgainstPercent) || critChanceAgainstPercent < 0 || critChanceAgainstPercent > 100) {
    memberFormError.value = 'Crit chance against this enemy must be between 0 and 100.'
    return
  }
  const critChanceFromPercent = Math.trunc(Number(memberForm.critChanceFromPercent))
  if (!Number.isInteger(critChanceFromPercent) || critChanceFromPercent < 0 || critChanceFromPercent > 100) {
    memberFormError.value = 'Crit chance from this enemy must be between 0 and 100.'
    return
  }
  const attackAccuracyPercent = Math.trunc(Number(memberForm.attackAccuracyPercent))
  if (!Number.isInteger(attackAccuracyPercent) || attackAccuracyPercent < 0 || attackAccuracyPercent > 100) {
    memberFormError.value = 'Attack accuracy must be between 0 and 100.'
    return
  }
  const baseDamage = Math.trunc(Number(memberForm.baseDamage))
  if (!Number.isInteger(baseDamage) || baseDamage < 1 || baseDamage > 100) {
    memberFormError.value = 'Base damage must be between 1 and 100.'
    return
  }
  const attackChancePercent = Math.trunc(Number(memberForm.attackChancePercent))
  if (!Number.isInteger(attackChancePercent) || attackChancePercent < 0 || attackChancePercent > 100) {
    memberFormError.value = 'Attack chance must be between 0 and 100.'
    return
  }
  const pityThreshold = Math.trunc(Number(memberForm.pityThreshold))
  if (!Number.isInteger(pityThreshold) || pityThreshold < 0 || pityThreshold > 50) {
    memberFormError.value = 'Reward pity threshold must be between 0 and 50.'
    return
  }
  const firstWinBonusPoints = Math.trunc(Number(memberForm.firstWinBonusPoints))
  if (!Number.isInteger(firstWinBonusPoints) || firstWinBonusPoints < 0 || firstWinBonusPoints > 5000) {
    memberFormError.value = 'First-win bonus points must be between 0 and 5000.'
    return
  }
  const minPriorDefeats = Math.trunc(Number(memberForm.minPriorDefeats))
  if (!Number.isInteger(minPriorDefeats) || minPriorDefeats < 0 || minPriorDefeats > 100000) {
    memberFormError.value = 'Minimum personal wins to unlock must be between 0 and 100000.'
    return
  }
  const occurrencePercent = Math.trunc(Number(memberForm.occurrencePercent))
  if (!Number.isInteger(occurrencePercent) || occurrencePercent < 1 || occurrencePercent > 100) {
    memberFormError.value = 'Occurrence weight must be between 1 and 100.'
    return
  }
  const raidAnnouncementText = memberForm.raidAnnouncementText?.trim() || ''
  if (raidAnnouncementText.length > 500) {
    memberFormError.value = 'Raid announcement must be 500 characters or fewer.'
    return
  }
  // Mirrors the server's own rule (isRaidBoss requires rank FINAL_BOSS) rather than letting a
  // stale checkbox from before a rank change get silently rejected by the API.
  const isRaidBoss = memberForm.rank === 'FINAL_BOSS' && memberForm.isRaidBoss
  const raidCooldownMinutes = Math.trunc(Number(memberForm.raidCooldownMinutes)) || 0
  if (!Number.isInteger(raidCooldownMinutes) || raidCooldownMinutes < 0 || raidCooldownMinutes > 43200) {
    memberFormError.value = 'Raid cooldown must be between 0 and 43200 minutes.'
    return
  }
  const maxParticipants = Math.trunc(Number(memberForm.maxParticipants)) || 4
  if (!Number.isInteger(maxParticipants) || maxParticipants < 1 || maxParticipants > 8) {
    memberFormError.value = 'Max participants must be between 1 and 8.'
    return
  }
  const raidRoundLimit = Math.trunc(Number(memberForm.raidRoundLimit)) || 300
  if (!Number.isInteger(raidRoundLimit) || raidRoundLimit < 50 || raidRoundLimit > 10000) {
    memberFormError.value = 'Round limit must be between 50 and 10000.'
    return
  }
  // Epic-feel escalation toggles — same "clamp + range-check every numeric field" discipline as
  // every field above, mirroring the server's own isValidIntInRange checks in cmoonEnemy.js so a
  // bad value is caught here instead of round-tripping to the API first.
  const epicFeelFields = [
    ['raidPhaseAttackChanceStep', 0, 100, 'Phase attack-chance step'],
    ['raidPhaseBaseDamageStep', 0, 100, 'Phase base-damage step'],
    ['raidPhaseStaggerRounds', 0, 20, 'Phase stagger rounds'],
    ['raidPhaseStaggerDamageBonus', 0, 50, 'Phase stagger damage bonus'],
    ['raidMomentumHitsToCharge', 1, 1000, 'Momentum hits-to-charge'],
    ['raidMomentumDamageBonus', 0, 50, 'Momentum damage bonus'],
    ['raidMomentumDurationRounds', 1, 50, 'Momentum duration'],
    ['raidEnrageAfterRounds', 1, 10000, 'Enrage round threshold'],
    ['raidEnrageAttackChanceStep', 0, 100, 'Enrage attack-chance step'],
    ['raidEnrageBaseDamageStep', 0, 100, 'Enrage base-damage step'],
    ['raidUltimateEveryRounds', 2, 10000, 'Ultimate round interval'],
    ['raidUltimateBaseDamage', 1, 100, 'Ultimate base damage'],
    ['raidUltimateTelegraphRounds', 1, 10, 'Ultimate telegraph rounds'],
    ['raidTeamComboMinHitters', 2, 8, 'Team combo minimum hitters'],
    ['raidTeamComboBonusDamage', 1, 100, 'Team combo bonus damage'],
    ['raidDamageBonus', 0, 50, 'Raid damage bonus'],
    ['raidSizeScalingMinPercent', 1, 100, 'Party-size scaling minimum %'],
    ['raidDifficultyEasyPercent', 1, 100, 'Easy difficulty %'],
    ['raidDifficultyMediumPercent', 1, 100, 'Medium difficulty %'],
    ['raidDifficultyHardPercent', 1, 100, 'Hard difficulty %'],
  ]
  const epicFeelValues = {}
  for (const [key, min, max, label] of epicFeelFields) {
    const value = Math.trunc(Number(memberForm[key]))
    if (!Number.isInteger(value) || value < min || value > max) {
      memberFormError.value = `${label} must be between ${min} and ${max}.`
      return
    }
    epicFeelValues[key] = value
  }
  if (memberForm.raidUltimateEnabled && epicFeelValues.raidUltimateTelegraphRounds >= epicFeelValues.raidUltimateEveryRounds) {
    memberFormError.value = 'Ultimate telegraph rounds must be fewer than the round interval.'
    return
  }

  memberSaving.value = true
  try {
    const body = {
      factionId: memberForm.factionId,
      name: memberForm.name.trim(),
      maxHp,
      battleMode: memberForm.battleMode,
      rank: memberForm.rank,
      minPriorDefeats,
      occurrencePercent,
      cMoonPointsReward,
      critChanceAgainstPercent,
      critChanceFromPercent,
      attackAccuracyPercent,
      baseDamage,
      elementId: memberForm.elementId || null,
      attackChancePercent,
      pityThreshold,
      firstWinBonusPoints,
      active: memberForm.active,
      sortOrder: Math.trunc(Number(memberForm.sortOrder)) || 0,
      isRaidBoss,
      raidAnnouncementText: raidAnnouncementText || null,
      // NOT gated by isRaidBoss, unlike the checkbox's own value above — raidOneTime persists
      // independent of the on/off switch, same stance raidAnnouncementText/raidCooldownMinutes
      // already take (see raidOneTime's own schema comment), so toggling raid mode off and back
      // on later doesn't silently reset it.
      raidOneTime: memberForm.raidOneTime,
      raidCooldownMinutes,
      maxParticipants,
      raidRoundLimit,
      windUpEnabled: memberForm.windUpEnabled,
      overrideMapId: memberForm.overrideMapId || null,
      catchable: memberForm.catchable,
      catchRatePercent: Math.trunc(Number(memberForm.catchRatePercent)) || 0,
      raidPhasesEnabled: memberForm.raidPhasesEnabled,
      raidMomentumEnabled: memberForm.raidMomentumEnabled,
      raidEnrageEnabled: memberForm.raidEnrageEnabled,
      raidUltimateEnabled: memberForm.raidUltimateEnabled,
      raidTeamComboEnabled: memberForm.raidTeamComboEnabled,
      raidMilestonesEnabled: memberForm.raidMilestonesEnabled,
      raidSizeScalingEnabled: memberForm.raidSizeScalingEnabled,
      raidDifficultyTiersEnabled: memberForm.raidDifficultyTiersEnabled,
      ...epicFeelValues,
    }
    let id = memberForm.id
    if (id) {
      await $fetch(`/api/admin/cmoon-enemy-members/${id}`, { method: 'PUT', body })
    } else {
      const res = await $fetch('/api/admin/cmoon-enemy-members', { method: 'POST', body })
      id = res.id
      memberForm.id = id
    }
    if (memberPendingFile.value) await uploadMemberImageFor(id)
    for (const s of SOUND_SLOTS) {
      if (memberSoundState[s.key].pendingFile) await uploadSoundFor(s.key, id)
    }
    await load()
    // Re-select the freshly saved member from the reloaded list so its rewards/hasBattles reflect
    // the DB, rather than trusting this form's own local state.
    const fresh = members.value.find(m => m.id === id)
    if (fresh) startEditMember(fresh)
  } catch (e) {
    memberFormError.value = e?.data?.statusMessage || 'Failed to save member'
  } finally {
    memberSaving.value = false
  }
}

// ── Automate difficulty (see server/utils/cmoonRaidBalance.js for the solver) ──
const autoBalancing = ref(false)
const autoBalanceError = ref('')
const autoBalanceResult = ref(null)
const autoBalanceTargetWinRate = ref(25)

async function autoBalanceDifficulty() {
  if (!memberForm.maxHp || autoBalancing.value) return
  autoBalancing.value = true
  autoBalanceError.value = ''
  autoBalanceResult.value = null
  try {
    const result = await $fetch('/api/admin/cmoon-enemy-members/auto-balance', {
      method: 'POST',
      body: {
        maxHp: memberForm.maxHp,
        targetWinRatePercent: autoBalanceTargetWinRate.value,
        windUpEnabled: memberForm.windUpEnabled,
        // Whatever wind-up moves are already saved for this member — a brand-new member has none
        // yet, which the solver treats the same as the feature being off.
        windUpMoves: editingMemberWindUpMoves.value.map(w => ({
          occurrencePercent: w.occurrencePercent, bonusType: w.bonusType, bonusAmount: w.bonusAmount,
        })),
      },
    })
    // Rounded here, not left as the solver's one-decimal-precision values (e.g. 62.7): saveMember()
    // truncates every stat field to a whole number before persisting (CMoonEnemyMember's columns
    // are Int), so leaving a decimal in these inputs would silently drop up to a full percentage
    // point versus the nearest whole number — the admin would see "~25.3% win rate" and believe
    // that's what got saved, when Math.trunc would actually save a stat further from the target.
    memberForm.attackChancePercent = Math.round(result.attackChancePercent)
    memberForm.critChanceFromPercent = Math.round(result.critChanceFromPercent)
    memberForm.critChanceAgainstPercent = Math.round(result.critChanceAgainstPercent)
    memberForm.attackAccuracyPercent = result.attackAccuracyPercent
    memberForm.baseDamage = result.baseDamage
    memberForm.raidPhasesEnabled = result.raidPhasesEnabled
    memberForm.raidPhaseAttackChanceStep = result.raidPhaseAttackChanceStep
    memberForm.raidPhaseBaseDamageStep = result.raidPhaseBaseDamageStep
    memberForm.raidPhaseStaggerRounds = result.raidPhaseStaggerRounds
    memberForm.raidPhaseStaggerDamageBonus = result.raidPhaseStaggerDamageBonus
    memberForm.raidMomentumEnabled = result.raidMomentumEnabled
    memberForm.raidMomentumHitsToCharge = result.raidMomentumHitsToCharge
    memberForm.raidMomentumDamageBonus = result.raidMomentumDamageBonus
    memberForm.raidMomentumDurationRounds = result.raidMomentumDurationRounds
    memberForm.raidEnrageEnabled = result.raidEnrageEnabled
    memberForm.raidEnrageAfterRounds = result.raidEnrageAfterRounds
    memberForm.raidEnrageAttackChanceStep = result.raidEnrageAttackChanceStep
    memberForm.raidEnrageBaseDamageStep = result.raidEnrageBaseDamageStep
    memberForm.raidUltimateEnabled = result.raidUltimateEnabled
    memberForm.raidUltimateEveryRounds = result.raidUltimateEveryRounds
    memberForm.raidUltimateBaseDamage = result.raidUltimateBaseDamage
    memberForm.raidTeamComboEnabled = result.raidTeamComboEnabled
    memberForm.raidTeamComboMinHitters = result.raidTeamComboMinHitters
    memberForm.raidTeamComboBonusDamage = result.raidTeamComboBonusDamage
    autoBalanceResult.value = result
  } catch (e) {
    autoBalanceError.value = e?.data?.statusMessage || 'Failed to calculate stats'
  } finally {
    autoBalancing.value = false
  }
}

async function removeMember(m) {
  if (m.hasBattles) return
  if (!confirm(`Delete member "${m.name}"? This can't be undone.`)) return
  deletingMemberId.value = m.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-members/${m.id}`, { method: 'DELETE' })
    if (memberForm.id === m.id) resetMemberForm()
    await load()
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to delete member'
  } finally {
    deletingMemberId.value = ''
  }
}

async function resetMember(m) {
  resettingId.value = m.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-members/${m.id}/reset`, { method: 'POST' })
    await load()
    if (memberForm.id === m.id) {
      const fresh = members.value.find(x => x.id === m.id)
      if (fresh) startEditMember(fresh)
    }
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to revive member'
  } finally {
    resettingId.value = ''
  }
}

// Same "start over the socket, watch for the created/error pair, then navigate" pattern
// CMoonBattlePopupHost.vue's onFight() uses for a real raid — see
// server/utils/cmoonRaidPreviewSocket.js for why this is a fully separate, consequence-free
// engine rather than a flag on the real one. Other admins are notified server-side and can join
// from their own notifications drawer; this admin is taken straight to the live preview.
function startRaidPreview(m) {
  startingRaidPreviewId.value = m.id
  const previewSocket = useCMoonRaidPreviewSocket()
  previewSocket.lastError.value = ''
  previewSocket.raidState.value = null
  previewSocket.startRaid(m.id)
  const router = useRouter()
  const stopWatching = watch([previewSocket.raidState, previewSocket.lastError], ([state, err]) => {
    if (state?.id) {
      stopWatching()
      startingRaidPreviewId.value = ''
      router.push(`/cmoon-raid-preview/${state.id}`)
    } else if (err) {
      stopWatching()
      startingRaidPreviewId.value = ''
      loadError.value = err
    }
  })
}

// ── Rewards (per-member, add/remove one row at a time) ──────────────
const rewardSaving = ref(false)
const rewardFormError = ref('')
const deletingRewardId = ref('')
const rewardCtoonSearch = ref('')

const emptyRewardForm = () => ({ rewardType: 'CTOON', ctoonId: '', avatarId: '', backgroundId: '', packId: '', dropChancePercent: 10, quantity: 1, pointsAmount: 100, requiresFullParty: false, requiresMinDifficulty: '' })
const rewardForm = reactive(emptyRewardForm())

function resetRewardForm() {
  rewardFormError.value = ''
  rewardCtoonSearch.value = ''
  Object.assign(rewardForm, emptyRewardForm())
}

watch(() => rewardForm.rewardType, () => {
  rewardForm.ctoonId = ''
  rewardForm.avatarId = ''
  rewardForm.backgroundId = ''
  rewardForm.packId = ''
  rewardCtoonSearch.value = ''
})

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
  if (r.rewardType === 'CTOON') return r.ctoon?.name || 'Unknown cToon'
  if (r.rewardType === 'AVATAR') return r.avatar?.label || 'Unknown avatar'
  if (r.rewardType === 'POINTS') return `${r.quantity} points`
  if (r.rewardType === 'PACK') return r.pack?.name || 'Unknown pack'
  return r.background?.label || 'Unknown background'
}

async function addReward() {
  rewardFormError.value = ''
  if (!memberForm.id) return
  const dropChancePercent = Number(rewardForm.dropChancePercent)
  if (!Number.isFinite(dropChancePercent) || dropChancePercent < 0 || dropChancePercent > 100) {
    rewardFormError.value = 'Drop chance must be between 0 and 100.'
    return
  }
  const body = {
    rewardType: rewardForm.rewardType, dropChancePercent, requiresFullParty: !!rewardForm.requiresFullParty,
    requiresMinDifficulty: rewardForm.requiresMinDifficulty || null,
  }
  if (rewardForm.rewardType === 'CTOON') {
    if (!rewardForm.ctoonId) { rewardFormError.value = 'Pick a cToon.'; return }
    body.ctoonId = rewardForm.ctoonId
    const quantity = Math.trunc(Number(rewardForm.quantity)) || 1
    if (quantity < 1 || quantity > 20) { rewardFormError.value = 'Quantity must be between 1 and 20.'; return }
    body.quantity = quantity
  } else if (rewardForm.rewardType === 'AVATAR') {
    if (!rewardForm.avatarId) { rewardFormError.value = 'Pick an avatar.'; return }
    body.avatarId = rewardForm.avatarId
  } else if (rewardForm.rewardType === 'BACKGROUND') {
    if (!rewardForm.backgroundId) { rewardFormError.value = 'Pick a background.'; return }
    body.backgroundId = rewardForm.backgroundId
  } else if (rewardForm.rewardType === 'PACK') {
    if (!rewardForm.packId) { rewardFormError.value = 'Pick a pack.'; return }
    body.packId = rewardForm.packId
    const quantity = Math.trunc(Number(rewardForm.quantity)) || 1
    if (quantity < 1 || quantity > 20) { rewardFormError.value = 'Quantity must be between 1 and 20.'; return }
    body.quantity = quantity
  } else {
    // POINTS
    const pointsAmount = Math.trunc(Number(rewardForm.pointsAmount))
    if (!Number.isInteger(pointsAmount) || pointsAmount < 1 || pointsAmount > 5000) {
      rewardFormError.value = 'Points amount must be between 1 and 5000.'
      return
    }
    body.quantity = pointsAmount
  }

  rewardSaving.value = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-members/${memberForm.id}/rewards`, { method: 'POST', body })
    resetRewardForm()
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberRewards.value = fresh.rewards || []
  } catch (e) {
    rewardFormError.value = e?.data?.statusMessage || 'Failed to add prize'
  } finally {
    rewardSaving.value = false
  }
}

async function removeReward(r) {
  if (!confirm('Remove this prize row?')) return
  deletingRewardId.value = r.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-rewards/${r.id}`, { method: 'DELETE' })
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberRewards.value = fresh.rewards || []
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to remove prize'
  } finally {
    deletingRewardId.value = ''
  }
}

// CMoonEnemyRewardEditor (capture-prizes instance) does its own add/remove HTTP calls and just
// tells us when something changed — same resync shape as removeReward/addReward above.
async function onCaptureRewardsChanged() {
  await load()
  const fresh = members.value.find(m => m.id === memberForm.id)
  if (fresh) editingMemberCaptureRewards.value = fresh.captureRewards || []
}

// ── Wind-up/telegraph moves (per-member, add/remove one row at a time) — same shape as the
// rewards block above, see its own header comment for why editing a row is "remove and re-add". ──
const windUpMoveSaving = ref(false)
const windUpMoveFormError = ref('')
const deletingWindUpMoveId = ref('')

const emptyWindUpMoveForm = () => ({ telegraphMessage: '', direction: 'HIGH', occurrencePercent: 25, bonusType: 'HEAL_PARTY', bonusAmount: 1 })
const windUpMoveForm = reactive(emptyWindUpMoveForm())

function resetWindUpMoveForm() {
  windUpMoveFormError.value = ''
  Object.assign(windUpMoveForm, emptyWindUpMoveForm())
}

// ── Special-attack overrides (per-member, add/remove one row at a time) — same shape as the
// rewards/wind-up blocks above, see rewards' own header comment for why editing a row is "remove
// and re-add" instead of in-place. ───────────────────────────────────────────────────────────
const memberSpecialAttackSaving = ref(false)
const memberSpecialAttackFormError = ref('')
const deletingMemberSpecialAttackId = ref('')

const emptyMemberSpecialAttackForm = () => ({ specialAttackId: '', usePercent: 100 })
const memberSpecialAttackForm = reactive(emptyMemberSpecialAttackForm())

function resetMemberSpecialAttackForm() {
  memberSpecialAttackFormError.value = ''
  Object.assign(memberSpecialAttackForm, emptyMemberSpecialAttackForm())
}

async function addMemberSpecialAttack() {
  memberSpecialAttackFormError.value = ''
  if (!memberSpecialAttackForm.specialAttackId) { memberSpecialAttackFormError.value = 'Pick a special attack.'; return }
  const usePercent = Math.trunc(Number(memberSpecialAttackForm.usePercent)) || 100
  if (usePercent < 1 || usePercent > 100) { memberSpecialAttackFormError.value = 'Weight must be between 1 and 100.'; return }
  memberSpecialAttackSaving.value = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-members/${memberForm.id}/special-attacks`, {
      method: 'POST',
      body: { specialAttackId: memberSpecialAttackForm.specialAttackId, usePercent },
    })
    resetMemberSpecialAttackForm()
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberSpecialAttacks.value = fresh.specialAttacks || []
  } catch (e) {
    memberSpecialAttackFormError.value = e?.data?.statusMessage || 'Failed to add override'
  } finally {
    memberSpecialAttackSaving.value = false
  }
}

async function removeMemberSpecialAttack(s) {
  if (!confirm('Remove this special-attack override?')) return
  deletingMemberSpecialAttackId.value = s.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-member-special-attacks/${s.id}`, { method: 'DELETE' })
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberSpecialAttacks.value = fresh.specialAttacks || []
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to remove override'
  } finally {
    deletingMemberSpecialAttackId.value = ''
  }
}

// ── Element shifts (CMoonEnemyElementShift) — give THIS member one or more rules that swap its
// element mid-fight at a configured round number or HP percent (see that model's own schema
// comment). Only for an already-created member, same "add one, remove one" shape as the
// special-attack overrides block above. ───────────────────────────────────────────────────────
const memberElementShiftSaving = ref(false)
const memberElementShiftFormError = ref('')
const deletingMemberElementShiftId = ref('')

const emptyMemberElementShiftForm = () => ({ trigger: 'ROUND', value: 5, toElementId: '', sortOrder: 0 })
const memberElementShiftForm = reactive(emptyMemberElementShiftForm())

function resetMemberElementShiftForm() {
  memberElementShiftFormError.value = ''
  Object.assign(memberElementShiftForm, emptyMemberElementShiftForm())
}

async function addMemberElementShift() {
  memberElementShiftFormError.value = ''
  if (!memberElementShiftForm.toElementId) { memberElementShiftFormError.value = 'Pick a target element.'; return }
  const value = Math.trunc(Number(memberElementShiftForm.value))
  const [min, max] = memberElementShiftForm.trigger === 'ROUND' ? [1, 500] : [1, 99]
  if (!Number.isInteger(value) || value < min || value > max) {
    memberElementShiftFormError.value = `Value must be between ${min} and ${max} for this trigger.`
    return
  }
  memberElementShiftSaving.value = true
  try {
    const sortOrder = Math.trunc(Number(memberElementShiftForm.sortOrder)) || 0
    await $fetch(`/api/admin/cmoon-enemy-members/${memberForm.id}/element-shifts`, {
      method: 'POST',
      body: { trigger: memberElementShiftForm.trigger, value, toElementId: memberElementShiftForm.toElementId, sortOrder },
    })
    resetMemberElementShiftForm()
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberElementShifts.value = fresh.elementShifts || []
  } catch (e) {
    memberElementShiftFormError.value = e?.data?.statusMessage || 'Failed to add element shift'
  } finally {
    memberElementShiftSaving.value = false
  }
}

async function removeMemberElementShift(s) {
  if (!confirm('Remove this element shift?')) return
  deletingMemberElementShiftId.value = s.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-element-shifts/${s.id}`, { method: 'DELETE' })
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberElementShifts.value = fresh.elementShifts || []
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to remove element shift'
  } finally {
    deletingMemberElementShiftId.value = ''
  }
}

// ── Member taunts (CMoonEnemyMemberTaunt) — this member's own unique taunt pool, merged with its
// faction's shared pool server-side at battle/raid-start time (mergeTauntPools in
// cmoonEnemyBattle.js). Deliberately mirrors the faction taunts block above function-for-function
// (computed-off-the-list, add-one/remove-one, trigger locked after create) rather than sharing code
// with it, since the two pools hang off different parent records and different endpoints. ────────
const memberTauntsByTrigger = computed(() => {
  const all = members.value.find(m => m.id === memberForm.id)?.taunts || []
  return {
    APPEAR: all.filter(t => t.trigger === 'APPEAR'),
    CRIT: all.filter(t => t.trigger === 'CRIT'),
  }
})

const emptyMemberTauntForm = () => ({ trigger: 'APPEAR', text: '' })
const memberTauntForm = reactive(emptyMemberTauntForm())
const memberTauntFormError = ref('')
const memberTauntSaving = ref(false)
const memberTauntRowState = reactive({})
function ensureMemberTauntRowState(id) {
  if (!memberTauntRowState[id]) {
    memberTauntRowState[id] = {
      editingText: false, textDraft: '', savingEdit: false,
      pendingSoundFile: null, uploadingSound: false,
      deleting: false, error: '',
    }
  }
  return memberTauntRowState[id]
}

async function addMemberTaunt() {
  memberTauntFormError.value = ''
  if (!memberForm.id) return
  if (!memberTauntForm.text.trim()) { memberTauntFormError.value = 'Text is required.'; return }
  memberTauntSaving.value = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-members/${memberForm.id}/taunts`, {
      method: 'POST', body: { trigger: memberTauntForm.trigger, text: memberTauntForm.text.trim() },
    })
    Object.assign(memberTauntForm, emptyMemberTauntForm())
    await load()
  } catch (e) {
    memberTauntFormError.value = e?.data?.statusMessage || 'Failed to add taunt'
  } finally {
    memberTauntSaving.value = false
  }
}

function startMemberTauntTextEdit(t) {
  const state = ensureMemberTauntRowState(t.id)
  state.textDraft = t.text
  state.editingText = true
  state.error = ''
}
function cancelMemberTauntTextEdit(t) {
  const state = ensureMemberTauntRowState(t.id)
  state.editingText = false
}
async function saveMemberTauntText(t) {
  const state = ensureMemberTauntRowState(t.id)
  if (!state.textDraft.trim()) { state.error = 'Text is required.'; return }
  state.savingEdit = true
  state.error = ''
  try {
    await $fetch(`/api/admin/cmoon-enemy-member-taunts/${t.id}`, { method: 'PUT', body: { text: state.textDraft.trim() } })
    state.editingText = false
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Failed to save'
  } finally {
    state.savingEdit = false
  }
}

async function toggleMemberTauntActive(t, active) {
  const state = ensureMemberTauntRowState(t.id)
  state.error = ''
  try {
    await $fetch(`/api/admin/cmoon-enemy-member-taunts/${t.id}`, { method: 'PUT', body: { active } })
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Failed to save'
  }
}

function onMemberTauntSoundFile(id, ev) {
  const state = ensureMemberTauntRowState(id)
  state.error = ''
  const f = ev.target.files?.[0] || null
  if (f && !['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    state.error = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f && f.size > 3 * 1024 * 1024) {
    state.error = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  state.pendingSoundFile = f
}

async function uploadMemberTauntSound(id) {
  const state = ensureMemberTauntRowState(id)
  if (!state.pendingSoundFile) return
  state.uploadingSound = true
  state.error = ''
  try {
    const fd = new FormData()
    fd.append('audio', state.pendingSoundFile)
    await $fetch(`/api/admin/cmoon-enemy-member-taunts/${id}/sound`, { method: 'POST', body: fd })
    state.pendingSoundFile = null
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    state.uploadingSound = false
  }
}

async function removeMemberTaunt(t) {
  if (!confirm('Remove this taunt?')) return
  const state = ensureMemberTauntRowState(t.id)
  state.deleting = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-member-taunts/${t.id}`, { method: 'DELETE' })
    delete memberTauntRowState[t.id]
    await load()
  } catch (e) {
    state.error = e?.data?.statusMessage || 'Failed to remove taunt'
    state.deleting = false
  }
}

function windUpMoveLabel(w) {
  const bonus = w.bonusType === 'HEAL_PARTY' ? `heal party ${w.bonusAmount} HP` : `+${w.bonusAmount} dmg to boss`
  return `${w.direction} — "${w.telegraphMessage}" (${w.occurrencePercent}% chance, ${bonus} on a perfect block)`
}

async function addWindUpMove() {
  windUpMoveFormError.value = ''
  if (!memberForm.id) return
  const telegraphMessage = windUpMoveForm.telegraphMessage.trim()
  if (!telegraphMessage || telegraphMessage.length > 300) {
    windUpMoveFormError.value = 'Telegraph message is required (max 300 characters).'
    return
  }
  const occurrencePercent = Math.trunc(Number(windUpMoveForm.occurrencePercent))
  if (!Number.isInteger(occurrencePercent) || occurrencePercent < 0 || occurrencePercent > 100) {
    windUpMoveFormError.value = 'Occurrence chance must be between 0 and 100.'
    return
  }
  const bonusAmount = Math.trunc(Number(windUpMoveForm.bonusAmount))
  if (!Number.isInteger(bonusAmount) || bonusAmount < 1 || bonusAmount > 999) {
    windUpMoveFormError.value = 'Bonus amount must be between 1 and 999.'
    return
  }

  windUpMoveSaving.value = true
  try {
    await $fetch(`/api/admin/cmoon-enemy-members/${memberForm.id}/wind-up-moves`, {
      method: 'POST',
      body: { telegraphMessage, direction: windUpMoveForm.direction, occurrencePercent, bonusType: windUpMoveForm.bonusType, bonusAmount },
    })
    resetWindUpMoveForm()
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberWindUpMoves.value = fresh.windUpMoves || []
  } catch (e) {
    windUpMoveFormError.value = e?.data?.statusMessage || 'Failed to add wind-up move'
  } finally {
    windUpMoveSaving.value = false
  }
}

async function removeWindUpMove(w) {
  if (!confirm('Remove this wind-up move?')) return
  deletingWindUpMoveId.value = w.id
  try {
    await $fetch(`/api/admin/cmoon-enemy-wind-up-moves/${w.id}`, { method: 'DELETE' })
    await load()
    const fresh = members.value.find(m => m.id === memberForm.id)
    if (fresh) editingMemberWindUpMoves.value = fresh.windUpMoves || []
  } catch (e) {
    loadError.value = e?.data?.statusMessage || 'Failed to remove wind-up move'
  } finally {
    deletingWindUpMoveId.value = ''
  }
}

onMounted(() => {
  load()
  nowTickTimer = setInterval(() => { nowTick.value = Date.now() }, 30000)
})
onBeforeUnmount(() => {
  clearFactionPendingFile()
  clearMemberPendingFile()
  if (nowTickTimer) clearInterval(nowTickTimer)
})
</script>
