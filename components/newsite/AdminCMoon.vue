<template>
  <div class="admin-cmoon bg-gray-50 text-xs">
    <div class="px-2 py-2">
      <div class="flex items-center justify-between flex-wrap gap-2 mb-3">
        <h1 class="text-base font-semibold">cMoons</h1>
        <div class="flex items-center gap-2 flex-wrap">
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            :disabled="backfillRunning"
            title="Repairs a fixed bug where a large contribution could jump past an affinity level and forfeit that level's background/avatar reward"
            @click="runAffinityBackfill"
          >{{ backfillRunning ? 'Repairing…' : 'Repair missed affinity rewards' }}</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50"
            :disabled="!cmoons.length"
            title="Simulates the full new-player onboarding flow: team pick, join effect, and the join-prize reveal — navigates to the real cMoon page, but makes no real join or prize grant"
            @click="previewModalOpen = true"
          >Preview join flow</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            :disabled="!flagEnabled || cmoons.length < 2"
            :title="!flagEnabled ? 'Enable cMoons first' : ''"
            @click="balanceModalOpen = true"
          >Balance teams</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50"
            title="Recomputes cMoonPoints (and redoes ranks to match) for every current cMoon member, using the current points logic. Since cMoon Enemy Battle max HP is read live from each member's current rank, this also fixes HP for members who ranked up before the per-rank HP bonus existed. Use HP Catch Up instead if a whole cMoon's rank ladder may be missing."
            @click="recalcModalOpen = true"
          >Recalculate cMoon Points</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50"
            title="Repairs any cMoon whose rank ladder failed to fully set up, then recomputes every member's rank the same way Recalculate cMoon Points does — so cMoon Enemy Battle HP bonuses are correct for everyone's next new battle."
            @click="hpCatchUpModalOpen = true"
          >HP Catch Up</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50"
            title="Grants a flat bonus to every current cMoon member — a catch-up for members blocked from ever earning a live award by a scoring setting since corrected"
            @click="backfillModalOpen = true"
          >Backfill cMoon Points</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50"
            :disabled="!cmoons.length"
            title="Gives (or deducts) a one-off amount of cMoon points to a single player or a single team — never a blanket grant to everyone"
            @click="awardModalOpen = true"
          >Award cMoon Points</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md border border-red-300 bg-white text-red-700 hover:bg-red-50"
            title="Claws back any rank prize a member only received because of the old cMoonPoints bug, and resets that achievement so they can legitimately re-earn it. Run Recalculate cMoon Points first."
            @click="prizeRevokeModalOpen = true"
          >Revoke Invalid Rank Prizes</button>
          <button
            class="cm-tap px-3 text-xs font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
            @click="openCreateModal"
          >+ Create cMoon</button>
        </div>
      </div>
      <p v-if="backfillResult" class="text-[11px] text-gray-600 mb-3 -mt-2">{{ backfillResult }}</p>
      <p v-if="backfillError" class="text-[11px] text-red-600 mb-3 -mt-2">{{ backfillError }}</p>
      <p v-if="createWarning" class="text-[11px] text-amber-600 mb-3 -mt-2">{{ createWarning }}</p>

      <!-- Feature flag -->
      <div class="bg-white rounded border p-3 mb-4">
        <label class="flex items-center gap-2">
          <input type="checkbox" v-model="flagEnabled" :disabled="flagSaving" @change="toggleFlag" />
          <span class="font-medium">cMoons enabled</span>
        </label>
        <p class="text-[11px] text-gray-600 mt-1">
          Off by default. New players get a "Choose your cMoon" prompt when they join, with the
          option to skip it — a player who skips (or hasn't decided) can always join later from
          the cMoons navigation page. There's no deadline and no auto-assignment.
        </p>
        <p v-if="cMoonEnabledAt" class="text-[11px] text-gray-600 mt-1">
          Launched {{ formatDate(cMoonEnabledAt) }}
        </p>

        <div class="border-t pt-3 mt-3">
          <label class="block text-xs font-medium mb-1">Opt-out rejoin cooldown (days)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="optOutCooldownDays" type="number" min="0" max="365" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="cooldownSaving" @click="saveCooldown"
            >{{ cooldownSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            How long a player who skipped/opted out must wait before "Join a cMoon" on the cMoons
            navigation page works again. 0 = no wait. Applied together with each cMoon's own
            "Allow opt-out join" toggle below — both must allow it.
          </p>
          <p v-if="cooldownError" class="text-[11px] text-red-600 mt-1">{{ cooldownError }}</p>
        </div>

        <div class="border-t pt-3 mt-3">
          <label class="flex items-center gap-2">
            <input type="checkbox" v-model="enemyBattlesEnabled" :disabled="enemyBattlesFlagSaving" @change="toggleEnemyBattlesFlag" />
            <span class="font-medium">cMoon Enemy Battles enabled</span>
          </label>
          <p class="text-[11px] text-gray-600 mt-1">
            Off by default. When off, the "random encounter" popup below never appears and starting
            a new battle is blocked outright — a battle already in progress when this is turned off
            is unaffected and can still be finished.
          </p>

          <label class="block text-xs font-medium mb-1 mt-3">Enemy battle popup appearance rate (%)</label>
          <div class="flex items-center gap-2 flex-wrap">
            <input
              v-model.number="battlePopupChancePercent" type="number" min="0" max="100" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <label class="block text-xs font-medium ml-3">Solo enemy cooldown (min)</label>
            <input
              v-model.number="battlePopupCooldownMinutes" type="number" min="0" max="1440" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <label class="block text-xs font-medium ml-3">Raid boss cooldown (min)</label>
            <input
              v-model.number="raidBattlePopupCooldownMinutes" type="number" min="0" max="1440" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="battlePopupSaving" @click="saveBattlePopupSettings"
            >{{ battlePopupSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Chance the cMoon Enemy Battles popup rolls on any page navigation (0 = never). The two
            cooldowns are fully independent thresholds: "Solo enemy cooldown" only throttles how
            soon a player can fight another SOLO enemy after actually fighting one, and "Raid boss
            cooldown" only throttles how soon they can START another raid after actually starting
            one — fighting solo never delays a raid and starting a raid never delays a solo fight
            (joining a raid someone else started never counts against either). Clicking "Not now"
            costs nothing on either — it doesn't start that cooldown, so the next navigation rolls
            fresh. Has no effect while Enemy Battles is disabled above. Manage the enemies
            themselves on the
            <NuxtLink to="/admin/cMoonEnemies" class="text-indigo-600 hover:underline">Manage cMoon Enemies</NuxtLink> page.
          </p>
          <p v-if="battlePopupError" class="text-[11px] text-red-600 mt-1">{{ battlePopupError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Non-raid-boss spawn cap</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="spawnCapCount" type="number" min="0" max="1000" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <label class="block text-xs font-medium ml-3">per (hours)</label>
            <input
              v-model.number="spawnCapWindowHours" type="number" min="1" max="720" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="spawnCapSaving" @click="saveSpawnCap"
            >{{ spawnCapSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            How many non-raid-boss battles one player can actually START within a rolling window —
            e.g. 4 per 4 hours. Declining an offer never counts against this. 0 = unlimited. Raid
            bosses are never capped by this (they already have their own one-time/cooldown gate per
            boss); once a player hits the cap, they can still
            encounter a raid boss, just not another regular enemy, until the window rolls forward.
          </p>
          <p v-if="spawnCapError" class="text-[11px] text-red-600 mt-1">{{ spawnCapError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Default HP (1-50)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="enemyBattleDefaultHp" type="number" min="1" max="50" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="defaultHpSaving" @click="saveDefaultHp"
            >{{ defaultHpSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Every player's starting/max HP for a cMoon Enemy Battle (solo or raid), before any
            per-rank bonus set on the Rank Ladder below. Each round deals at most one hit either
            way, so keep this in line with enemy HP on the
            <NuxtLink to="/admin/cMoonEnemies" class="text-indigo-600 hover:underline">Manage cMoon Enemies</NuxtLink> page.
          </p>
          <p v-if="defaultHpError" class="text-[11px] text-red-600 mt-1">{{ defaultHpError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Starting stamina / block counter damage</label>
          <div class="flex items-center gap-2 flex-wrap">
            <input
              v-model.number="enemyBattleStartingStamina" type="number" min="0" max="50" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <label class="block text-xs font-medium ml-2">counter dmg</label>
            <input
              v-model.number="enemyBattleBlockCounterDamage" type="number" min="0" max="50" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="staminaSaving" @click="saveStamina"
            >{{ staminaSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Solo battles only. Every attack costs 1 stamina (starting pool above); choosing to
            block refills 1, capped back at that same starting value — a player hits 0 and can't
            attack again until they block at least once. A successful block also chips the enemy
            for the counter-damage amount, on top of its existing 1-HP self-heal, so blocking
            contributes toward winning instead of being pure defense. 0 starting stamina disables
            the whole mechanic (unlimited attacks, the old behavior); 0 counter damage leaves
            block as heal-only.
          </p>
          <p v-if="staminaError" class="text-[11px] text-red-600 mt-1">{{ staminaError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Raid boss Discord announcement channel</label>
          <div class="flex items-center gap-2">
            <input
              v-model.trim="raidBossDiscordChannelId" type="text" inputmode="numeric" placeholder="Channel ID (blank = default announcements channel)"
              class="cm-field flex-1 min-w-0 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidBossChannelSaving" @click="saveRaidBossDiscordChannel"
            >{{ raidBossChannelSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Every raid boss's announcement, round-by-round feed, and recap now posts here — one
            shared channel for all teams, with each raid boss getting its own single ongoing
            Discord thread (reused across every raid against it) instead of flooding individual
            cMoon team channels. Blank falls back to the site's default announcements channel.
          </p>
          <p v-if="raidBossChannelError" class="text-[11px] text-red-600 mt-1">{{ raidBossChannelError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Raid join window, in seconds (15-120)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="raidJoinWindowSeconds" type="number" min="15" max="120" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidJoinWindowSaving" @click="saveRaidJoinWindow"
            >{{ raidJoinWindowSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            How long a FORMING raid's join window stays open by default before it auto-starts. A raid leader
            can also keep their own lobby open past this (or vote to cut it to 5 seconds) from the raid page.
          </p>
          <p v-if="raidJoinWindowError" class="text-[11px] text-red-600 mt-1">{{ raidJoinWindowError }}</p>

          <label class="flex items-center gap-2 mt-3">
            <input type="checkbox" :checked="raidJoinWindowAutoStartEnabled" @change="saveRaidJoinWindowAutoStart($event.target.checked)" />
            <span class="font-medium">Join window auto-starts the raid</span>
          </label>
          <p class="text-[11px] text-gray-600 mt-1">
            On by default. Turn off to stop the countdown above from ever force-starting a raid on
            its own — players reported losing a raid (and the cooldown with it) just for forgetting
            to click "Start now" in time. With this off, a raid only ever begins once it fills every
            seat, the leader clicks "Start now," or enough players vote to start early; the lobby
            otherwise just keeps waiting.
          </p>
          <p v-if="raidJoinWindowAutoStartError" class="text-[11px] text-red-600 mt-1">{{ raidJoinWindowAutoStartError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Last-joiner grace period, in seconds (0-30)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="raidLastJoinerGraceSeconds" type="number" min="0" max="30" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidLastJoinerGraceSaving" @click="saveRaidLastJoinerGrace"
            >{{ raidLastJoinerGraceSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            How long combat waits once the party's last seat fills before actually starting, so that
            last joiner has a moment to pick their special attack instead of the fight already being
            underway the instant they join. 0 starts combat immediately, same as before this setting
            existed.
          </p>
          <p v-if="raidLastJoinerGraceError" class="text-[11px] text-red-600 mt-1">{{ raidLastJoinerGraceError }}</p>

          <label class="flex items-center gap-2 mt-3">
            <input type="checkbox" v-model="raidRejoinCooldownEnabled" />
            <span class="font-medium">Raid rejoin cooldown</span>
          </label>
          <div class="flex items-center gap-2 mt-1">
            <label class="block text-xs font-medium">Cooldown (seconds, 0-10000)</label>
            <input
              v-model.number="raidRejoinCooldownSeconds" type="number" min="0" max="10000" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidRejoinCooldownSaving" @click="saveRaidRejoinCooldown"
            >{{ raidRejoinCooldownSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Off by default. When on, a player who actually fought in a raid (win, loss, or an AFK
            kick mid-combat) must wait this many seconds before starting or joining another raid —
            stops someone cycling straight from one raid into the next and clogging the lobby.
            Leaving or cancelling a raid that never started combat never costs this cooldown.
          </p>
          <p v-if="raidRejoinCooldownError" class="text-[11px] text-red-600 mt-1">{{ raidRejoinCooldownError }}</p>

          <label class="flex items-center gap-2 mt-3">
            <input type="checkbox" v-model="raidAfkKickPenaltyEnabled" />
            <span class="font-medium">Extra cooldown for AFK-kicked raiders</span>
          </label>
          <div class="flex items-center gap-2 mt-1">
            <label class="block text-xs font-medium">Cooldown (seconds, 0-10000)</label>
            <input
              v-model.number="raidAfkKickPenaltySeconds" type="number" min="0" max="10000" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidAfkKickPenaltySaving" @click="saveRaidAfkKickPenalty"
            >{{ raidAfkKickPenaltySaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Off by default. Stacks on top of the rejoin cooldown above, but only for a player who was
            actually AFK-kicked out of a raid mid-combat ({{ raidAfkKickRounds }} straight round{{ raidAfkKickRounds === 1 ? '' : 's' }} with no action
            taken, see the threshold below) — never for a normal win or loss. Player feedback: when
            1-2 people bail on a full party, everyone else is stuck fighting at the difficulty locked
            in for the original headcount; this gives quitting specifically its own, harsher cost. An
            AFK-kicked player already forfeits that raid's own rewards regardless of this setting.
          </p>
          <p v-if="raidAfkKickPenaltyError" class="text-[11px] text-red-600 mt-1">{{ raidAfkKickPenaltyError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">Move decision timer, in seconds (5-120)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="raidRoundTimeoutSeconds" type="number" min="5" max="120" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidRoundTimeoutSaving" @click="saveRaidRoundTimeout"
            >{{ raidRoundTimeoutSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            How long each player gets to choose their move every combat round before the round
            resolves without their input (a missed deadline counts toward the AFK-kick threshold
            below). Only affects a raid created after this is saved — never an already-IN_PROGRESS
            round's current deadline.
          </p>
          <p v-if="raidRoundTimeoutError" class="text-[11px] text-red-600 mt-1">{{ raidRoundTimeoutError }}</p>

          <label class="block text-xs font-medium mb-1 mt-3">AFK-kick threshold, in consecutive rounds (1-20)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="raidAfkKickRounds" type="number" min="1" max="20" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidAfkKickRoundsSaving" @click="saveRaidAfkKickRounds"
            >{{ raidAfkKickRoundsSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            How many consecutive rounds a player can take no action before being removed from an
            IN_PROGRESS raid outright, forfeiting that raid's rewards. Only affects a raid created
            after this is saved.
          </p>
          <p v-if="raidAfkKickRoundsError" class="text-[11px] text-red-600 mt-1">{{ raidAfkKickRoundsError }}</p>

          <div class="pt-1 mt-3 border-t">
            <span class="text-xs font-medium">Countdown-to-start sound</span>
            <p class="text-[11px] text-gray-600 mt-0.5">
              Plays once for every participant the instant a raid's join window fills and the final
              "party's full — fight starts in Xs" grace countdown begins — one track for the whole
              site, same "universal, not per-boss" scope as Manage cMoon Enemies' own capture music.
              Only affects a raid created after this is saved.
            </p>
            <div class="flex items-center gap-4 flex-wrap mt-1">
              <audio v-if="raidCountdownSoundPath" :src="raidCountdownSoundPath" controls class="h-8" style="max-width: 220px;" />
              <span v-else class="text-[10px] text-gray-400">No sound</span>
              <div class="space-y-2 flex-1 min-w-[200px]">
                <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="block w-full" @change="uploadRaidCountdownSound" />
                <p v-if="raidCountdownSoundError" class="text-[11px] text-red-600">{{ raidCountdownSoundError }}</p>
                <button
                  v-if="raidCountdownSoundPath" type="button" class="text-[11px] text-red-600 hover:underline disabled:opacity-40"
                  :disabled="raidCountdownSoundSaving" @click="removeRaidCountdownSound"
                >Remove</button>
              </div>
            </div>
          </div>

          <label class="block text-xs font-medium mb-1 mt-3">Solo raid reward multiplier, % (100-500)</label>
          <div class="flex items-center gap-2">
            <input
              v-model.number="raidSoloRewardMultiplierPercent" type="number" min="100" max="500" inputmode="numeric"
              class="cm-field w-20 border rounded px-2 py-1" style="font-size:16px"
            />
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="raidSoloRewardSaving" @click="saveRaidSoloRewardMultiplier"
            >{{ raidSoloRewardSaving ? 'Saving…' : 'Save' }}</button>
          </div>
          <p class="text-[11px] text-gray-600 mt-1">
            Multiplies the cMoon points a raid awards when it resolves with exactly one participant (fought
            alone, by choice or because nobody else joined in time). 100 = no bonus. Points only — item/cToon
            drop chances are unaffected.
          </p>
          <p v-if="raidSoloRewardError" class="text-[11px] text-red-600 mt-1">{{ raidSoloRewardError }}</p>
        </div>
      </div>

      <!-- Team Discord Events: every cosmetic "post something to a cMoon's own Discord channel"
           feature on top of the existing raid/riddle/hunt integrations — see
           server/utils/cmoonDiscordEvents.js for the shared implementation. One combined save
           button (not one per field) since every field here funnels through that same endpoint
           and none of it is order-sensitive. -->
      <div class="bg-white rounded border p-3 mb-4">
        <h2 class="text-sm font-semibold mb-1">Team Discord Events</h2>
        <p class="text-[11px] text-gray-600 mb-3">
          Fun, low-cost celebration posts to each cMoon's own Discord channel (falls back to the
          raid boss announcement channel above, then the site default). Every toggle below is
          independently off by default.
        </p>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="teamMilestoneEnabled" type="checkbox" class="cm-tap" />
              Team milestone posts
            </label>
            <p class="text-[11px] text-gray-500 mt-1 mb-2">
              Posts when a team's total enemies-defeated or team points crosses a round number.
            </p>
            <div class="flex items-center gap-2">
              <label class="text-xs w-28">Every N enemies</label>
              <input v-model.number="teamMilestoneEnemiesInterval" type="number" min="1" max="100000" inputmode="numeric" class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px" />
            </div>
            <div class="flex items-center gap-2 mt-1">
              <label class="text-xs w-28">Every N points</label>
              <input v-model.number="teamMilestonePointsInterval" type="number" min="1" max="1000000" inputmode="numeric" class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px" />
            </div>
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="rankUpAnnounceEnabled" type="checkbox" class="cm-tap" />
              Rank-up posts
            </label>
            <p class="text-[11px] text-gray-500 mt-1">
              Posts to a member's own team channel when they rank up (gameplay or the admin
              "Recalculate cMoon Points" tool's upgrades only — never a downgrade).
            </p>
            <div v-if="rankUpAnnounceEnabled" class="flex items-center gap-2 mt-1.5">
              <label class="text-xs w-28">Only announce</label>
              <select v-model.number="rankUpAnnounceMinSortOrder" class="cm-field border rounded px-2 py-1 text-xs" style="font-size:16px">
                <option :value="0">Every rank-up</option>
                <option v-for="t in rankTiers" :key="t.id" :value="t.sortOrder">{{ t.name }} and above</option>
              </select>
            </div>
            <p v-if="rankUpAnnounceEnabled" class="text-[11px] text-gray-500 mt-1">
              With many active members, every single promotion can flood a team channel — raise
              this to only celebrate the ones worth a shout-out.
            </p>
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="welcomePostEnabled" type="checkbox" class="cm-tap" />
              New-member welcome posts
            </label>
            <p class="text-[11px] text-gray-500 mt-1">
              Posts when a player genuinely joins a cMoon via self-selection — never on an admin
              reassignment, captain-align, Balance Teams, or an accepted team-change request.
            </p>
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="finalBossPingEnabled" type="checkbox" class="cm-tap" />
              Solo Final Boss appearance ping
            </label>
            <p class="text-[11px] text-gray-500 mt-1 mb-2">
              Pings a team's channel when a solo (non-raid) Final Boss-rank enemy appears for one
              of its members. A raid boss already gets its own announcement.
            </p>
            <div class="flex items-center gap-2">
              <label class="text-xs w-28">Cooldown (min)</label>
              <input v-model.number="finalBossPingCooldownMinutes" type="number" min="0" max="1440" inputmode="numeric" class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px" />
            </div>
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="weeklyRecapEnabled" type="checkbox" class="cm-tap" />
              Weekly top-slayer recap
            </label>
            <p class="text-[11px] text-gray-500 mt-1 mb-2">
              Posts each team's own top enemy-slayer of the past 7 days, on a schedule
              (America/Chicago).
            </p>
            <div class="flex items-center gap-2 flex-wrap">
              <select v-model.number="weeklyRecapDayOfWeek" class="cm-field border rounded px-2 py-1 text-xs">
                <option v-for="d in DAY_OF_WEEK_OPTIONS" :key="d.value" :value="d.value">{{ d.label }}</option>
              </select>
              <input v-model.number="weeklyRecapHour" type="number" min="0" max="23" inputmode="numeric" class="cm-field w-16 border rounded px-2 py-1" style="font-size:16px" placeholder="HH" />
              <span class="text-xs">:</span>
              <input v-model.number="weeklyRecapMinute" type="number" min="0" max="59" inputmode="numeric" class="cm-field w-16 border rounded px-2 py-1" style="font-size:16px" placeholder="MM" />
            </div>
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="seasonMvpRecapEnabled" type="checkbox" class="cm-tap" />
              End-of-season MVP recap
            </label>
            <p class="text-[11px] text-gray-500 mt-1">
              Posts each team's own season MVP the moment an admin starts a new season (see
              Seasonal Updates below) — not on a schedule.
            </p>
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs font-medium">
              <input v-model="sharedBossDefeatAnnounceEnabled" type="checkbox" class="cm-tap" />
              Server-wide community boss defeated
            </label>
            <p class="text-[11px] text-gray-500 mt-1">
              Posts once, server-wide (not to any one team's channel), the moment a Shared Pool
              enemy's community HP bar is actually brought to 0 by any player's hit.
            </p>
          </div>
        </div>

        <div class="mt-3">
          <button
            class="cm-tap px-3 py-1.5 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            :disabled="discordEventsSaving" @click="saveDiscordEvents"
          >{{ discordEventsSaving ? 'Saving…' : 'Save Discord Events Settings' }}</button>
          <p v-if="discordEventsError" class="text-[11px] text-red-600 mt-1">{{ discordEventsError }}</p>
        </div>
      </div>

      <!-- Scoring rules: the daily team-leaderboard bonus job's admin-editable knobs
           (see server/utils/cmoon.js runDailyCMoonScoring). Kept as one panel with
           sub-sections rather than a separate admin page/tab — it's config for the
           cMoons feature, same as the flag above, not a distinct resource. -->
      <div class="bg-white rounded border p-3 mb-4">
        <h2 class="text-sm font-semibold mb-1">Team Leaderboard Scoring Rules</h2>
        <p class="text-[11px] text-gray-600 mb-3">
          Controls the cMoon team-leaderboard bonus job, which now runs once every calendar day
          (America/Chicago) at the time set below, instead of once a week. Changes take effect
          starting the next daily run — past scores are never recalculated.
        </p>

        <div v-if="scoringLoading" class="text-gray-600">Loading…</div>
        <template v-else>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-medium mb-1">High Score points (weekly total)</label>
              <input v-model.number="scoring.highScorePoints" type="number" min="0" max="100000" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
              <p class="text-[11px] text-gray-500 mt-1">
                Per player, for holding rank #1 on an eligible game. Entered/measured as a weekly
                amount but paid out in daily installments (÷7, rounded) since the job now runs
                daily — {{ scoring.highScorePoints || 0 }} pts/week ≈ {{ Math.round((scoring.highScorePoints || 0) / 7) }} pts/day.
              </p>
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Top 10 points (weekly total)</label>
              <input v-model.number="scoring.top10Points" type="number" min="0" max="100000" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
              <p class="text-[11px] text-gray-500 mt-1">
                Per player, per source, for a top-{{ scoring.top10RankCutoff || 10 }} finish — on an
                enabled site-wide board below, or on any eligible game's own leaderboard (same games
                list as High Score) — also ÷7/day ≈ {{ Math.round((scoring.top10Points || 0) / 7) }} pts/day.
                Stacks: placing top-{{ scoring.top10RankCutoff || 10 }} in more than one source pays out for each.
              </p>
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Daily task points (weekly total)</label>
              <input v-model.number="scoring.dailyTaskPoints" type="number" min="0" max="100000" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
              <p class="text-[11px] text-gray-500 mt-1">
                Per player, per day a daily task was completed. Entered/measured as a weekly amount
                but paid out per completion (÷6, rounded) — {{ scoring.dailyTaskPoints || 0 }} pts/week
                ≈ {{ Math.round((scoring.dailyTaskPoints || 0) / 6) }} pts/completion.
              </p>
            </div>
          </div>

          <div class="border-t pt-3 mt-3">
            <label class="block text-xs font-medium mb-1">Run time (America/Chicago)</label>
            <div class="flex items-center gap-2">
              <select v-model.number="scoring.runHour" class="cm-field border rounded px-2 py-1" style="font-size:16px">
                <option v-for="h in 24" :key="h - 1" :value="h - 1">{{ String(h - 1).padStart(2, '0') }}</option>
              </select>
              <span class="text-gray-500">:</span>
              <select v-model.number="scoring.runMinute" class="cm-field border rounded px-2 py-1" style="font-size:16px">
                <option v-for="m in 12" :key="(m - 1) * 5" :value="(m - 1) * 5">{{ String((m - 1) * 5).padStart(2, '0') }}</option>
              </select>
              <span class="text-[11px] text-gray-500">CST/CDT</span>
            </div>
            <p class="text-[11px] text-gray-500 mt-1">
              Checked every 5 minutes, so the run can land up to ~5 minutes after this time, not
              to the exact second.
            </p>
            <p class="text-[11px] mt-1" :class="scoringJobStale ? 'text-amber-600 font-medium' : 'text-gray-500'">
              Last ran: {{ scoring.scoringLastRunDate ? formatRunDate(scoring.scoringLastRunDate) : 'never' }}
              <span v-if="scoringJobStale"> — this job may not be running; check the server.</span>
            </p>
            <p class="text-[11px] mt-1" :class="dailyTaskCronStale ? 'text-amber-600 font-medium' : 'text-gray-500'">
              Live daily-task cron last ran: {{ scoring.dailyTaskCronLastRanAt ? formatDate(scoring.dailyTaskCronLastRanAt) : 'never' }}
              <span v-if="dailyTaskCronStale"> — this cron may not be running; check the server.</span>
            </p>
            <div class="mt-2">
              <button
                type="button"
                class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                :disabled="runScoringNowLoading"
                title="Runs High Score/Top 10 scoring right now. Safe to click any time, including right after today's automatic run — anyone already credited today is skipped, so this only ever fills in gaps (e.g. after changing the run time mid-day)."
                @click="runScoringNow"
              >{{ runScoringNowLoading ? 'Running…' : 'Re-run Scoring Now (catch-up)' }}</button>
              <p v-if="runScoringNowResult" class="text-[11px] text-gray-600 mt-1">{{ runScoringNowResult }}</p>
              <p v-if="runScoringNowError" class="text-[11px] text-red-600 mt-1">{{ runScoringNowError }}</p>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <label class="text-[11px] text-gray-600" for="backfillDailyTasksDays">Days</label>
              <select
                id="backfillDailyTasksDays"
                v-model.number="backfillDailyTasksDays"
                class="border border-gray-300 rounded px-1.5 py-0.5 text-xs"
                :disabled="backfillDailyTasksLoading"
              >
                <option v-for="d in 14" :key="d" :value="d">{{ d }}</option>
              </select>
              <button
                type="button"
                class="cm-tap px-3 text-xs font-semibold rounded-md border bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                :disabled="backfillDailyTasksLoading"
                title="Re-checks the chosen number of days' daily-task completions (login, cZone, game points, TKO points, wheel spins) and awards anything the live cron missed while it wasn't running. Safe to click any time — already-recorded completions are skipped, so this only ever fills in gaps, never double-awards. Lotto and monster-scan completions can't be recovered this way once their day has passed — only this run's own live data reflects those."
                @click="backfillDailyTasks"
              >{{ backfillDailyTasksLoading ? 'Backfilling…' : `Backfill Missed Daily Tasks (last ${backfillDailyTasksDays} day${backfillDailyTasksDays === 1 ? '' : 's'})` }}</button>
              <p v-if="backfillDailyTasksResult" class="w-full text-[11px] text-gray-600">{{ backfillDailyTasksResult }}</p>
              <p v-if="backfillDailyTasksError" class="w-full text-[11px] text-red-600">{{ backfillDailyTasksError }}</p>
            </div>
          </div>

          <div class="border-t pt-3 mt-3">
            <label class="block text-xs font-medium mb-1">Minimum account age (days)</label>
            <input v-model.number="scoring.minAccountAgeDays" type="number" min="0" max="365" inputmode="numeric" class="cm-field w-full sm:w-40 border rounded px-2 py-1" style="font-size:16px" />
            <p class="text-[11px] text-gray-500 mt-1">
              Accounts younger than this don't qualify for any award — the only defense against a
              throwaway account inflating a team's score.
            </p>
            <p v-if="scoring.minAccountAgeDays === 0" class="text-[11px] text-amber-600 font-medium mt-1">
              0 disables the anti-abuse gate entirely — any account, including one created today, can score.
            </p>
          </div>

          <div class="border-t pt-3 mt-3">
            <label class="block text-xs font-medium mb-1">Team ranking shrinkage (k)</label>
            <input v-model.number="scoring.avgShrinkageK" type="number" min="0" max="1000" inputmode="numeric" class="cm-field w-full sm:w-40 border rounded px-2 py-1" style="font-size:16px" />
            <p class="text-[11px] text-gray-500 mt-1">
              Display-only — never affects points, individual ranks, or scoring. The Leaderboards
              page's cMoons tab and each team's "Team Rank" badge rank teams by average points per
              member, not raw total, so a large team can't win purely by having more members. A
              tiny team could then dominate on a noisy average from just one or two lucky/active
              members — this blends each team's own average with the site-wide average, weighted
              by member count, so a team needs roughly this many members before its own average is
              trusted over the site average. Higher = small teams pulled harder toward the middle.
              0 disables this and uses the plain average.
            </p>
          </div>

          <div class="border-t pt-3 mt-3">
            <div class="text-xs font-medium mb-1.5">Top 10 site-wide boards</div>
            <p class="text-[11px] text-gray-500 mb-1">
              These two site-wide boards are one source of Top 10 points — a top-
              {{ scoring.top10RankCutoff || 10 }} finish on any eligible game's own leaderboard
              (see "High Score / Top 10 eligible games" below) always counts too, independent of
              these toggles.
            </p>
            <div class="flex flex-col gap-1.5">
              <label class="cm-tap flex items-center gap-2">
                <input type="checkbox" v-model="scoring.top10PointsBoardEnabled" />
                <span class="text-xs">Total Points board</span>
              </label>
              <label class="cm-tap flex items-center gap-2">
                <input type="checkbox" v-model="scoring.top10CtoonsBoardEnabled" />
                <span class="text-xs">Total cToons board</span>
              </label>
            </div>
            <div class="mt-2">
              <label class="block text-xs font-medium mb-1">Rank cutoff</label>
              <input v-model.number="scoring.top10RankCutoff" type="number" min="1" max="250" inputmode="numeric" class="cm-field w-full sm:w-40 border rounded px-2 py-1" style="font-size:16px" />
              <p class="text-[11px] text-gray-500 mt-1">
                How many ranks count as "top 10" — applied to these two boards and to every eligible
                game's own leaderboard.
              </p>
            </div>
            <p v-if="!scoring.top10PointsBoardEnabled && !scoring.top10CtoonsBoardEnabled" class="text-[11px] text-amber-600 font-medium mt-1">
              Both site-wide boards are off — Top 10 points can still come from per-game leaderboards below.
            </p>
          </div>

          <!-- Solo Enemy Slayer leaderboard: scored the SAME two-tier way an eligible arcade game
               is (see "High Score / Top 10 eligible games" below) — #1 earns a dedicated "first
               place" bonus, and everyone in the top-N (rank cutoff above), #1 included, earns a
               dedicated "top 10" bonus. Deliberately its own point amounts, independent of the
               High Score/Top 10 points above — see GlobalGameConfig.cMoonEnemySlayerFirstPlacePoints's
               own schema comment. Counts SOLO cMoon Enemy Battles victories only — a raid boss's
               shared, per-participant win rows never count here, same as the public "Top Enemy
               Slayers" leaderboard. -->
          <div class="border-t pt-3 mt-3">
            <div class="text-xs font-medium mb-1.5">Solo Enemy Slayer leaderboard</div>
            <label class="cm-tap flex items-center gap-2 mb-2">
              <input type="checkbox" v-model="scoring.enemySlayerBoardEnabled" />
              <span class="text-xs">Award points for the Solo Enemy Slayers leaderboard ({{ scoring.enemySlayerWeeklyScoringEnabled ? 'last 7 days' : 'all-time' }})</span>
            </label>
            <label v-if="scoring.enemySlayerBoardEnabled" class="cm-tap flex items-center gap-2 mb-2 ml-1">
              <input type="checkbox" v-model="scoring.enemySlayerWeeklyScoringEnabled" />
              <span class="text-xs">Rank by the last 7 days instead of all-time</span>
            </label>
            <p v-if="scoring.enemySlayerBoardEnabled" class="text-[11px] text-gray-500 mb-2 ml-1">
              Off (default): a player's lifetime best kill total keeps them ranked #1/top-10
              forever, even if they stop playing. On: only solo kills from the rolling last 7
              days count, so the board stays active-players-only.
            </p>
            <div v-if="scoring.enemySlayerBoardEnabled" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium mb-1">First place points (weekly total)</label>
                <input v-model.number="scoring.enemySlayerFirstPlacePoints" type="number" min="0" max="100000" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
                <p class="text-[11px] text-gray-500 mt-1">
                  Per player, for holding rank #1 (solo victories only) — ÷7/day ≈
                  {{ Math.round((scoring.enemySlayerFirstPlacePoints || 0) / 7) }} pts/day. Stacks with the top-10 bonus below.
                </p>
              </div>
              <div>
                <label class="block text-xs font-medium mb-1">Top 10 points (weekly total)</label>
                <input v-model.number="scoring.enemySlayerTop10Points" type="number" min="0" max="100000" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
                <p class="text-[11px] text-gray-500 mt-1">
                  Per player, for a top-{{ scoring.top10RankCutoff || 10 }} finish (rank cutoff
                  above) on solo victories only — ÷7/day ≈ {{ Math.round((scoring.enemySlayerTop10Points || 0) / 7) }} pts/day.
                </p>
              </div>
            </div>
          </div>

          <!-- Flat cMoon points per live OG gToons PvP win against another real player — see
               awardOgGtoonsWinPoints in server/utils/ogGtoonsSocket.js. Awarded LIVE per match,
               never divided by 7 like the HIGH_SCORE/TOP10 amounts above (those are a daily-
               re-snapshotted weekly entitlement; this is a one-off per-event award). -->
          <div class="border-t pt-3 mt-3">
            <div class="text-xs font-medium mb-1.5">OG gToons PvP win points</div>
            <label class="block text-xs font-medium mb-1">Points per win (full amount, awarded live)</label>
            <input v-model.number="scoring.ogGtoonsWinPoints" type="number" min="0" max="100000" inputmode="numeric" class="cm-field w-full sm:w-40 border rounded px-2 py-1" style="font-size:16px" />
            <p class="text-[11px] text-gray-500 mt-1">
              Awarded to the winner of every live OG gToons match played to a natural finish
              against another real player — never on a tie, forfeit, timeout, or tournament game
              (those have their own prizes). 0 (default) awards nothing. Unlike every bonus
              above, this is the full amount every time, not divided down for a daily cadence.
            </p>
          </div>

          <div class="border-t pt-3 mt-3">
            <div class="text-xs font-medium mb-1">High Score / Top 10 eligible games</div>
            <p class="text-[11px] text-gray-500 mb-2">
              A checked game's #1 holder earns High Score; everyone in its top-{{ scoring.top10RankCutoff || 10 }}
              (rank cutoff above), #1 included, earns Top 10. Unchecking a game turns off both bonuses for it.
            </p>
            <label class="cm-tap flex items-center gap-2 mb-2">
              <input type="checkbox" v-model="scoring.gamesWeeklyScoringEnabled" />
              <span class="text-xs">Rank by the last 7 days instead of all-time</span>
            </label>
            <p class="text-[11px] text-gray-500 mb-2">
              Off (default): a player's lifetime best score/win-count on an eligible game keeps
              them ranked #1/top-10 forever, even if they stop playing. On: only scores/wins from
              the rolling last 7 days count, for every game checked below.
            </p>

            <div class="flex items-center justify-between mb-1">
              <span class="text-[11px] text-gray-600">Score-based games</span>
              <span class="flex gap-3">
                <button type="button" class="cm-tap text-[11px] text-indigo-600" @click="setAllGames('score', true)">All</button>
                <button type="button" class="cm-tap text-[11px] text-indigo-600" @click="setAllGames('score', false)">None</button>
              </span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-1 mb-3">
              <label
                v-for="g in scoreGameOptions" :key="g.key"
                class="cm-tap flex items-center gap-1.5 px-2 rounded-md border cursor-pointer select-none"
                :class="isGameEnabled('score', g.key) ? 'bg-indigo-50 border-indigo-400 text-indigo-700' : 'bg-gray-50 border-gray-200 text-gray-600'"
              >
                <input type="checkbox" class="sr-only" :checked="isGameEnabled('score', g.key)" @change="toggleGame('score', g.key)" />
                <span class="text-[11px] font-medium break-words">{{ g.label }}</span>
              </label>
            </div>

            <div class="flex items-center justify-between mb-1">
              <span class="text-[11px] text-gray-600">Win-based games</span>
              <span class="flex gap-3">
                <button type="button" class="cm-tap text-[11px] text-indigo-600" @click="setAllGames('win', true)">All</button>
                <button type="button" class="cm-tap text-[11px] text-indigo-600" @click="setAllGames('win', false)">None</button>
              </span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-1">
              <label
                v-for="g in winGameOptions" :key="g.key"
                class="cm-tap flex items-center gap-1.5 px-2 rounded-md border cursor-pointer select-none"
                :class="isGameEnabled('win', g.key) ? 'bg-indigo-50 border-indigo-400 text-indigo-700' : 'bg-gray-50 border-gray-200 text-gray-600'"
              >
                <input type="checkbox" class="sr-only" :checked="isGameEnabled('win', g.key)" @change="toggleGame('win', g.key)" />
                <span class="text-[11px] font-medium break-words">{{ g.label }}</span>
              </label>
            </div>

            <p class="text-[11px] text-gray-500 mt-2">{{ enabledGameSummary }}</p>
            <p v-if="enabledGameCount === 0" class="text-[11px] text-amber-600 font-medium mt-1">
              No games selected — the High Score bonus and per-game Top 10 points are both effectively disabled.
            </p>
          </div>

          <p v-if="scoringError" class="text-[11px] text-red-600 mt-3">{{ scoringError }}</p>

          <div class="mt-3">
            <button
              class="cm-tap px-3 text-xs font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              :disabled="scoringSaving"
              @click="saveScoring"
            >{{ scoringSaving ? 'Saving…' : 'Save Scoring Rules' }}</button>
          </div>
        </template>
      </div>

      <!-- cMoon Prestige: once a player's current cMoonPoints reach the next configured level's
           threshold, they can elect (from Settings) to reset to 0 and move into an admin-
           designated "✦ Prestige cMoon" (see the isPrestigeCMoon checkbox on each cMoon below),
           permanently bumping their own prestige level — see prisma/schema.prisma's
           CMoonPrestigeLevel comment and server/utils/cmoonPrestige.js. -->
      <div class="bg-white rounded border p-3 mb-4">
        <label class="flex items-center gap-2">
          <input type="checkbox" v-model="prestigeEnabled" :disabled="prestigeFlagSaving" @change="togglePrestigeFlag" />
          <span class="font-medium">cMoon Prestige enabled</span>
        </label>
        <p class="text-[11px] text-gray-600 mt-1">
          Off by default. When off, the Prestige section on the player Settings page reports the
          feature as unavailable — no existing player's prestige level/history is touched.
        </p>

        <div class="border-t pt-3 mt-3">
          <div class="flex items-center justify-between mb-1">
            <h2 class="text-sm font-semibold">Prestige Levels</h2>
            <button type="button" class="cm-tap px-3 text-[11px] font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700" @click="startAddPrestigeLevel">+ Add level</button>
          </div>
          <p class="text-[11px] text-gray-600 mb-2">
            "Prestige 1 needs N points, Prestige 2 needs M points," etc. A player currently at
            level 0 can prestige once they reach Level 1's threshold; at level 1, once they reach
            Level 2's; and so on. No row for the next level simply means prestiging further isn't
            configured yet — not an error.
          </p>
          <div v-if="prestigeLevelsLoading" class="text-[11px] text-gray-500">Loading…</div>
          <div v-else-if="prestigeLevels.length" class="space-y-1">
            <template v-for="l in prestigeLevels" :key="l.id">
              <div v-if="prestigeLevelForm.id !== l.id" class="flex items-center gap-2 text-[11px]">
                <span class="text-gray-500 w-20 flex-shrink-0">Prestige {{ l.level }}</span>
                <span class="flex-1 min-w-0 break-words">{{ l.title || '—' }}</span>
                <span class="text-gray-500 flex-shrink-0">{{ l.pointThreshold.toLocaleString() }} pts</span>
                <button type="button" class="cm-tap text-indigo-600" @click="startEditPrestigeLevel(l)">Edit</button>
                <button type="button" class="cm-tap text-red-600" @click="removePrestigeLevel(l)">Delete</button>
              </div>
              <div v-else class="flex items-center gap-2 text-[11px] flex-wrap bg-gray-50 rounded p-2">
                <label class="flex items-center gap-1">Level
                  <input v-model.number="prestigeLevelForm.level" type="number" min="1" max="100" inputmode="numeric" class="cm-field w-16 border rounded px-1" style="font-size:16px" />
                </label>
                <label class="flex items-center gap-1">Points
                  <input v-model.number="prestigeLevelForm.pointThreshold" type="number" min="0" inputmode="numeric" class="cm-field w-28 border rounded px-1" style="font-size:16px" />
                </label>
                <label class="flex items-center gap-1 flex-1 min-w-[120px]">Title
                  <input v-model="prestigeLevelForm.title" type="text" maxlength="60" placeholder="optional" class="cm-field flex-1 border rounded px-1" style="font-size:16px" />
                </label>
                <button type="button" class="cm-tap text-indigo-600 font-semibold" :disabled="prestigeLevelSaving" @click="savePrestigeLevelForm">{{ prestigeLevelSaving ? 'Saving…' : 'Save' }}</button>
                <button type="button" class="cm-tap text-gray-600" @click="cancelPrestigeLevelForm">Cancel</button>
              </div>
            </template>
          </div>
          <div v-else-if="prestigeLevelForm.id !== 'new'" class="text-[11px] text-gray-500">No prestige levels configured yet.</div>
          <div v-if="prestigeLevelForm.id === 'new'" class="flex items-center gap-2 text-[11px] flex-wrap bg-gray-50 rounded p-2 mt-1">
            <label class="flex items-center gap-1">Level
              <input v-model.number="prestigeLevelForm.level" type="number" min="1" max="100" inputmode="numeric" class="cm-field w-16 border rounded px-1" style="font-size:16px" />
            </label>
            <label class="flex items-center gap-1">Points
              <input v-model.number="prestigeLevelForm.pointThreshold" type="number" min="0" inputmode="numeric" class="cm-field w-28 border rounded px-1" style="font-size:16px" />
            </label>
            <label class="flex items-center gap-1 flex-1 min-w-[120px]">Title
              <input v-model="prestigeLevelForm.title" type="text" maxlength="60" placeholder="optional" class="cm-field flex-1 border rounded px-1" style="font-size:16px" />
            </label>
            <button type="button" class="cm-tap text-indigo-600 font-semibold" :disabled="prestigeLevelSaving" @click="savePrestigeLevelForm">{{ prestigeLevelSaving ? 'Saving…' : 'Save' }}</button>
            <button type="button" class="cm-tap text-gray-600" @click="cancelPrestigeLevelForm">Cancel</button>
          </div>
          <p v-if="prestigeLevelsError" class="text-[11px] text-red-600 mt-1">{{ prestigeLevelsError }}</p>
        </div>

        <!-- The SECOND, prestige-exclusive rank ladder — entirely separate from Prestige Levels
             above (which just counts how many times a player has prestiged) and from every
             cMoon's own universal rank ladder (Manage Rank Tiers elsewhere in this admin). Only
             ever mirrored onto cMoons flagged "✦ Prestige cMoon" below — see
             prisma/schema.prisma's CMoonPrestigeRankTier comment. Each rung offers one or more
             reward OPTIONS (any combination of points/cToons/avatars/backgrounds/packs per
             option) — the member picks exactly one once their cMoonPoints reach the threshold. -->
        <div class="border-t pt-3 mt-3">
          <div class="flex items-center justify-between mb-1">
            <h2 class="text-sm font-semibold">Prestige Ranks</h2>
            <button type="button" class="cm-tap px-3 text-[11px] font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700" @click="startAddPrestigeRankTier">+ Add rank</button>
          </div>
          <p class="text-[11px] text-gray-600 mb-2">
            A SECOND rank ladder, only climbable while a member of a "✦ Prestige cMoon" (below) —
            separate from each cMoon's own universal ranks and separate from Prestige Levels
            above. Each rung offers one or more reward options (any combination of points, cToons,
            avatars, backgrounds, and packs) — the member picks exactly one once their cMoonPoints
            reach the threshold.
          </p>
          <div v-if="prestigeRankTiersLoading" class="text-[11px] text-gray-500">Loading…</div>
          <div v-else-if="prestigeRankTiers.length" class="space-y-1">
            <template v-for="t in prestigeRankTiers" :key="t.id">
              <div v-if="prestigeRankTierForm.id !== t.id" class="flex items-center gap-2 text-[11px]">
                <span class="text-gray-500 w-24 flex-shrink-0 truncate" :title="t.name">{{ t.name }}</span>
                <span class="text-gray-500 flex-shrink-0">{{ t.pointThreshold.toLocaleString() }} pts</span>
                <span class="flex-1 min-w-0 truncate" :title="prestigeRankOptionsSummary(t)">{{ prestigeRankOptionsSummary(t) }}</span>
                <button type="button" class="cm-tap text-indigo-600" @click="startEditPrestigeRankTier(t)">Edit</button>
                <button type="button" class="cm-tap text-red-600" @click="removePrestigeRankTier(t)">Delete</button>
              </div>
              <div v-else class="text-[11px] bg-gray-50 rounded p-2 space-y-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <label class="flex items-center gap-1 flex-1 min-w-[100px]">Name
                    <input v-model="prestigeRankTierForm.name" type="text" maxlength="60" class="cm-field flex-1 border rounded px-1" style="font-size:16px" />
                  </label>
                  <label class="flex items-center gap-1">Order
                    <input v-model.number="prestigeRankTierForm.sortOrder" type="number" inputmode="numeric" class="cm-field w-14 border rounded px-1" style="font-size:16px" />
                  </label>
                  <label class="flex items-center gap-1">Points
                    <input v-model.number="prestigeRankTierForm.pointThreshold" type="number" min="0" inputmode="numeric" class="cm-field w-28 border rounded px-1" style="font-size:16px" />
                  </label>
                </div>
                <PrestigeRankOptionsEditor
                  v-model="prestigeRankTierForm.options"
                  :ctoons="ctoons" :avatars-catalog="avatarsCatalog" :backgrounds="backgrounds" :packs-catalog="prestigeRankPacksCatalog"
                />
                <div class="flex items-center gap-2">
                  <button type="button" class="cm-tap text-indigo-600 font-semibold" :disabled="prestigeRankTierSaving" @click="savePrestigeRankTierForm">{{ prestigeRankTierSaving ? 'Saving…' : 'Save' }}</button>
                  <button type="button" class="cm-tap text-gray-600" @click="cancelPrestigeRankTierForm">Cancel</button>
                </div>
              </div>
            </template>
          </div>
          <div v-else-if="prestigeRankTierForm.id !== 'new'" class="text-[11px] text-gray-500">No prestige ranks configured yet.</div>
          <div v-if="prestigeRankTierForm.id === 'new'" class="text-[11px] bg-gray-50 rounded p-2 mt-1 space-y-2">
            <div class="flex items-center gap-2 flex-wrap">
              <label class="flex items-center gap-1 flex-1 min-w-[100px]">Name
                <input v-model="prestigeRankTierForm.name" type="text" maxlength="60" class="cm-field flex-1 border rounded px-1" style="font-size:16px" />
              </label>
              <label class="flex items-center gap-1">Order
                <input v-model.number="prestigeRankTierForm.sortOrder" type="number" inputmode="numeric" class="cm-field w-14 border rounded px-1" style="font-size:16px" />
              </label>
              <label class="flex items-center gap-1">Points
                <input v-model.number="prestigeRankTierForm.pointThreshold" type="number" min="0" inputmode="numeric" class="cm-field w-28 border rounded px-1" style="font-size:16px" />
              </label>
            </div>
            <PrestigeRankOptionsEditor
              v-model="prestigeRankTierForm.options"
              :ctoons="ctoons" :avatars-catalog="avatarsCatalog" :backgrounds="backgrounds" :packs-catalog="prestigeRankPacksCatalog"
            />
            <div class="flex items-center gap-2">
              <button type="button" class="cm-tap text-indigo-600 font-semibold" :disabled="prestigeRankTierSaving" @click="savePrestigeRankTierForm">{{ prestigeRankTierSaving ? 'Saving…' : 'Save' }}</button>
              <button type="button" class="cm-tap text-gray-600" @click="cancelPrestigeRankTierForm">Cancel</button>
            </div>
          </div>
          <p v-if="prestigeRankTiersError" class="text-[11px] text-red-600 mt-1">{{ prestigeRankTiersError }}</p>
        </div>

        <!-- The site-wide "epic" rainbow look any ✦ Prestige cMoon gets — the gradient ring on
             cMoon Nav (CMoonNav.vue's .cmn-orbit-prestige-glow) and the shimmering badge on its
             cMoon page (CMoonPage.vue's .cmp-prestige-badge). One look for every prestige cMoon,
             not per-cMoon — same as "cMoon Prestige enabled" above being one on/off switch. -->
        <div class="border-t pt-3 mt-3">
          <h2 class="text-sm font-semibold mb-1">Prestige cMoon Appearance</h2>
          <p class="text-[11px] text-gray-600 mb-2">
            The gradient colors and glow strength used for the orbit ring and badge shown on any
            ✦ Prestige cMoon, site-wide.
          </p>

          <div class="flex items-start gap-2 mb-2">
            <span class="text-[11px] font-medium w-28 flex-shrink-0 pt-1">Gradient colors</span>
            <div class="flex items-center gap-1 flex-wrap flex-1 min-w-[200px]">
              <span v-for="(c, i) in prestigeAppearanceForm.gradientColors" :key="i" class="flex items-center gap-0.5 border rounded px-1 py-0.5 bg-white">
                <input type="color" v-model="prestigeAppearanceForm.gradientColors[i]" class="w-6 h-6 p-0 border-0 bg-transparent" />
                <button
                  type="button" class="cm-tap text-red-600 text-[10px] px-1 disabled:opacity-30"
                  :disabled="prestigeAppearanceForm.gradientColors.length <= 2"
                  @click="removePrestigeGradientColor(i)"
                >✕</button>
              </span>
              <button type="button" class="cm-tap text-[11px] text-indigo-600 disabled:opacity-30" :disabled="prestigeAppearanceForm.gradientColors.length >= 6" @click="addPrestigeGradientColor">+ Add color</button>
            </div>
          </div>

          <div class="flex items-center gap-2 mb-2">
            <span class="text-[11px] font-medium w-28 flex-shrink-0">Accent color</span>
            <input type="color" v-model="prestigeAppearanceForm.accentColor" class="w-6 h-6 p-0 border-0" />
            <span class="text-[10px] text-gray-500">Orbit tile border, ✦ mark, badge glow tint</span>
          </div>

          <div class="flex items-center gap-4 mb-2 flex-wrap">
            <label class="flex items-center gap-1 text-[11px]">Glow blur (px)
              <input v-model.number="prestigeAppearanceForm.glowBlurPx" type="number" min="0" max="12" inputmode="numeric" class="cm-field w-16 border rounded px-1" style="font-size:16px" />
            </label>
            <label class="flex items-center gap-1 text-[11px]">Glow opacity (0-1)
              <input v-model.number="prestigeAppearanceForm.glowOpacity" type="number" min="0" max="1" step="0.05" inputmode="decimal" class="cm-field w-16 border rounded px-1" style="font-size:16px" />
            </label>
          </div>

          <!-- Live preview — same markup/CSS-var language CMoonNav.vue's ring and CMoonPage.vue's
               badge actually render with, fed the form's own (possibly unsaved) values. -->
          <div class="flex items-center gap-4 flex-wrap mb-2 rounded p-3" style="background:#0b1220;" :style="prestigeAppearancePreviewStyle">
            <span class="relative inline-flex items-center justify-center flex-shrink-0" style="width:64px;height:64px;">
              <span aria-hidden="true" style="position:absolute;inset:-8px;border-radius:50%;background:conic-gradient(from 0deg, var(--cmoon-prestige-colors));filter:blur(var(--cmoon-prestige-blur));opacity:var(--cmoon-prestige-opacity);"></span>
              <span class="relative rounded-full" style="width:56px;height:56px;background:#334155;border:4px solid var(--cmoon-prestige-accent);"></span>
            </span>
            <span class="px-3 py-1 rounded-full text-white text-[11px] font-extrabold" style="background: linear-gradient(90deg, var(--cmoon-prestige-colors)); box-shadow: 0 0 14px var(--cmoon-prestige-shadow);">✦ Prestige cMoon</span>
          </div>

          <div class="flex items-center gap-2">
            <button type="button" class="cm-tap px-3 text-[11px] font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50" :disabled="prestigeAppearanceSaving" @click="savePrestigeAppearance">{{ prestigeAppearanceSaving ? 'Saving…' : 'Save Appearance' }}</button>
            <button type="button" class="cm-tap text-[11px] text-gray-600" :disabled="prestigeAppearanceSaving" @click="resetPrestigeAppearanceToDefault">Reset to default</button>
            <span v-if="prestigeAppearanceSaved" class="text-[11px] text-green-700">Saved.</span>
          </div>
          <p v-if="prestigeAppearanceError" class="text-[11px] text-red-600 mt-1">{{ prestigeAppearanceError }}</p>
        </div>

        <div class="border-t pt-3 mt-3">
          <label class="flex items-center gap-2">
            <input type="checkbox" v-model="captainDisplayHomeTeamEnabled" :disabled="captainDisplayHomeTeamSaving" @change="toggleCaptainDisplayHomeTeam" />
            <span class="font-medium">Display captains with their cMoon rather than prestige</span>
          </label>
          <p class="text-[11px] text-gray-600 mt-1">
            On by default. A captain who prestiges away from their captained cMoon keeps
            captaining it — this is what shows them that way on their cZone, in cMoon Enemy Raids,
            and in cMoon PvP: their captained team's name/color/avatar and the "Captain" label,
            instead of the prestige cMoon they actually belong to now. Never changes the
            captained cMoon's own page (it already always lists them as Captain), and never
            changes any actual game mechanic — scoring, HP, and which cMoon a raid/PvP reward
            credits all stay tied to their real current cMoon regardless of this toggle. Turning
            it off reverts every one of those displays to the captain's real current cMoon.
          </p>
          <p v-if="captainDisplayHomeTeamError" class="text-[11px] text-red-600 mt-1">{{ captainDisplayHomeTeamError }}</p>
        </div>
      </div>

      <!-- Rank Ladder: ONE shared list of ranks — same name, order, and point threshold in
           every cMoon (see prisma/schema.prisma's CMoonRankTier). Saving a tier here provisions/
           resyncs a matching rank + claimable achievement for every existing cMoon (see
           server/utils/cmoonRankTiers.js); a cMoon's own Ranks sub-section below still shows
           each tier's mirror (marked "Universal") alongside any legacy per-cMoon custom ranks. -->
      <div class="bg-white rounded border p-3 mb-4">
        <div class="flex items-center justify-between mb-1">
          <h2 class="text-sm font-semibold">Rank Ladder</h2>
          <button type="button" class="cm-tap px-3 text-[11px] font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700" @click="startAddTier">+ Add rank</button>
        </div>
        <p class="text-[11px] text-gray-600 mb-2">
          One shared ladder for every cMoon. Reaching a rank's point threshold (measured against a
          member's own cMoon points) lets them pick one of that rank's reward cToons (1-6 choices,
          default 5).
        </p>
        <div v-if="rankTiersLoading" class="text-[11px] text-gray-500">Loading…</div>
        <div v-else-if="rankTiers.length" class="space-y-1">
          <div v-for="t in rankTiers" :key="t.id" class="flex items-center gap-2 text-[11px]">
            <span class="text-gray-500 w-6 flex-shrink-0">#{{ t.sortOrder }}</span>
            <span class="flex-1 min-w-0 break-words">{{ t.name }}</span>
            <span class="text-gray-500 flex-shrink-0">{{ t.pointThreshold.toLocaleString() }} pts</span>
            <span class="text-gray-500 flex-shrink-0">{{ t.rewardCtoons.length }}/{{ t.maxRewardChoices }} rewards</span>
            <span v-if="t.cMoonEnemyBattleHpBonus > 0" class="text-gray-500 flex-shrink-0">+{{ t.cMoonEnemyBattleHpBonus }} HP</span>
            <button type="button" class="cm-tap text-indigo-600" @click="startEditTier(t)">Edit</button>
            <button type="button" class="cm-tap text-red-600" @click="removeTier(t)">Delete</button>
          </div>
        </div>
        <div v-else class="text-[11px] text-gray-500">No ranks yet.</div>
        <p v-if="rankTiersError" class="text-[11px] text-red-600 mt-1">{{ rankTiersError }}</p>
      </div>

      <!-- Player rank override: look up one member and set their current cMoon rank directly,
           bypassing the normal points-threshold progression (see
           server/api/admin/cmoon-rank-player.post.js's own header comment). -->
      <div class="bg-white rounded border p-3 mb-4">
        <h2 class="text-sm font-semibold mb-1">Player rank override</h2>
        <p class="text-[11px] text-gray-600 mb-2">
          Look up one member and set their current rank directly — e.g. to correct a rank a bug
          left wrong, or to hand-place someone without waiting on their cMoon points. Only the
          rank changes; cMoon points are left alone.
        </p>

        <div class="relative max-w-xs">
          <input
            v-model="rankPlayerQuery" type="text" autocomplete="off"
            placeholder="Type 3+ characters of a username…"
            class="w-full border rounded px-2 py-1 text-[11px]"
            @focus="rankPlayerDropdownOpen = true"
          />
          <div
            v-if="rankPlayerDropdownOpen && (rankPlayerResults.length || rankPlayerSearching)"
            class="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto bg-white border rounded shadow-lg"
          >
            <div v-if="rankPlayerSearching" class="px-2 py-1.5 text-[11px] text-gray-400">Searching…</div>
            <button
              v-for="u in rankPlayerResults" :key="u.id" type="button"
              class="w-full text-left px-2 py-1.5 text-[11px] hover:bg-gray-50 border-b last:border-b-0"
              @click="pickRankPlayer(u)"
            >
              <span class="font-medium">{{ u.username }}</span>
              <span v-if="u.banned" class="ml-1 text-red-500">(banned)</span>
            </button>
          </div>
        </div>

        <div v-if="rankPlayerDetailLoading" class="text-[11px] text-gray-400 mt-2">Loading…</div>
        <div v-else-if="rankPlayerDetail" class="mt-2 rounded border border-blue-200 bg-blue-50 px-3 py-2 space-y-1 text-[11px]">
          <div class="font-medium text-gray-800">{{ rankPlayerDetail.username }}</div>
          <div v-if="!rankPlayerDetail.cMoon" class="text-amber-700">This player hasn't joined a cMoon.</div>
          <template v-else>
            <div class="text-gray-600">cMoon: {{ rankPlayerDetail.cMoon.name }} · {{ rankPlayerDetail.cMoonPoints.toLocaleString() }} pts</div>
            <div class="text-gray-600">Current rank: {{ rankPlayerDetail.currentCMoonRank?.name || 'None' }}</div>

            <div class="flex items-center gap-2 pt-1 flex-wrap">
              <label class="text-gray-600">Set rank to</label>
              <select v-model="rankPlayerTargetRankId" class="border rounded px-2 py-1">
                <option value="">None</option>
                <option v-for="r in rankPlayerDetail.ranks" :key="r.id" :value="r.id">{{ r.name }}</option>
              </select>
              <button
                type="button"
                class="cm-tap px-3 py-1 rounded-md font-medium bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                :disabled="rankPlayerSetting" @click="submitSetRankPlayer"
              >{{ rankPlayerSetting ? 'Setting…' : 'Set rank' }}</button>
            </div>
          </template>
          <p v-if="rankPlayerSetError" class="text-red-600">{{ rankPlayerSetError }}</p>
          <p v-if="rankPlayerSetSuccess" class="text-emerald-600">{{ rankPlayerSetSuccess }}</p>
        </div>
      </div>

      <div v-if="loading" class="text-gray-600">Loading…</div>
      <template v-else>
        <!-- Existing cMoons -->
        <div class="space-y-3">
          <div v-for="c in cmoons" :key="c.id" class="bg-white rounded border p-3">
            <div class="flex items-center flex-wrap gap-x-2 gap-y-1 mb-2">
              <img
                v-if="c.imagePath" :src="c.imagePath" alt=""
                class="w-6 h-9 object-cover rounded border flex-shrink-0"
              />
              <span v-else class="inline-block w-4 h-4 rounded-full border flex-shrink-0" :style="{ background: safeColor(c.color) }"></span>
              <img v-if="c.avatarPath" :src="c.avatarPath" alt="" class="w-5 h-5 rounded-full object-cover border flex-shrink-0" title="cZone avatar" />
              <span class="font-semibold break-words min-w-0">{{ c.name }}</span>
              <span v-if="c.joinLocked" class="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">Locked</span>
              <span v-if="!c.showOnNav" class="text-[10px] font-semibold text-gray-600 bg-gray-200 px-1.5 py-0.5 rounded">Off nav</span>
              <span v-if="c.isPrestigeCMoon" class="text-[10px] font-semibold text-violet-700 bg-violet-100 px-1.5 py-0.5 rounded">✦ Prestige</span>
              <span v-if="c.underAttack" class="text-[10px] font-semibold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">🔥 Under attack</span>
              <span v-if="c.allowOptOutJoin === false" class="text-[10px] font-semibold text-gray-600 bg-gray-200 px-1.5 py-0.5 rounded">No rejoin</span>
              <span class="text-[11px] text-gray-600">{{ c.memberCount }} member{{ c.memberCount === 1 ? '' : 's' }}</span>
              <!-- Kept together so they travel as a unit when the row wraps on narrow screens. -->
              <div class="ml-auto flex items-center gap-3 flex-shrink-0">
                <button class="cm-tap text-[11px] text-indigo-600 hover:underline" @click="startEdit(c)">Edit</button>
                <button
                  v-if="c.effectType || c.customJoinEffect"
                  class="cm-tap text-[11px] text-indigo-600 hover:underline"
                  :disabled="fxActive"
                  @click="previewEffect(c)"
                >Preview effect</button>
                <button
                  class="cm-tap text-[11px] text-indigo-600 hover:underline"
                  @click="openDisperse(c)"
                >cToon Offers</button>
                <button
                  v-if="c.imagePath"
                  class="cm-tap text-[11px] text-gray-600 hover:underline disabled:opacity-40"
                  :disabled="imageBusyId === c.id"
                  @click="removeImage(c)"
                >{{ imageBusyId === c.id ? 'Removing…' : 'Remove graphic' }}</button>
                <button
                  class="cm-tap text-[11px] text-red-600 hover:underline disabled:opacity-40"
                  :disabled="c.memberCount > 0"
                  @click="remove(c)"
                >Delete</button>
              </div>
            </div>
            <div class="text-[11px] text-gray-600 break-words">
              Captains: {{ c.captains.map(cap => cap.username).join(', ') || 'none' }}
            </div>
            <div class="text-[11px] text-gray-600 break-words">
              Prize cToons: {{ c.prizeCtoons.map(p => `${p.name} ×${p.quantity}`).join(', ') || 'none' }}
            </div>
            <div class="text-[11px] text-gray-600 break-words">Discord role ID: {{ c.discordRoleId || 'none' }}</div>
            <div class="text-[11px] text-gray-600 break-words">Discord channel ID: {{ c.discordChannelId || 'none (uses shared channel)' }} (milestones/riddles/hunt only — raids always use the shared raid channel)</div>
            <div class="text-[11px] text-gray-600 break-words">
              Effect: {{ c.effectType ? effectLabel(c.effectType) : (c.customJoinEffect ? `${c.customJoinEffect.name} (custom)` : 'none') }}
            </div>
            <div class="text-[11px] text-gray-600 break-words">
              cToons displayed: {{ c.displayedCtoonCount }}
              <NuxtLink :to="`/cmoon/${c.id}`" class="text-indigo-600 hover:underline ml-1">View cMoon page</NuxtLink>
            </div>
            <p v-if="c.memberCount > 0" class="text-[11px] text-gray-600 mt-1">
              Reassign members before this cMoon can be deleted.
            </p>

            <!-- Members: add/remove any player's cMoon membership directly from here, so a
                 captain/member mismatch (or a player stuck in the wrong cMoon) never needs the
                 separate Manage Users screen. Discord roles sync in real time on every change. -->
            <div class="mt-2 pt-2 border-t">
              <button type="button" class="cm-tap text-[11px] font-medium text-indigo-600" @click="toggleMembers(c)">
                {{ membersOpenId === c.id ? '▾' : '▸' }} Members ({{ c.memberCount }})
              </button>
              <div v-if="membersOpenId === c.id" class="mt-2 space-y-2">
                <div v-if="membersLoading" class="text-[11px] text-gray-500">Loading…</div>
                <template v-else>
                  <div class="max-h-56 overflow-y-auto border rounded divide-y">
                    <div v-for="m in members" :key="m.id" class="flex items-center gap-2 px-2 py-1.5 text-[11px]">
                      <span class="flex-1 min-w-0 break-words">
                        {{ m.username }}<span v-if="m.banned" class="text-red-600 ml-1">(banned)</span>
                      </span>
                      <button
                        type="button" class="cm-tap text-red-600 disabled:opacity-40 flex-shrink-0"
                        :disabled="memberActionBusy" @click="removeMember(c, m)"
                      >Remove</button>
                    </div>
                    <div v-if="!members.length" class="px-2 py-2 text-[11px] text-gray-500">No members yet.</div>
                  </div>

                  <div>
                    <label class="block text-[11px] font-medium mb-1">Add member</label>
                    <input
                      v-model="memberSearch"
                      class="cm-field w-full border rounded px-2 py-1"
                      style="font-size:16px"
                      placeholder="Type 3+ characters of a username"
                      autocapitalize="none" autocorrect="off" spellcheck="false"
                      role="combobox" :aria-expanded="memberSearchResults.length > 0"
                    />
                    <div v-if="memberSearchResults.length" class="mt-1 border rounded divide-y bg-white max-h-40 overflow-y-auto">
                      <button
                        v-for="u in memberSearchResults" :key="u.id"
                        type="button"
                        class="cm-tap w-full text-left px-2 text-[11px] hover:bg-gray-100 disabled:opacity-40"
                        :disabled="memberActionBusy || u.banned || u.cMoonId === c.id"
                        @click="addMember(c, u)"
                      >
                        {{ u.username }}
                        <span v-if="u.banned" class="text-red-600 ml-1">(banned — can't be assigned)</span>
                        <span v-else-if="u.cMoonId === c.id" class="text-gray-400 ml-1">(already a member)</span>
                        <span v-else-if="u.cMoonName" class="text-amber-700 ml-1">(moves from {{ u.cMoonName }})</span>
                      </button>
                    </div>
                  </div>
                  <p v-if="memberActionError" class="text-[11px] text-red-600">{{ memberActionError }}</p>
                </template>
              </div>
            </div>

            <!-- Ranks: an ordered ladder (sortOrder) — a member's displayed rank is always the
                 highest-sortOrder rank they've unlocked via an achievement (see Admin: Achievements). -->
            <div class="mt-2 pt-2 border-t">
              <div class="flex items-center justify-between mb-1">
                <div class="text-[11px] font-medium">Ranks</div>
                <button type="button" class="cm-tap text-[11px] text-indigo-600" @click="startAddRank(c)">+ Add rank</button>
              </div>
              <div v-if="c.ranks.length" class="space-y-1">
                <div v-for="r in c.ranks" :key="r.id" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span class="text-gray-500 w-6 flex-shrink-0">#{{ r.sortOrder }}</span>
                  <span class="flex-1 min-w-0 break-words">{{ r.name }}</span>
                  <span
                    v-if="r.tierId" class="text-indigo-600 text-[10px] font-medium flex-shrink-0"
                    title="Name, order, and threshold are managed by the universal Rank Ladder above"
                  >Universal</span>
                  <span class="text-gray-500 truncate max-w-[10rem]">{{ r.discordRoleId || 'no role' }}</span>
                  <!-- Only tier-backed ranks have reward data loaded on this page (legacy custom
                       ranks' rewards live on a hand-authored Achievement this page never fetches) —
                       showing Preview for those would open the reveal modal with a false "no
                       rewards" empty state instead of just omitting the button. -->
                  <button
                    v-if="r.tierId" type="button" class="cm-tap text-indigo-600" :disabled="fxActive"
                    title="Simulates the reveal a member sees on reaching this rank — plays this cMoon's effect (if any) and shows the real reward cToons. Nothing is granted."
                    @click="previewRankUp(c, r)"
                  >Preview</button>
                  <button type="button" class="cm-tap text-indigo-600" @click="startEditRank(c, r)">Edit</button>
                  <button v-if="!r.tierId" type="button" class="cm-tap text-red-600" @click="removeRank(c, r)">Delete</button>
                </div>
              </div>
              <div v-else class="text-[11px] text-gray-500">No ranks yet.</div>
            </div>

            <!-- Affinity Levels: "contribute to cMoon" ladder — spend points to reach a level,
                 which can grant a cZone border or glow (styled by an admin-authored CZoneEffect,
                 see the cZone Effects page — independent of this cMoon's own color once assigned),
                 an exclusive avatar, and/or an exclusive cZone background. Independent of the
                 Ranks ladder above (Ranks are achievement-granted; affinity is spend-driven and
                 personal, not team score). -->
            <div class="mt-2 pt-2 border-t">
              <div class="flex items-center justify-between mb-1">
                <div class="text-[11px] font-medium">Affinity Levels</div>
                <button type="button" class="cm-tap text-[11px] text-indigo-600" @click="startAddLevel(c)">+ Add level</button>
              </div>
              <div v-if="c.affinityLevels.length" class="space-y-1">
                <div v-for="lvl in c.affinityLevels" :key="lvl.id" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span class="text-gray-500 w-6 flex-shrink-0">#{{ lvl.sortOrder }}</span>
                  <span class="flex-1 min-w-0 break-words">{{ lvl.name }}</span>
                  <span class="text-gray-500 flex-shrink-0">{{ lvl.threshold.toLocaleString() }} pts</span>
                  <span v-if="lvl.borderEffect" class="flex-shrink-0" :title="`Grants cZone border: ${lvl.borderEffect.name}`">🔲</span>
                  <span v-if="lvl.glowEffect" class="flex-shrink-0" :title="`Grants cZone glow: ${lvl.glowEffect.name}`">✨</span>
                  <span v-if="lvl.rewardBackground" class="flex-shrink-0" title="Grants background">🖼️</span>
                  <span v-if="lvl.rewardAvatars?.length" class="flex-shrink-0" :title="`Grants ${lvl.rewardAvatars.length} avatar${lvl.rewardAvatars.length === 1 ? '' : 's'}`">🧑{{ lvl.rewardAvatars.length > 1 ? `×${lvl.rewardAvatars.length}` : '' }}</span>
                  <button
                    type="button" class="cm-tap text-indigo-600" :disabled="fxActive"
                    title="Simulates the reveal a member sees on reaching this affinity level — plays this cMoon's effect (if any) and shows the real reward art. Nothing is granted."
                    @click="previewAffinityLevel(c, lvl)"
                  >Preview</button>
                  <button type="button" class="cm-tap text-indigo-600" @click="startEditLevel(c, lvl)">Edit</button>
                  <button type="button" class="cm-tap text-red-600" @click="removeLevel(c, lvl)">Delete</button>
                </div>
              </div>
              <div v-else class="text-[11px] text-gray-500">No affinity levels yet.</div>
            </div>
          </div>
          <div v-if="!cmoons.length" class="text-gray-600">No cMoons yet — create one above.</div>
        </div>
      </template>
    </div>

    <!-- ── Create / Edit cMoon modal ─────────────────────────────────────── -->
    <div v-if="formOpen" class="fixed inset-0 z-50 flex items-center justify-center p-2">
      <div class="absolute inset-0 bg-black/50" @click="!saving && closeModal()"></div>
      <div class="relative bg-white w-full max-w-2xl rounded-lg shadow-lg flex flex-col max-h-[92vh] text-gray-900">
        <div class="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ editId ? 'Edit cMoon' : 'Create cMoon' }}</h3>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeModal" :disabled="saving">✕</button>
        </div>

        <div class="overflow-y-auto flex-1 px-4 py-3 space-y-3">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium mb-1">Name</label>
              <input v-model="form.name" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Color (badge background)</label>
              <div class="flex items-center gap-2">
                <input v-model="form.color" class="cm-field w-full min-w-0 border rounded px-2 py-1" style="font-size:16px" placeholder="#3366ff" autocapitalize="none" autocorrect="off" spellcheck="false" />
                <!-- Native picker is the one control that is easier on a phone than typing hex. -->
                <input v-model="colorPicker" type="color" class="cm-color-swatch flex-shrink-0" aria-label="Pick color" />
              </div>
              <p v-if="form.color && !isValidColor(form.color)" class="text-[11px] text-red-600 mt-1">Must be a hex color like #3366ff</p>
              <p v-else-if="isValidColor(form.color)" class="text-[11px] mt-1 flex items-center gap-2 flex-wrap">
                <span class="cm-preview-pill" :style="cMoonPillStyle(form.color)">{{ form.name || 'Preview' }}</span>
                <span :class="colorContrast >= 4.5 ? 'text-gray-600' : 'text-red-600'">
                  Badge contrast {{ colorContrast.toFixed(1) }}:1{{ colorContrast >= 4.5 ? '' : ' — below the 4.5:1 minimum, pick a darker or lighter color' }}
                </span>
              </p>
              <!-- This color now also drives an entire cToon-modal/cMoon-page theme (not just the
                   small badge above), so preview it in that actual context rather than a swatch alone. -->
              <div v-if="palettePreview" class="cm-theme-preview" :style="{ background: palettePreview.bg, color: palettePreview.text }">
                <div class="cm-theme-preview-banner" :style="{ background: palettePreview.banner, color: palettePreview.bannerText }">
                  {{ form.name || 'cMoon name' }}
                </div>
                <div class="cm-theme-preview-tile" :style="{ background: palettePreview.tileBg }">
                  <div style="font-size:0.65rem;opacity:0.8;">cMoon</div>
                  <div :style="{ color: palettePreview.linkText }">{{ form.name || 'cMoon name' }} ›</div>
                </div>
                <p style="font-size:0.72rem;" :style="{ color: palettePreview.textMuted }">This is how the themed cToon modal &amp; cMoon page will look.</p>
              </div>
            </div>
            <div class="md:col-span-2">
              <label class="block text-xs font-medium mb-1">Color overrides (optional)</label>
              <p class="text-[11px] text-gray-600 mb-2">
                Leave any of these blank to keep auto-deriving it from the base color above.
                Setting one gives you direct control over that part of the themed cToon modal,
                cMoon page, and featured cToon cards — everything else (borders, muted text,
                error/success colors) still auto-derives for guaranteed readability.
              </p>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label class="block text-[11px] font-medium mb-1">Page background</label>
                  <div class="flex items-center gap-1">
                    <input v-model="form.pageBgColor" class="cm-field w-full min-w-0 border rounded px-2 py-1 text-xs" style="font-size:16px" placeholder="Auto" autocapitalize="none" autocorrect="off" spellcheck="false" />
                    <input v-model="pageBgColorPicker" type="color" class="cm-color-swatch flex-shrink-0" aria-label="Pick page background color" />
                  </div>
                  <button v-if="form.pageBgColor" type="button" class="cm-tap text-[10px] text-indigo-600 mt-0.5" @click="form.pageBgColor = ''">Reset to auto</button>
                </div>
                <div>
                  <label class="block text-[11px] font-medium mb-1">Accent (banner)</label>
                  <div class="flex items-center gap-1">
                    <input v-model="form.accentColor" class="cm-field w-full min-w-0 border rounded px-2 py-1 text-xs" style="font-size:16px" placeholder="Auto" autocapitalize="none" autocorrect="off" spellcheck="false" />
                    <input v-model="accentColorPicker" type="color" class="cm-color-swatch flex-shrink-0" aria-label="Pick accent color" />
                  </div>
                  <button v-if="form.accentColor" type="button" class="cm-tap text-[10px] text-indigo-600 mt-0.5" @click="form.accentColor = ''">Reset to auto</button>
                </div>
                <div>
                  <label class="block text-[11px] font-medium mb-1">Text</label>
                  <div class="flex items-center gap-1">
                    <input v-model="form.textColor" class="cm-field w-full min-w-0 border rounded px-2 py-1 text-xs" style="font-size:16px" placeholder="Auto" autocapitalize="none" autocorrect="off" spellcheck="false" />
                    <input v-model="textColorPicker" type="color" class="cm-color-swatch flex-shrink-0" aria-label="Pick text color" />
                  </div>
                  <button v-if="form.textColor" type="button" class="cm-tap text-[10px] text-indigo-600 mt-0.5" @click="form.textColor = ''">Reset to auto</button>
                </div>
                <div>
                  <label class="block text-[11px] font-medium mb-1">Card background</label>
                  <div class="flex items-center gap-1">
                    <input v-model="form.cardBgColor" class="cm-field w-full min-w-0 border rounded px-2 py-1 text-xs" style="font-size:16px" placeholder="Auto" autocapitalize="none" autocorrect="off" spellcheck="false" />
                    <input v-model="cardBgColorPicker" type="color" class="cm-color-swatch flex-shrink-0" aria-label="Pick card background color" />
                  </div>
                  <button v-if="form.cardBgColor" type="button" class="cm-tap text-[10px] text-indigo-600 mt-0.5" @click="form.cardBgColor = ''">Reset to auto</button>
                </div>
              </div>
              <p v-if="paletteContrastWarning" class="text-[11px] text-amber-600 font-medium mt-2">{{ paletteContrastWarning }}</p>
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Discord Role ID (optional)</label>
              <input v-model="form.discordRoleId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" inputmode="numeric" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="123456789012345678" />
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Discord Channel ID (optional)</label>
              <input v-model="form.discordChannelId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" inputmode="numeric" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="123456789012345678" />
              <p class="text-[11px] text-gray-500 mt-1">This team's own Discord channel — milestone/rank-up announcements, riddle pings, and cMoon hunt events post here instead of the shared channel set in Global Settings. Raid bosses always post to the shared raid channel below regardless of this setting.</p>
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Special attack (cMoon Enemy Battles, optional)</label>
              <select v-model="form.specialAttackId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px">
                <option value="">None — this team's players never see the special-attack button</option>
                <option v-for="a in specialAttacks" :key="a.id" :value="a.id">{{ a.name }}</option>
              </select>
              <p class="text-[11px] text-gray-500 mt-1">
                This team's own players can charge and fire this attack after landing 3 consecutive hits in a
                cMoon Enemy Battle. Built in
                <NuxtLink to="/admin/cMoonEnemies" class="text-indigo-600 hover:underline">Manage cMoon Enemies</NuxtLink>.
              </p>
            </div>
            <div>
              <label class="block text-xs font-medium mb-1">Effect (plays on cMoon select &amp; achievement claim)</label>
              <select
                v-model="form.effectType" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px"
                :disabled="!!form.customJoinEffectId"
                @change="form.customJoinEffectId = ''"
              >
                <option value="">None</option>
                <option value="GLITCH">Glitch Effect</option>
                <option value="SLIME">Slime Effect</option>
                <option value="SLIME_FLOOD">Slime Flood Effect</option>
                <option value="SNAKE">Snake Effect</option>
                <option value="TEXT_CALLOUT">"You With Us?" Text Effect</option>
                <option value="FROG">Frog Effect</option>
                <option value="FIREWORKS">Fireworks Effect</option>
              </select>
              <p class="text-[11px] text-gray-600 mt-1">
                Or use a custom join effect built in
                <NuxtLink to="/admin/cMoonJoinEffects" class="text-indigo-600 hover:underline">Manage cMoon Join Effects</NuxtLink>
                instead — the two are mutually exclusive.
              </p>
              <select
                v-model="form.customJoinEffectId" class="cm-field w-full border rounded px-2 py-1 mt-1" style="font-size:16px"
                :disabled="!!form.effectType"
                @change="form.effectType = ''"
              >
                <option value="">No custom effect</option>
                <option v-for="e in customJoinEffects" :key="e.id" :value="e.id">{{ e.name }} (custom)</option>
              </select>
            </div>
            <div>
              <label class="flex items-center gap-2 cm-tap">
                <input type="checkbox" v-model="form.joinLocked" />
                <span class="text-xs font-medium">Locked</span>
              </label>
              <p class="text-[11px] text-gray-600 mt-1">
                Hides this cMoon from the "choose your cMoon" list — players can't join it themselves.
                Admins can still place a player into it via Admin: Manage Users, cToons can still be
                assigned to it, and its cMoon page keeps working normally.
              </p>
            </div>
            <div>
              <label class="flex items-center gap-2 cm-tap">
                <input type="checkbox" v-model="form.showOnNav" />
                <span class="text-xs font-medium">Display on cMoons navigation page</span>
              </label>
              <p class="text-[11px] text-gray-600 mt-1">
                Shows this cMoon as a clickable circle on the public cMoons navigation page
                (uses the cZone avatar below as its logo). Independent of Locked above — a
                locked cMoon can still be shown here, it just still can't be joined.
              </p>
            </div>
            <div>
              <label class="flex items-center gap-2 cm-tap">
                <input type="checkbox" v-model="form.isPrestigeCMoon" />
                <span class="text-xs font-medium">✦ Prestige cMoon</span>
              </label>
              <p class="text-[11px] text-gray-600 mt-1">
                A valid destination for players electing to cMoon Prestige (see the Prestige
                Levels section in Global Settings) — their current members get an epic
                holographic treatment in Raid Battles. Still respects Locked above: a locked
                prestige cMoon can't be prestiged into either.
              </p>
            </div>
            <div>
              <label class="flex items-center gap-2 cm-tap">
                <input type="checkbox" v-model="form.underAttack" />
                <span class="text-xs font-medium">🔥 Under attack</span>
              </label>
              <p class="text-[11px] text-gray-600 mt-1">
                Purely cosmetic — shows a fire effect around this cMoon's icon on the /cmoon-nav
                page. No effect on battles, points, or join eligibility.
              </p>
            </div>
          </div>

          <div>
            <label class="flex items-center gap-2 cm-tap">
              <input type="checkbox" v-model="form.allowOptOutJoin" />
              <span class="text-xs font-medium">Allow opt-out join (rejoin after skipping)</span>
            </label>
            <p class="text-[11px] text-gray-600 mt-1">
              Whether a player who previously skipped/opted out of choosing a cMoon can pick THIS
              one when they come back to join later (after the site-wide cooldown above).
              Independent of Locked — a locked cMoon can't be joined by anyone regardless. On by
              default. Use this to keep a cMoon open to first-time choosers but closed to
              late/returning joiners for team-balance reasons, or vice versa.
            </p>
            <div v-if="cmoons.length" class="mt-2 text-[11px] text-gray-600">
              <p class="font-medium mb-1">Current team balance (for an informed decision):</p>
              <ul class="space-y-0.5">
                <li v-for="tc in cmoons" :key="tc.id" :class="{ 'font-semibold text-gray-900': tc.id === editId }">
                  {{ tc.name }}: {{ tc.memberCount }} member{{ tc.memberCount === 1 ? '' : 's' }}
                </li>
              </ul>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">cMoon page description (optional)</label>
            <textarea
              v-model="form.pageDescription"
              rows="3"
              maxlength="2000"
              class="cm-field w-full border rounded px-2 py-1"
              style="font-size:16px"
              placeholder="Shown on this cMoon's public page"
            ></textarea>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">cMoon page banner (top of page)</label>
            <p class="text-[11px] text-gray-600 mb-2">
              A wide masthead shown across the top of this cMoon's page, displayed at your
              uploaded image's own proportions — it is never cropped. Must be a wide/masthead
              shape, between 2:1 and 20:1 (width:height); it's downscaled if it's larger than
              1600×400, but never upscaled or stretched. Falls back to a plain colored title bar
              when not uploaded.
            </p>
            <template v-if="!editId">
              <p class="text-[11px] text-gray-600">Save this cMoon first, then Edit it to upload a banner.</p>
            </template>
            <template v-else>
              <img v-if="pageBannerImagePreview" :src="pageBannerImagePreview" class="cm-page-banner-image-preview" alt="Selected banner preview" />
              <img v-else-if="currentPageBannerImagePath" :src="currentPageBannerImagePath" class="cm-page-banner-image-preview" alt="Current cMoon page banner" />
              <p v-else class="text-[11px] text-gray-600 mb-1">No banner uploaded yet.</p>
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="cm-field" @change="handlePageBannerImageFile" />
              <button
                type="button"
                class="cm-tap mt-2 px-3 border rounded bg-white"
                :disabled="!pageBannerImageFile || pageBannerImageUploading"
                @click="uploadPageBannerImage"
              >{{ pageBannerImageUploading ? 'Uploading…' : 'Upload banner' }}</button>
              <p v-if="pageBannerImageError" class="text-[11px] text-red-600 mt-1">{{ pageBannerImageError }}</p>
              <NuxtLink :to="`/cmoon/${editId}`" class="block text-[11px] text-indigo-600 hover:underline mt-2">View cMoon page</NuxtLink>
            </template>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Featured cToons ({{ featuredCtoons.length }}/12)</label>
            <p class="text-[11px] text-gray-600 mb-2">
              Shown in the page's centerpiece grid, in this order. Only cToons already assigned to
              display under this cMoon (in the cToon editor) can be featured. Leave empty to
              auto-show the first 12 assigned cToons instead.
            </p>
            <template v-if="!editId">
              <p class="text-[11px] text-gray-600">Save this cMoon first, then Edit it to pick featured cToons.</p>
            </template>
            <template v-else>
              <div v-if="featuredCtoonsLoading" class="text-[11px] text-gray-500">Loading…</div>
              <template v-else>
                <div v-if="featuredCtoons.length" class="space-y-1 mb-2">
                  <div v-for="(f, i) in featuredCtoons" :key="f.ctoonId" class="flex items-center gap-2 text-[11px]">
                    <span class="text-gray-500 w-5 flex-shrink-0">{{ i + 1 }}.</span>
                    <span class="flex-1 min-w-0 break-words">{{ f.name }}</span>
                    <button type="button" class="cm-tap text-gray-600 disabled:opacity-40" :disabled="i === 0" @click="moveFeaturedCtoon(i, -1)">↑</button>
                    <button type="button" class="cm-tap text-gray-600 disabled:opacity-40" :disabled="i === featuredCtoons.length - 1" @click="moveFeaturedCtoon(i, 1)">↓</button>
                    <button type="button" class="cm-tap text-red-600" @click="removeFeaturedCtoon(i)">Remove</button>
                  </div>
                </div>
                <input
                  v-model="featuredCtoonSearch"
                  class="cm-field w-full border rounded px-2 py-1"
                  style="font-size:16px"
                  :placeholder="featuredCtoons.length >= 12 ? '12 featured — remove one to add another' : 'Type 3+ characters of an assigned cToon'"
                  :disabled="featuredCtoons.length >= 12"
                  autocapitalize="none" autocorrect="off" spellcheck="false"
                  role="combobox" :aria-expanded="featuredCtoonSuggestions.length > 0"
                />
                <div v-if="featuredCtoonSuggestions.length" class="mt-1 border rounded divide-y bg-white max-h-40 overflow-y-auto">
                  <button
                    v-for="c in featuredCtoonSuggestions" :key="c.id"
                    type="button"
                    class="cm-tap w-full text-left px-2 text-[11px] hover:bg-gray-100"
                    @click="addFeaturedCtoon(c)"
                  >{{ c.name }}</button>
                </div>
                <button
                  type="button"
                  class="cm-tap mt-2 px-3 border rounded bg-white disabled:opacity-50"
                  :disabled="featuredCtoonsSaving"
                  @click="saveFeaturedCtoons"
                >{{ featuredCtoonsSaving ? 'Saving…' : 'Save Featured cToons' }}</button>
                <p v-if="featuredCtoonsError" class="text-[11px] text-red-600 mt-1">{{ featuredCtoonsError }}</p>
              </template>
            </template>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">cToon ID card button (small pill graphic, replaces the "cWorld" text link)</label>
            <p class="text-[11px] text-gray-600 mb-2">
              Shown on every cToon assigned to this cMoon's ID card, linking to this cMoon's page.
            </p>
            <template v-if="!editId">
              <p class="text-[11px] text-gray-600">Save this cMoon first, then Edit it to upload a button.</p>
            </template>
            <template v-else>
              <img v-if="buttonImagePreview" :src="buttonImagePreview" class="cm-button-image-preview" alt="Selected button preview" />
              <img v-else-if="currentButtonImagePath" :src="currentButtonImagePath" class="cm-button-image-preview" alt="Current cMoon button" />
              <p v-else class="text-[11px] text-gray-600 mb-1">No button uploaded yet — the modal shows a plain text link instead.</p>
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" class="cm-field" @change="handleButtonImageFile" />
              <p class="text-[11px] text-gray-500 mt-1">Any image works — it's auto-cropped/resized to a small ~232×62 pill button on upload.</p>
              <button
                type="button"
                class="cm-tap mt-2 px-3 border rounded bg-white"
                :disabled="!buttonImageFile || buttonImageUploading"
                @click="uploadButtonImage"
              >{{ buttonImageUploading ? 'Uploading…' : 'Upload button' }}</button>
              <p v-if="buttonImageError" class="text-[11px] text-red-600 mt-1">{{ buttonImageError }}</p>
              <label class="flex items-center gap-2 cm-tap mt-2">
                <input type="checkbox" v-model="form.showButtonOnPages" />
                <span class="text-xs font-medium">Show this button on OTHER cMoons' pages</span>
              </label>
              <p class="text-[11px] text-gray-600 mt-1">
                Cross-promotes this cMoon in the button-pill list on every other cMoon's page.
                Works even while Locked above — an admin can still cross-promote a locked cMoon.
              </p>
            </template>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Poll (shown at the bottom of this cMoon's page)</label>
            <p class="text-[11px] text-gray-600 mb-2">
              At most one active poll per cMoon. Replacing it deletes any existing votes/nominations
              — there's no in-place edit, only replace or remove. Only members of this cMoon can
              vote (or nominate); everyone else can still see the nominations and live results.
            </p>
            <template v-if="!editId">
              <p class="text-[11px] text-gray-600">Save this cMoon first, then Edit it to set up a poll.</p>
            </template>
            <template v-else>
              <p v-if="currentPollQuestion" class="text-[11px] text-gray-600 mb-2">
                Currently live ({{ pollForm.mode === 'NOMINATION' ? 'Nomination' : 'Standard' }}): "{{ currentPollQuestion }}"
              </p>
              <div class="flex items-center gap-4 mb-2">
                <label class="flex items-center gap-1 text-xs">
                  <input type="radio" value="STANDARD" v-model="pollForm.mode" /> Standard (I set the options)
                </label>
                <label class="flex items-center gap-1 text-xs">
                  <input type="radio" value="NOMINATION" v-model="pollForm.mode" /> Nomination (members submit options)
                </label>
              </div>
              <label class="block text-xs font-medium mb-1">Question</label>
              <input v-model="pollForm.question" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" maxlength="300" />

              <template v-if="pollForm.mode === 'STANDARD'">
                <label class="block text-xs font-medium mb-1 mt-2">Options (2–8)</label>
                <div v-for="(opt, i) in pollForm.options" :key="i" class="flex items-center gap-2 mb-1">
                  <input v-model="pollForm.options[i]" class="cm-field flex-1 min-w-0 border rounded px-2 py-1" style="font-size:16px" maxlength="120" :placeholder="`Option ${i + 1}`" />
                  <button type="button" class="cm-tap text-red-600 disabled:opacity-40" :disabled="pollForm.options.length <= 2" @click="removePollOption(i)">✕</button>
                </div>
                <button type="button" class="cm-tap text-[11px] text-indigo-600" :disabled="pollForm.options.length >= 8" @click="addPollOption">+ Add option</button>
              </template>

              <template v-else>
                <p class="text-[11px] text-gray-600 mt-2 mb-1">
                  Members submit nominations during the first window, then vote on the submitted
                  set during the second. Both windows are required and must not overlap.
                </p>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block text-xs font-medium mb-1">Nominations open</label>
                    <input v-model="pollForm.submissionOpensAt" type="datetime-local" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
                  </div>
                  <div>
                    <label class="block text-xs font-medium mb-1">Nominations close</label>
                    <input v-model="pollForm.submissionClosesAt" type="datetime-local" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
                  </div>
                  <div>
                    <label class="block text-xs font-medium mb-1">Voting opens</label>
                    <input v-model="pollForm.votingOpensAt" type="datetime-local" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
                  </div>
                  <div>
                    <label class="block text-xs font-medium mb-1">Voting closes</label>
                    <input v-model="pollForm.votingClosesAt" type="datetime-local" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
                  </div>
                </div>

                <template v-if="currentPollNominations.length">
                  <label class="block text-xs font-medium mb-1 mt-3">Current nominations</label>
                  <ul class="space-y-1 max-h-48 overflow-y-auto border rounded p-2 bg-gray-50">
                    <li v-for="opt in currentPollNominations" :key="opt.id" class="flex items-center justify-between gap-2 text-xs">
                      <span class="truncate">{{ opt.label }} <span class="text-gray-500">({{ opt.nominationCount }} {{ opt.nominationCount === 1 ? 'nomination' : 'nominations' }})</span></span>
                      <button type="button" class="cm-tap text-red-600 shrink-0" :disabled="pollSaving" @click="deletePollNomination(opt.id)">Remove</button>
                    </li>
                  </ul>
                </template>
              </template>

              <div class="flex items-center gap-3 mt-2">
                <button type="button" class="cm-tap px-3 border rounded bg-white disabled:opacity-50" :disabled="pollSaving" @click="savePoll">
                  {{ pollSaving ? 'Saving…' : 'Replace Poll' }}
                </button>
                <button v-if="currentPollQuestion" type="button" class="cm-tap text-[11px] text-red-600 disabled:opacity-40" :disabled="pollSaving" @click="deletePoll">
                  Remove poll
                </button>
              </div>
              <p v-if="pollError" class="text-[11px] text-red-600 mt-1">{{ pollError }}</p>
            </template>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">cZone avatar (small, like a player avatar)</label>
            <p class="text-[11px] text-gray-600 mb-2">
              Shown next to this cMoon's colored name badge on members' cZones, and as this
              cMoon's logo on the cMoons navigation page (if "Display on cMoons navigation page"
              is checked above). Square works best — it's auto-cropped/resized to 128×128. Leave
              empty to fall back to a plain color circle in both places.
            </p>
            <template v-if="!editId">
              <p class="text-[11px] text-gray-600">Save this cMoon first, then Edit it to upload an avatar.</p>
            </template>
            <template v-else>
              <div class="flex items-center gap-3 flex-wrap">
                <img
                  v-if="avatarImagePreview || currentAvatarPath"
                  :src="avatarImagePreview || currentAvatarPath"
                  class="w-14 h-14 rounded-full object-cover border flex-shrink-0"
                  alt="cZone avatar preview"
                />
                <p v-else class="text-[11px] text-gray-600">No avatar uploaded yet.</p>
                <input type="file" accept="image/png,image/jpeg,image/webp" class="cm-field text-[11px]" @change="handleAvatarImageFile" />
              </div>
              <div class="flex items-center gap-3 mt-2 flex-wrap">
                <button
                  type="button"
                  class="cm-tap px-3 border rounded bg-white"
                  :disabled="!avatarImageFile || avatarImageUploading"
                  @click="uploadAvatarImage"
                >{{ avatarImageUploading ? 'Uploading…' : 'Upload avatar' }}</button>
                <button
                  v-if="currentAvatarPath"
                  type="button"
                  class="cm-tap text-[11px] text-gray-600 hover:underline disabled:opacity-40"
                  :disabled="avatarImageUploading"
                  @click="removeAvatarImage"
                >Remove avatar</button>
              </div>
              <p v-if="avatarImageError" class="text-[11px] text-red-600 mt-1">{{ avatarImageError }}</p>
            </template>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Captains (from admins)</label>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="a in admins" :key="a.id"
                type="button"
                class="cm-chip px-3 rounded-full border text-[11px]"
                :class="form.captainIds.includes(a.id) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700'"
                :aria-pressed="form.captainIds.includes(a.id)"
                @click="toggleCaptain(a.id)"
              >
                <span aria-hidden="true">{{ form.captainIds.includes(a.id) ? '✓' : '+' }}</span>
                {{ a.username || a.id }}
              </button>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Prize cToons (granted when a user joins)</label>
            <!-- Stacks on phones so the search field gets full width and Add stays a big target. -->
            <div class="flex flex-col sm:flex-row gap-2 sm:items-center">
              <input
                v-model="prizeCtoonSearch"
                class="cm-field w-full sm:flex-1 min-w-0 border rounded px-2 py-1"
                style="font-size:16px"
                placeholder="Type 3+ characters"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                role="combobox"
                :aria-expanded="ctoonSuggestions.length > 0"
                aria-controls="cmoon-ctoon-suggestions"
              />
              <div class="flex gap-2">
                <input v-model.number="prizeCtoonQty" type="number" min="1" inputmode="numeric" class="cm-field w-20 flex-shrink-0 border rounded px-2 py-1" style="font-size:16px" aria-label="Quantity" />
                <button type="button" class="cm-tap flex-1 sm:flex-none px-4 border rounded bg-white" @click="addPrizeCtoon">Add</button>
              </div>
            </div>
            <!-- Rendered list rather than <datalist>: datalist is unreliable on iOS and forced an
                 exact string match, which made this picker unusable on a phone. -->
            <div v-if="ctoonSuggestions.length" id="cmoon-ctoon-suggestions" class="mt-2 border rounded divide-y bg-white max-h-56 overflow-y-auto">
              <button
                v-for="c in ctoonSuggestions" :key="c.id"
                type="button"
                class="cm-tap w-full text-left px-3 text-[11px] hover:bg-gray-100"
                @click="selectCtoon(c)"
              >{{ c.name }}</button>
            </div>
            <div v-if="form.prizeCtoons.length" class="mt-2 space-y-1">
              <div v-for="(p, i) in form.prizeCtoons" :key="p.ctoonId" class="flex items-center gap-2 text-[11px]">
                <span class="break-words min-w-0">{{ nameForCtoon(p.ctoonId) }} × {{ p.quantity }}</span>
                <button type="button" class="cm-tap ml-auto flex-shrink-0 text-red-600" @click="form.prizeCtoons.splice(i, 1)">Remove</button>
              </div>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Starter choice graphic (selection-screen poster)</label>
            <p class="text-[11px] text-gray-600 mb-2">
              Shown as the choice for this cMoon on the "Choose your cMoon" screen new and existing
              players see. Portrait images work best (about a 2:3 ratio, e.g. 600×900) — it's
              automatically resized and cropped to fit. PNG, JPEG, GIF, or WebP, up to 5MB. Leave
              empty to keep showing the color swatch instead.
            </p>
            <div class="flex items-center gap-3 flex-wrap">
              <img
                v-if="imagePreviewUrl || currentImagePath"
                :src="imagePreviewUrl || currentImagePath" alt=""
                class="w-16 h-24 object-cover rounded border flex-shrink-0"
              />
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="cm-field text-[11px]" @change="onImageFileChange" />
            </div>
            <p v-if="imageError" class="text-[11px] text-red-600 mt-1">{{ imageError }}</p>
          </div>

          <p v-if="formError" class="text-[11px] text-red-600">{{ formError }}</p>
        </div>

        <div class="flex items-center justify-end gap-2 px-4 py-3 border-t flex-shrink-0">
          <button type="button" class="cm-tap px-3 border rounded" @click="closeModal" :disabled="saving">Cancel</button>
          <button class="cm-tap px-3 bg-indigo-600 text-white rounded" @click="save" :disabled="saving">
            {{ saving ? 'Saving…' : (editId ? 'Save Changes' : 'Create cMoon') }}
          </button>
        </div>
      </div>
    </div>

    <!-- ── Add / Edit rank modal ─────────────────────────────────────── -->
    <div v-if="rankModalOpen" class="fixed inset-0 z-50 flex items-center justify-center p-2">
      <div class="absolute inset-0 bg-black/50" @click="!rankSaving && closeRankModal()"></div>
      <div class="relative bg-white w-full max-w-sm rounded-lg shadow-lg flex flex-col max-h-[92vh] text-gray-900">
        <div class="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ rankForm.id ? 'Edit Rank' : 'Add Rank' }}</h3>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeRankModal" :disabled="rankSaving">✕</button>
        </div>

        <div class="overflow-y-auto flex-1 px-4 py-3 space-y-2">
          <p v-if="rankForm.tierId" class="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-2 py-1.5">
            This rank is managed by the universal Rank Ladder — edit its name, order, or point
            threshold there. Only the Discord Role ID below is specific to this cMoon.
          </p>
          <div>
            <label class="block text-xs font-medium mb-1">Rank name</label>
            <input v-model="rankForm.name" :disabled="!!rankForm.tierId" class="cm-field w-full border rounded px-2 py-1 disabled:bg-gray-100 disabled:text-gray-500" style="font-size:16px" placeholder="e.g. Sergeant" />
          </div>
          <div class="flex gap-2">
            <div class="w-24 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Order</label>
              <input v-model.number="rankForm.sortOrder" type="number" inputmode="numeric" :disabled="!!rankForm.tierId" class="cm-field w-full border rounded px-2 py-1 disabled:bg-gray-100 disabled:text-gray-500" style="font-size:16px" aria-label="Ladder order" />
            </div>
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Discord Role ID (optional)</label>
              <input v-model="rankForm.discordRoleId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" placeholder="123456789012345678" inputmode="numeric" autocapitalize="none" autocorrect="off" spellcheck="false" />
            </div>
          </div>
          <p v-if="rankFormError" class="text-[11px] text-red-600">{{ rankFormError }}</p>
        </div>

        <div class="flex items-center justify-end gap-2 px-4 py-3 border-t flex-shrink-0">
          <button type="button" class="cm-tap px-3 border rounded" @click="closeRankModal" :disabled="rankSaving">Cancel</button>
          <button type="button" class="cm-tap px-3 bg-indigo-600 text-white rounded" @click="saveRank(rankCMoon)" :disabled="rankSaving">
            {{ rankSaving ? 'Saving…' : (rankForm.id ? 'Save Rank' : 'Add Rank') }}
          </button>
        </div>
      </div>
    </div>

    <!-- ── Add / Edit rank tier modal (the universal Rank Ladder) ────────── -->
    <div v-if="tierModalOpen" class="fixed inset-0 z-50 flex items-center justify-center p-2">
      <div class="absolute inset-0 bg-black/50" @click="!tierSaving && closeTierModal()"></div>
      <div class="relative bg-white w-full max-w-sm rounded-lg shadow-lg flex flex-col max-h-[92vh] text-gray-900">
        <div class="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ tierForm.id ? 'Edit Rank' : 'Add Rank' }}</h3>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeTierModal" :disabled="tierSaving">✕</button>
        </div>

        <div class="overflow-y-auto flex-1 px-4 py-3 space-y-2">
          <div>
            <label class="block text-xs font-medium mb-1">Rank name</label>
            <input v-model="tierForm.name" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" placeholder="e.g. Sergeant" />
          </div>
          <div class="flex gap-2">
            <div class="w-20 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Order</label>
              <input v-model.number="tierForm.sortOrder" type="number" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" aria-label="Ladder order" />
            </div>
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Point threshold</label>
              <input v-model.number="tierForm.pointThreshold" type="number" min="0" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" placeholder="e.g. 5000" />
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Reward choices (1-6)</label>
            <input
              v-model.number="tierForm.maxRewardChoices" type="number" min="1" max="6" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">cMoon Enemy Battles HP bonus (0-50)</label>
            <input
              v-model.number="tierForm.cMoonEnemyBattleHpBonus" type="number" min="0" max="50" inputmode="numeric"
              class="cm-field w-24 border rounded px-2 py-1" style="font-size:16px"
            />
            <p class="text-[11px] text-gray-500 mt-1">
              Added on top of the site-wide Default HP (Manage cMoons) once a member reaches this
              rank. 0 = no change — most ranks don't need this.
            </p>
          </div>

          <div class="pt-2 border-t">
            <label class="block text-xs font-medium mb-1">Reward cToons ({{ tierForm.rewardCtoons.length }}/{{ tierForm.maxRewardChoices }} — member picks 1)</label>
            <div v-if="tierForm.rewardCtoons.length" class="space-y-1 mb-2">
              <div v-for="(r, i) in tierForm.rewardCtoons" :key="r.ctoonId" class="flex items-center gap-2 text-[11px]">
                <span class="flex-1 min-w-0 break-words">{{ r.name }}</span>
                <button type="button" class="cm-tap text-red-600" @click="removeTierRewardCtoon(i)">Remove</button>
              </div>
            </div>
            <input
              v-model="tierRewardSearch"
              class="cm-field w-full border rounded px-2 py-1"
              style="font-size:16px"
              :placeholder="tierForm.rewardCtoons.length >= tierForm.maxRewardChoices ? `${tierForm.maxRewardChoices} rewards — remove one to add another` : 'Type 3+ characters of a cToon'"
              :disabled="tierForm.rewardCtoons.length >= tierForm.maxRewardChoices"
              autocapitalize="none" autocorrect="off" spellcheck="false"
              role="combobox" :aria-expanded="tierRewardSuggestions.length > 0"
            />
            <div v-if="tierRewardSuggestions.length" class="mt-1 border rounded divide-y bg-white max-h-40 overflow-y-auto">
              <button
                v-for="c in tierRewardSuggestions" :key="c.id"
                type="button"
                class="cm-tap w-full text-left px-2 text-[11px] hover:bg-gray-100"
                @click="addTierRewardCtoon(c)"
              >{{ c.name }}</button>
            </div>
          </div>

          <p v-if="tierFormError" class="text-[11px] text-red-600">{{ tierFormError }}</p>
        </div>

        <div class="flex items-center justify-end gap-2 px-4 py-3 border-t flex-shrink-0">
          <button type="button" class="cm-tap px-3 border rounded" @click="closeTierModal" :disabled="tierSaving">Cancel</button>
          <button type="button" class="cm-tap px-3 bg-indigo-600 text-white rounded" @click="saveTier" :disabled="tierSaving">
            {{ tierSaving ? 'Saving…' : (tierForm.id ? 'Save Rank' : 'Add Rank') }}
          </button>
        </div>
      </div>
    </div>

    <!-- ── Add / Edit affinity level modal ─────────────────────────────── -->
    <div v-if="levelModalOpen" class="fixed inset-0 z-50 flex items-center justify-center p-2">
      <div class="absolute inset-0 bg-black/50" @click="!levelSaving && closeLevelModal()"></div>
      <div class="relative bg-white w-full max-w-sm rounded-lg shadow-lg flex flex-col max-h-[92vh] text-gray-900">
        <div class="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
          <h3 class="text-sm font-semibold">{{ levelForm.id ? 'Edit Affinity Level' : 'Add Affinity Level' }}</h3>
          <button class="text-gray-400 hover:text-gray-600 text-xl leading-none" @click="closeLevelModal" :disabled="levelSaving">✕</button>
        </div>

        <div class="overflow-y-auto flex-1 px-4 py-3 space-y-2">
          <div>
            <label class="block text-xs font-medium mb-1">Level name</label>
            <input v-model="levelForm.name" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" placeholder="e.g. Devoted" />
          </div>
          <div class="flex gap-2">
            <div class="flex-1 min-w-0">
              <label class="block text-xs font-medium mb-1">Points required</label>
              <input v-model.number="levelForm.threshold" type="number" inputmode="numeric" min="1" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
            </div>
            <div class="w-20 flex-shrink-0">
              <label class="block text-xs font-medium mb-1">Order</label>
              <input v-model.number="levelForm.sortOrder" type="number" inputmode="numeric" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" aria-label="Ladder order" />
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Grants cZone border</label>
            <select v-model="levelForm.borderEffectId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px">
              <option value="">None</option>
              <option v-for="fx in borderEffects" :key="fx.id" :value="fx.id">{{ fx.name }}</option>
            </select>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Grants cZone glow</label>
            <select v-model="levelForm.glowEffectId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px">
              <option value="">None</option>
              <option v-for="fx in glowEffects" :key="fx.id" :value="fx.id">{{ fx.name }}</option>
            </select>
          </div>
          <p class="text-[11px] text-gray-500 -mt-1">
            Border and glow are separate, permanent unlocks — a member can earn both, but can only display one on
            their cZone at a time. Effects are styled independently of this cMoon's color — manage them on the
            <NuxtLink to="/admin/czoneEffects" class="text-indigo-600 hover:underline">cZone Effects</NuxtLink> page.
          </p>

          <div>
            <label class="block text-xs font-medium mb-1">Reward background (optional)</label>
            <select v-model="levelForm.rewardBackgroundId" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px">
              <option value="">None</option>
              <option v-for="bg in backgrounds" :key="bg.id" :value="bg.id">{{ bg.label || bg.filename }}</option>
            </select>
          </div>

          <div>
            <label class="block text-xs font-medium mb-1">Reward avatars (optional, any number)</label>
            <div class="border rounded max-h-36 overflow-y-auto divide-y">
              <label v-for="av in avatarsCatalog" :key="av.id" class="flex items-center gap-2 px-2 py-1 text-xs cursor-pointer">
                <input type="checkbox" :value="av.id" v-model="levelForm.rewardAvatarIds" />
                <img :src="av.imagePath" alt="" class="w-6 h-6 rounded object-cover flex-shrink-0" />
                <span class="flex-1 min-w-0 truncate">{{ av.label || av.filename }}</span>
              </label>
              <p v-if="!avatarsCatalog.length" class="px-2 py-1.5 text-[11px] text-gray-500">No avatars in the catalog yet — upload one below.</p>
            </div>
            <button type="button" class="text-[11px] text-indigo-600 mt-1" @click="avatarUploadOpen = !avatarUploadOpen">
              {{ avatarUploadOpen ? 'Cancel upload' : '+ Upload new avatar' }}
            </button>
            <div v-if="avatarUploadOpen" class="mt-1 space-y-1">
              <input type="file" accept="image/png,image/jpeg,image/webp" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" @change="onAvatarFileChange" />
              <input v-model="avatarUploadLabel" placeholder="Label (optional)" class="cm-field w-full border rounded px-2 py-1" style="font-size:16px" />
              <label class="flex items-center gap-1.5 text-[11px] text-gray-600">
                <input type="checkbox" v-model="avatarUploadCodeOnly" />
                Code only (hide from this and every other reward picker — only grantable by redeeming a code)
              </label>
              <button type="button" class="cm-tap px-3 border rounded text-xs" :disabled="!avatarUploadFile || avatarUploading" @click="uploadAvatar">
                {{ avatarUploading ? 'Uploading…' : 'Upload' }}
              </button>
              <p v-if="avatarUploadError" class="text-[11px] text-red-600">{{ avatarUploadError }}</p>
            </div>
          </div>

          <p v-if="levelFormError" class="text-[11px] text-red-600">{{ levelFormError }}</p>
        </div>

        <div class="flex items-center justify-end gap-2 px-4 py-3 border-t flex-shrink-0">
          <button type="button" class="cm-tap px-3 border rounded" @click="closeLevelModal" :disabled="levelSaving">Cancel</button>
          <button type="button" class="cm-tap px-3 bg-indigo-600 text-white rounded" @click="saveLevel(levelCMoon)" :disabled="levelSaving">
            {{ levelSaving ? 'Saving…' : (levelForm.id ? 'Save Level' : 'Add Level') }}
          </button>
        </div>
      </div>
    </div>

    <!-- A separate instance from the one mounted globally in the newsite layout (which drives
         the real must-choose flow) — preview mode is entirely self-contained per instance, so
         opening this one here can never interfere with a real deadline modal elsewhere.
         :admin-cmoons reuses the list this page already loaded (full prizeCtoons included) so the
         preview's simulated join-prize reveal needs no extra network round trip. -->
    <CMoonSelectModal preview v-model="previewModalOpen" :admin-cmoons="cmoons" />

    <!-- ── Disperse cToons modal ─────────────────────────────────────── -->
    <CMoonDisperseModal
      v-if="disperseCMoon"
      :cmoon="disperseCMoon"
      :allCMoons="cmoons"
      @close="closeDisperse"
    />

    <!-- ── Balance Teams modal ───────────────────────────────────────── -->
    <CMoonBalanceModal
      v-if="balanceModalOpen"
      @close="balanceModalOpen = false"
      @done="load"
    />

    <!-- ── Recalculate cMoon Points modal ────────────────────────────── -->
    <CMoonRecalcPointsModal
      v-if="recalcModalOpen"
      @close="recalcModalOpen = false"
      @done="load"
    />

    <!-- ── HP Catch Up modal ───────────────────────────────────────────── -->
    <CMoonHpCatchUpModal
      v-if="hpCatchUpModalOpen"
      @close="hpCatchUpModalOpen = false"
      @done="load"
    />

    <!-- ── Backfill cMoon Points modal ─────────────────────────────────── -->
    <CMoonBackfillPointsModal
      v-if="backfillModalOpen"
      @close="backfillModalOpen = false"
      @done="load"
    />

    <!-- ── Award cMoon Points modal ─────────────────────────────────────── -->
    <CMoonAwardPointsModal
      v-if="awardModalOpen"
      :allCMoons="cmoons"
      @close="awardModalOpen = false"
      @done="load"
    />

    <!-- ── Revoke Invalid cMoon Rank Prizes modal ─────────────────────── -->
    <CMoonPrizeRevokeModal
      v-if="prizeRevokeModalOpen"
      @close="prizeRevokeModalOpen = false"
      @done="load"
    />
  </div>
</template>

<script setup>
import { cMoonPillStyle, isSafeCMoonColor, cMoonContrastRatio, contrast, relativeLuminance } from '~/utils/cmoonColor'
import { cMoonPalette } from '~/utils/cmoonPalette'
import { cmoonJoinEffectDescriptor } from '~/utils/cmoonJoinEffectDescriptor'
import { cMoonPrestigeAppearanceStyle, FALLBACK_COLORS, FALLBACK_ACCENT, FALLBACK_BLUR_PX, FALLBACK_OPACITY } from '~/utils/cmoonPrestigeAppearance'

const rs = useAdminResources()
const { play: playPreviewEffect, active: fxActive } = useFullscreenEffect()
const { open: openRewardModal, close: closeRewardModal } = useCMoonRewardModal()

const loading = ref(false)
const saving = ref(false)
const formError = ref('')
const cmoons = ref([])
const admins = ref([])
const ctoons = ref([])
const flagEnabled = ref(false)
const flagSaving = ref(false)
const cMoonEnabledAt = ref(null)
const optOutCooldownDays = ref(14)
const cooldownSaving = ref(false)
const cooldownError = ref('')
const enemyBattlesEnabled = ref(false)
const enemyBattlesFlagSaving = ref(false)
const battlePopupChancePercent = ref(3)
const battlePopupCooldownMinutes = ref(20)
const raidBattlePopupCooldownMinutes = ref(20)
const battlePopupSaving = ref(false)
const battlePopupError = ref('')
const spawnCapCount = ref(0)
const spawnCapWindowHours = ref(4)
const spawnCapSaving = ref(false)
const spawnCapError = ref('')
const raidBossDiscordChannelId = ref('')
const raidBossChannelSaving = ref(false)
const raidBossChannelError = ref('')
const raidJoinWindowSeconds = ref(60)
const raidJoinWindowSaving = ref(false)
const raidJoinWindowError = ref('')
const raidJoinWindowAutoStartEnabled = ref(true)
const raidJoinWindowAutoStartError = ref('')
const raidLastJoinerGraceSeconds = ref(5)
const raidLastJoinerGraceSaving = ref(false)
const raidLastJoinerGraceError = ref('')
const raidRejoinCooldownEnabled = ref(false)
const raidRejoinCooldownSeconds = ref(0)
const raidRejoinCooldownSaving = ref(false)
const raidRejoinCooldownError = ref('')
const raidAfkKickPenaltyEnabled = ref(false)
const raidAfkKickPenaltySeconds = ref(0)
const raidAfkKickPenaltySaving = ref(false)
const raidAfkKickPenaltyError = ref('')
const raidRoundTimeoutSeconds = ref(15)
const raidRoundTimeoutSaving = ref(false)
const raidRoundTimeoutError = ref('')
const raidAfkKickRounds = ref(4)
const raidAfkKickRoundsSaving = ref(false)
const raidAfkKickRoundsError = ref('')
// GlobalGameConfig.cMoonRaidCountdownStartSoundPath — ONE site-wide track, uploaded/cleared via
// its own dedicated endpoints (not cmoon-settings.post.js, which only handles plain toggle/number
// fields), same shape AdminCMoonEnemies.vue's own capture-music control already uses.
const raidCountdownSoundPath = ref('')
const raidCountdownSoundSaving = ref(false)
const raidCountdownSoundError = ref('')
const raidSoloRewardMultiplierPercent = ref(100)
const raidSoloRewardSaving = ref(false)
const raidSoloRewardError = ref('')
const enemyBattleDefaultHp = ref(5)
const defaultHpSaving = ref(false)
const defaultHpError = ref('')
const enemyBattleStartingStamina = ref(3)
const enemyBattleBlockCounterDamage = ref(1)
const staminaSaving = ref(false)
const staminaError = ref('')
const teamMilestoneEnabled = ref(false)
const teamMilestoneEnemiesInterval = ref(100)
const teamMilestonePointsInterval = ref(1000)
const rankUpAnnounceEnabled = ref(false)
const rankUpAnnounceMinSortOrder = ref(0)
const finalBossPingEnabled = ref(false)
const finalBossPingCooldownMinutes = ref(60)
const welcomePostEnabled = ref(false)
const weeklyRecapEnabled = ref(false)
const weeklyRecapDayOfWeek = ref(0)
const weeklyRecapHour = ref(9)
const weeklyRecapMinute = ref(0)
const seasonMvpRecapEnabled = ref(false)
const sharedBossDefeatAnnounceEnabled = ref(false)
const discordEventsSaving = ref(false)
const discordEventsError = ref('')
const DAY_OF_WEEK_OPTIONS = [
  { value: 0, label: 'Sunday' }, { value: 1, label: 'Monday' }, { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' }, { value: 4, label: 'Thursday' }, { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
]
const previewModalOpen = ref(false)
const balanceModalOpen = ref(false)
const recalcModalOpen = ref(false)
const hpCatchUpModalOpen = ref(false)
const backfillModalOpen = ref(false)
const awardModalOpen = ref(false)
const prizeRevokeModalOpen = ref(false)
// Populated from /api/admin/cmoon-join-effects — admin-authored alternative to the built-in
// effectType dropdown below (see Manage cMoon Join Effects for creating/editing these).
const customJoinEffects = ref([])
const specialAttacks = ref([])

function previewEffect(c) {
  const descriptor = cmoonJoinEffectDescriptor(c)
  if (descriptor) playPreviewEffect(descriptor)
}

// ── Preview rank up / affinity level up ──────────────────────────────────
// Mirrors the "Preview join flow" pattern in CMoonSelectModal.vue: no network request, no
// mutation — just feeds the exact same shared reveal modal real players see with data this page
// already has in memory, tagged unambiguously as a preview. `closeRewardModal()` first guards
// against a leftover open preview visually blending with a second one (or a real reveal that
// happens to fire in the same tab while a preview is still open).
function tierForRank(r) {
  return rankTiers.value.find(t => t.id === r.tierId) || null
}

function previewRankUp(c, r) {
  const tier = tierForRank(r)
  if (!tier) return
  const items = (tier.rewardCtoons || []).map(rc => ({ id: rc.ctoonId, imagePath: rc.assetPath, label: rc.name, variant: 'ctoon' }))
  const reveal = () => {
    closeRewardModal()
    openRewardModal({
      kind: 'rank',
      eyebrow: 'cMoon Rank — Promoted! (Preview)',
      title: tier.name,
      items,
      emptyText: 'This rank is a milestone — no cosmetic reward attached.',
      note: 'Preview only — nothing was added to any account.',
    })
  }
  const rankDescriptor = cmoonJoinEffectDescriptor(c)
  if (rankDescriptor) playPreviewEffect(rankDescriptor, { onComplete: reveal })
  else reveal()
}

function previewAffinityLevel(c, lvl) {
  const items = [
    ...(lvl.rewardAvatars || []).map(av => ({ id: `av-${av.id}`, imagePath: av.imagePath, label: av.label || 'Avatar', variant: 'avatar' })),
    ...(lvl.rewardBackground ? [{ id: `bg-${lvl.rewardBackground.id}`, imagePath: lvl.rewardBackground.imagePath, label: lvl.rewardBackground.label || 'Background', variant: 'background' }] : []),
  ]
  if (lvl.borderEffect) items.push({ id: 'border', imagePath: null, label: `cZone Border: ${lvl.borderEffect.name}`, variant: 'swatch', icon: '🔲' })
  if (lvl.glowEffect) items.push({ id: 'glow', imagePath: null, label: `cZone Glow: ${lvl.glowEffect.name}`, variant: 'swatch', icon: '✨' })
  const reveal = () => {
    closeRewardModal()
    openRewardModal({
      kind: 'affinity',
      eyebrow: `${c.name} Affinity — Rank Up! (Preview)`,
      title: lvl.name,
      items,
      emptyText: 'This rank is a milestone — no cosmetic reward attached.',
      note: 'Preview only — nothing was added to any account.',
    })
  }
  const affinityDescriptor = cmoonJoinEffectDescriptor(c)
  if (affinityDescriptor) playPreviewEffect(affinityDescriptor, { onComplete: reveal })
  else reveal()
}

// ── Members panel (per-cMoon, one open at a time) ───────────────────────
const membersOpenId = ref('')
const membersLoading = ref(false)
const members = ref([])
const memberSearch = ref('')
const memberSearchResults = ref([])
const memberActionBusy = ref(false)
const memberActionError = ref('')
let memberSearchTimer = null

async function loadMembers(cMoonId) {
  membersLoading.value = true
  try {
    const res = await $fetch(`/api/admin/cmoons/${cMoonId}/members`)
    members.value = res.members || []
  } catch (e) {
    memberActionError.value = e?.data?.statusMessage || 'Failed to load members'
    members.value = []
  } finally {
    membersLoading.value = false
  }
}

function toggleMembers(c) {
  if (membersOpenId.value === c.id) {
    membersOpenId.value = ''
    return
  }
  membersOpenId.value = c.id
  memberSearch.value = ''
  memberSearchResults.value = []
  memberActionError.value = ''
  loadMembers(c.id)
}

watch(memberSearch, (v) => {
  clearTimeout(memberSearchTimer)
  const q = String(v || '').trim()
  if (q.length < 3) { memberSearchResults.value = []; return }
  // Debounced search-as-you-type against a lightweight dedicated endpoint (not the full
  // Manage-Users user list) — see server/api/admin/users/search.get.js.
  memberSearchTimer = setTimeout(async () => {
    try {
      const res = await $fetch('/api/admin/users/search', { params: { q } })
      memberSearchResults.value = res.users || []
    } catch {
      memberSearchResults.value = []
    }
  }, 250)
})

async function addMember(c, u) {
  if (u.banned || u.cMoonId === c.id || memberActionBusy.value) return
  const confirmMsg = u.cMoonName
    ? `Move ${u.username} from ${u.cMoonName} into ${c.name}? This updates their Discord roles too.`
    : `Add ${u.username} to ${c.name}?`
  if (!confirm(confirmMsg)) return
  memberActionBusy.value = true
  memberActionError.value = ''
  try {
    const res = await $fetch(`/api/admin/users/${u.id}/update-cmoon`, { method: 'POST', body: { cMoonId: c.id } })
    if (res.discordRoleSynced === false) memberActionError.value = "Added, but Discord role sync didn't confirm — it may still land shortly, or check the bot's permissions."
    memberSearch.value = ''
    memberSearchResults.value = []
    await Promise.all([loadMembers(c.id), load()])
  } catch (e) {
    memberActionError.value = e?.data?.statusMessage || 'Failed to add member'
  } finally {
    memberActionBusy.value = false
  }
}

async function removeMember(c, m) {
  if (memberActionBusy.value) return
  if (!confirm(`Remove ${m.username} from ${c.name}?`)) return
  memberActionBusy.value = true
  memberActionError.value = ''
  try {
    const res = await $fetch(`/api/admin/users/${m.id}/update-cmoon`, { method: 'POST', body: { cMoonId: null } })
    if (res.discordRoleSynced === false) memberActionError.value = "Removed, but Discord role sync didn't confirm — it may still land shortly, or check the bot's permissions."
    await Promise.all([loadMembers(c.id), load()])
  } catch (e) {
    memberActionError.value = e?.data?.statusMessage || 'Failed to remove member'
  } finally {
    memberActionBusy.value = false
  }
}

const EFFECT_LABELS = {
  GLITCH: 'Glitch Effect',
  SLIME: 'Slime Effect',
  SLIME_FLOOD: 'Slime Flood Effect',
  SNAKE: 'Snake Effect',
  TEXT_CALLOUT: '"You With Us?" Text Effect',
  FROG: 'Frog Effect',
  FIREWORKS: 'Fireworks Effect',
}
function effectLabel(type) {
  return EFFECT_LABELS[type] || type
}

const editId = ref('')
const formOpen = ref(false)
const emptyForm = () => ({ name: '', color: '', pageBgColor: '', accentColor: '', textColor: '', cardBgColor: '', discordRoleId: '', discordChannelId: '', pageDescription: '', effectType: '', customJoinEffectId: '', specialAttackId: '', joinLocked: false, showOnNav: true, showButtonOnPages: false, allowOptOutJoin: true, isPrestigeCMoon: false, underAttack: false, captainIds: [], prizeCtoons: [] })
const form = reactive(emptyForm())
const prizeCtoonSearch = ref('')
const prizeCtoonQty = ref(1)

// ── Featured cToons (separate step — needs an existing cMoon row) ──────
const featuredCtoons = ref([]) // [{ ctoonId, name, assetPath }], in display order
const assignableCtoons = ref([]) // pool: cToons already display-assigned to this cMoon
const featuredCtoonsLoading = ref(false)
const featuredCtoonsSaving = ref(false)
const featuredCtoonsError = ref('')
const featuredCtoonSearch = ref('')

const featuredCtoonSuggestions = computed(() => {
  const v = String(featuredCtoonSearch.value || '').trim().toLowerCase()
  if (v.length < 3) return []
  const already = new Set(featuredCtoons.value.map(f => f.ctoonId))
  return assignableCtoons.value
    .filter(c => !already.has(c.id) && c.name?.toLowerCase().includes(v))
    .slice(0, 20)
})

async function loadFeaturedCtoons(cMoonId) {
  featuredCtoonsLoading.value = true
  featuredCtoonsError.value = ''
  try {
    const res = await $fetch(`/api/admin/cmoons/${cMoonId}/featured-ctoons`)
    featuredCtoons.value = res.featuredCtoons || []
    assignableCtoons.value = res.assignableCtoons || []
  } catch (e) {
    featuredCtoonsError.value = e?.data?.statusMessage || 'Failed to load featured cToons'
    featuredCtoons.value = []
    assignableCtoons.value = []
  } finally {
    featuredCtoonsLoading.value = false
  }
}

function addFeaturedCtoon(c) {
  if (featuredCtoons.value.length >= 12 || featuredCtoons.value.some(f => f.ctoonId === c.id)) return
  featuredCtoons.value.push({ ctoonId: c.id, name: c.name, assetPath: c.assetPath })
  featuredCtoonSearch.value = ''
}

function removeFeaturedCtoon(i) {
  featuredCtoons.value.splice(i, 1)
}

function moveFeaturedCtoon(i, delta) {
  const j = i + delta
  if (j < 0 || j >= featuredCtoons.value.length) return
  const list = featuredCtoons.value
  ;[list[i], list[j]] = [list[j], list[i]]
}

// ── Poll (separate step — needs an existing cMoon row) ──────────────────
// Two independent modes: STANDARD (admin types the options, as before) and NOMINATION (members
// submit the options themselves during a submission window, then vote during a voting window —
// see server/utils/cmoonPoll.js for how the four window timestamps resolve to a live phase).
const currentPollQuestion = ref('')
const currentPollNominations = ref([]) // [{id, label, nominationCount}] — NOMINATION mode only
const pollForm = reactive({
  mode: 'STANDARD',
  question: '',
  options: ['', ''],
  submissionOpensAt: '',
  submissionClosesAt: '',
  votingOpensAt: '',
  votingClosesAt: '',
})
const pollSaving = ref(false)
const pollError = ref('')

function addPollOption() {
  if (pollForm.options.length < 8) pollForm.options.push('')
}
function removePollOption(i) {
  if (pollForm.options.length > 2) pollForm.options.splice(i, 1)
}

// Mirrors AdminOgGtoonTournaments.vue's own toLocalInput — formats an ISO timestamp for a
// <input type="datetime-local"> in the browser's own time zone.
function toLocalInput(v) {
  if (!v) return ''
  const d = new Date(v)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

async function savePoll() {
  if (!editId.value || pollSaving.value) return
  pollSaving.value = true
  pollError.value = ''
  try {
    const body = pollForm.mode === 'NOMINATION'
      ? {
          question: pollForm.question,
          mode: 'NOMINATION',
          submissionOpensAt: pollForm.submissionOpensAt ? new Date(pollForm.submissionOpensAt).toISOString() : '',
          submissionClosesAt: pollForm.submissionClosesAt ? new Date(pollForm.submissionClosesAt).toISOString() : '',
          votingOpensAt: pollForm.votingOpensAt ? new Date(pollForm.votingOpensAt).toISOString() : '',
          votingClosesAt: pollForm.votingClosesAt ? new Date(pollForm.votingClosesAt).toISOString() : '',
        }
      : { question: pollForm.question, mode: 'STANDARD', options: pollForm.options }
    const res = await $fetch(`/api/admin/cmoons/${editId.value}/poll`, { method: 'PUT', body })
    currentPollQuestion.value = res.poll?.question || ''
    currentPollNominations.value = []
  } catch (e) {
    pollError.value = e?.data?.statusMessage || 'Failed to save poll'
  } finally {
    pollSaving.value = false
  }
}

async function deletePoll() {
  if (!editId.value || pollSaving.value) return
  if (!confirm('Remove the active poll and all its votes/nominations?')) return
  pollSaving.value = true
  pollError.value = ''
  try {
    await $fetch(`/api/admin/cmoons/${editId.value}/poll`, { method: 'DELETE' })
    currentPollQuestion.value = ''
    currentPollNominations.value = []
    Object.assign(pollForm, { mode: 'STANDARD', question: '', options: ['', ''], submissionOpensAt: '', submissionClosesAt: '', votingOpensAt: '', votingClosesAt: '' })
  } catch (e) {
    pollError.value = e?.data?.statusMessage || 'Failed to remove poll'
  } finally {
    pollSaving.value = false
  }
}

async function deletePollNomination(optionId) {
  if (!editId.value || pollSaving.value) return
  if (!confirm('Remove this nomination?')) return
  pollSaving.value = true
  pollError.value = ''
  try {
    await $fetch(`/api/admin/cmoons/${editId.value}/poll-options/${optionId}`, { method: 'DELETE' })
    currentPollNominations.value = currentPollNominations.value.filter(o => o.id !== optionId)
  } catch (e) {
    pollError.value = e?.data?.statusMessage || 'Failed to remove nomination'
  } finally {
    pollSaving.value = false
  }
}

async function saveFeaturedCtoons() {
  if (!editId.value || featuredCtoonsSaving.value) return
  featuredCtoonsSaving.value = true
  featuredCtoonsError.value = ''
  try {
    await $fetch(`/api/admin/cmoons/${editId.value}/featured-ctoons`, {
      method: 'PUT',
      body: { ctoonIds: featuredCtoons.value.map(f => f.ctoonId) },
    })
  } catch (e) {
    featuredCtoonsError.value = e?.data?.statusMessage || 'Failed to save featured cToons'
  } finally {
    featuredCtoonsSaving.value = false
  }
}

// Starter-graphic upload state. Kept separate from `form` — the image is a separate multipart
// request (POST/DELETE .../[id]/image), sent only after the name/color/etc save succeeds.
const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const selectedImageFile = ref(null)
const imagePreviewUrl = ref('')
const currentImagePath = ref('')
const imageError = ref('')
const imageBusyId = ref('')

function onImageFileChange(e) {
  const file = e.target.files?.[0] || null
  e.target.value = ''
  imageError.value = ''
  if (!file) return
  if (!IMAGE_MIME_TYPES.includes(file.type)) {
    imageError.value = 'Only PNG, JPEG, GIF, or WebP images are allowed'
    return
  }
  if (file.size > IMAGE_MAX_BYTES) {
    imageError.value = 'Image must be 5MB or smaller'
    return
  }
  if (imagePreviewUrl.value) rs.revokeObjectUrl(imagePreviewUrl.value)
  selectedImageFile.value = file
  imagePreviewUrl.value = rs.objectUrl(file)
}

async function uploadImageIfNeeded(id) {
  if (!selectedImageFile.value) return
  const fd = new FormData()
  fd.append('image', selectedImageFile.value)
  await $fetch(`/api/admin/cmoons/${id}/image`, { method: 'POST', body: fd })
}

async function removeImage(c) {
  imageBusyId.value = c.id
  try {
    await $fetch(`/api/admin/cmoons/${c.id}/image`, { method: 'DELETE' })
    await load()
  } catch (e) {
    alert(e?.data?.statusMessage || 'Failed to remove graphic')
  } finally {
    imageBusyId.value = ''
  }
}

// ── cMoon page image (separate step — needs an existing cMoon row) ─────
const pageBannerImageFile = ref(null)
const pageBannerImagePreview = ref('')
const pageBannerImageUploading = ref(false)
const pageBannerImageError = ref('')
const currentPageBannerImagePath = ref('')

// ── cToon modal banner (separate step — needs an existing cMoon row) ───
const buttonImageFile = ref(null)
const buttonImagePreview = ref('')
const buttonImageUploading = ref(false)
const buttonImageError = ref('')
const currentButtonImagePath = ref('')

// ── cZone avatar (separate step — needs an existing cMoon row) ─────────
const avatarImageFile = ref(null)
const avatarImagePreview = ref('')
const avatarImageUploading = ref(false)
const avatarImageError = ref('')
const currentAvatarPath = ref('')

const palettePreview = computed(() => isValidColor(form.color) ? cMoonPalette({
  color: form.color,
  pageBgColor: form.pageBgColor,
  accentColor: form.accentColor,
  textColor: form.textColor,
  cardBgColor: form.cardBgColor,
}) : null)

// A manual override can defeat the auto-derivation's guaranteed contrast (see
// utils/cmoonPalette.js's header comment — an override always wins outright). This never blocks
// saving, same as the single-color badge-contrast check above; it just tells the admin before
// they ship an unreadable combination.
const paletteContrastWarning = computed(() => {
  const p = palettePreview.value
  if (!p) return ''
  const bgRatio = contrast(relativeLuminance(p.text), relativeLuminance(p.bg))
  const tileRatio = contrast(relativeLuminance(p.text), relativeLuminance(p.tileBg))
  const worst = Math.min(bgRatio, tileRatio)
  if (worst >= 4.5) return ''
  const where = bgRatio < tileRatio ? 'the page background' : 'card backgrounds'
  return `Text contrast against ${where} is only ${worst.toFixed(1)}:1 — below the 4.5:1 minimum. This can still be saved, but may be hard to read.`
})

// Two-way bridges to <input type="color"> for the per-role overrides, matching `colorPicker`
// above. Shows the currently-in-effect (auto-derived or overridden) value so an admin who hasn't
// set an override yet can still open the picker from a sensible starting point rather than black.
function overridePicker(key, autoKey) {
  return computed({
    get: () => (isValidColor(form[key]) ? form[key] : (palettePreview.value ? palettePreview.value[autoKey] : '#ffffff')),
    set: (v) => { form[key] = v },
  })
}
const pageBgColorPicker = overridePicker('pageBgColor', 'bg')
const accentColorPicker = overridePicker('accentColor', 'banner')
const textColorPicker = overridePicker('textColor', 'text')
const cardBgColorPicker = overridePicker('cardBgColor', 'tileBg')

function handlePageBannerImageFile(e) {
  const file = e.target.files?.[0] || null
  pageBannerImageFile.value = file
  pageBannerImageError.value = ''
  if (pageBannerImagePreview.value) URL.revokeObjectURL(pageBannerImagePreview.value)
  pageBannerImagePreview.value = file ? URL.createObjectURL(file) : ''
}

async function uploadPageBannerImage() {
  if (!editId.value || !pageBannerImageFile.value || pageBannerImageUploading.value) return
  pageBannerImageUploading.value = true
  pageBannerImageError.value = ''
  try {
    const body = new FormData()
    body.append('image', pageBannerImageFile.value)
    const res = await $fetch(`/api/admin/cmoons/${editId.value}/page-banner-image`, { method: 'POST', body })
    currentPageBannerImagePath.value = res.pageBannerImagePath
    pageBannerImageFile.value = null
    if (pageBannerImagePreview.value) URL.revokeObjectURL(pageBannerImagePreview.value)
    pageBannerImagePreview.value = ''
    await load()
  } catch (e) {
    pageBannerImageError.value = e?.data?.statusMessage || 'Upload failed'
  } finally {
    pageBannerImageUploading.value = false
  }
}

function handleButtonImageFile(e) {
  const file = e.target.files?.[0] || null
  buttonImageFile.value = file
  buttonImageError.value = ''
  if (buttonImagePreview.value) URL.revokeObjectURL(buttonImagePreview.value)
  buttonImagePreview.value = file ? URL.createObjectURL(file) : ''
}

async function uploadButtonImage() {
  if (!editId.value || !buttonImageFile.value || buttonImageUploading.value) return
  buttonImageUploading.value = true
  buttonImageError.value = ''
  try {
    const body = new FormData()
    body.append('image', buttonImageFile.value)
    const res = await $fetch(`/api/admin/cmoons/${editId.value}/button-image`, { method: 'POST', body })
    currentButtonImagePath.value = res.buttonImagePath
    buttonImageFile.value = null
    if (buttonImagePreview.value) URL.revokeObjectURL(buttonImagePreview.value)
    buttonImagePreview.value = ''
    await load()
  } catch (e) {
    buttonImageError.value = e?.data?.statusMessage || 'Upload failed'
  } finally {
    buttonImageUploading.value = false
  }
}

function handleAvatarImageFile(e) {
  const file = e.target.files?.[0] || null
  avatarImageFile.value = file
  avatarImageError.value = ''
  if (avatarImagePreview.value) URL.revokeObjectURL(avatarImagePreview.value)
  avatarImagePreview.value = file ? URL.createObjectURL(file) : ''
}

async function uploadAvatarImage() {
  if (!editId.value || !avatarImageFile.value || avatarImageUploading.value) return
  avatarImageUploading.value = true
  avatarImageError.value = ''
  try {
    const body = new FormData()
    body.append('image', avatarImageFile.value)
    const res = await $fetch(`/api/admin/cmoons/${editId.value}/avatar-image`, { method: 'POST', body })
    currentAvatarPath.value = res.avatarPath
    avatarImageFile.value = null
    if (avatarImagePreview.value) URL.revokeObjectURL(avatarImagePreview.value)
    avatarImagePreview.value = ''
    await load()
  } catch (e) {
    avatarImageError.value = e?.data?.statusMessage || 'Upload failed'
  } finally {
    avatarImageUploading.value = false
  }
}

async function removeAvatarImage() {
  if (!editId.value || avatarImageUploading.value) return
  avatarImageUploading.value = true
  avatarImageError.value = ''
  try {
    await $fetch(`/api/admin/cmoons/${editId.value}/avatar-image`, { method: 'DELETE' })
    currentAvatarPath.value = ''
    await load()
  } catch (e) {
    avatarImageError.value = e?.data?.statusMessage || 'Failed to remove avatar'
  } finally {
    avatarImageUploading.value = false
  }
}

// Share the validation/contrast helpers with the player-facing badges so the admin
// preview here matches exactly what renders on leaderboards and cZones.
function isValidColor(c) { return isSafeCMoonColor(c) }
function safeColor(c) { return isValidColor(c) ? c : '#cccccc' }

const colorContrast = computed(() => cMoonContrastRatio(form.color))

// Two-way bridge to <input type="color">, which only ever holds a valid lowercase hex.
const colorPicker = computed({
  get: () => (isValidColor(form.color) ? form.color : '#3366ff'),
  set: (v) => { form.color = v },
})

function formatDate(d) {
  if (!d) return ''
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(dt)
}

// cMoonScoringLastRunDate is a Chicago-local "YYYY-MM-DD" calendar date (see
// server/cron/cmoon-daily-score.js), not a UTC instant — parse it as a literal date via
// Date.UTC/timeZone:'UTC' so a browser west of UTC doesn't render it as the day before.
function formatRunDate(d) {
  if (!d) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d)
  if (!m) return ''
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (Number.isNaN(dt.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(dt)
}

const chicagoTodayISO = computed(() => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  } catch {
    return null
  }
})

// Amber warning once the once-daily job has gone more than a full day without running — one
// missed day (e.g. still waiting for today's configured run time) is normal, not a warning sign.
const scoringJobStale = computed(() => {
  if (!scoring.scoringLastRunDate) return true
  if (!chicagoTodayISO.value) return false
  const last = new Date(`${scoring.scoringLastRunDate}T00:00:00Z`)
  const today = new Date(`${chicagoTodayISO.value}T00:00:00Z`)
  if (Number.isNaN(last.getTime()) || Number.isNaN(today.getTime())) return false
  return Math.round((today - last) / 86400000) > 1
})

// The live daily-task cron ticks every 30 minutes — a heartbeat older than 45 minutes (30 plus a
// generous buffer for a slow tick) means it's very likely stopped running, not just "no one
// completed a task yet". Keep this comfortably above the actual tick interval (server/cron/
// sync-guild-members.js) or every normal cycle falsely trips the warning.
const dailyTaskCronStale = computed(() => {
  if (!scoring.dailyTaskCronLastRanAt) return true
  const last = new Date(scoring.dailyTaskCronLastRanAt)
  if (Number.isNaN(last.getTime())) return false
  return (Date.now() - last.getTime()) > 45 * 60 * 1000
})

function filteredCtoons(input) {
  const v = String(input || '').trim().toLowerCase()
  if (v.length < 3) return []
  return ctoons.value.filter(c => c.name?.toLowerCase().includes(v)).slice(0, 20)
}

function nameForCtoon(id) {
  return ctoons.value.find(c => c.id === id)?.name || id
}

function toggleCaptain(id) {
  const i = form.captainIds.indexOf(id)
  if (i >= 0) form.captainIds.splice(i, 1)
  else form.captainIds.push(id)
}

const ctoonSuggestions = computed(() => filteredCtoons(prizeCtoonSearch.value))

function selectCtoon(c) {
  prizeCtoonSearch.value = c.name
  addPrizeCtoon(c)
}

function addPrizeCtoon(preselected) {
  // Tolerate case and stray whitespace, and accept a lone suggestion — mobile
  // keyboards autocapitalize, which used to make the exact match impossible to hit.
  const typed = String(prizeCtoonSearch.value || '').trim().toLowerCase()
  const match = preselected
    || ctoons.value.find(c => c.name?.trim().toLowerCase() === typed)
    || (ctoonSuggestions.value.length === 1 ? ctoonSuggestions.value[0] : null)
  if (!match) {
    formError.value = 'Select a valid cToon from the suggestions below.'
    return
  }
  if (form.prizeCtoons.find(p => p.ctoonId === match.id)) {
    formError.value = `${match.name} is already a prize for this cMoon.`
    prizeCtoonSearch.value = ''
    return
  }
  formError.value = ''
  const qty = Math.floor(Number(prizeCtoonQty.value))
  form.prizeCtoons.push({ ctoonId: match.id, quantity: Math.min(100, Math.max(1, Number.isFinite(qty) ? qty : 1)) })
  prizeCtoonSearch.value = ''
  prizeCtoonQty.value = 1
}

function openCreateModal() {
  resetForm()
  formOpen.value = true
}

function startEdit(c) {
  editId.value = c.id
  Object.assign(form, {
    name: c.name,
    color: c.color,
    pageBgColor: c.pageBgColor || '',
    accentColor: c.accentColor || '',
    textColor: c.textColor || '',
    cardBgColor: c.cardBgColor || '',
    discordRoleId: c.discordRoleId || '',
    discordChannelId: c.discordChannelId || '',
    pageDescription: c.pageDescription || '',
    effectType: c.effectType || '',
    customJoinEffectId: c.customJoinEffectId || '',
    specialAttackId: c.specialAttackId || '',
    joinLocked: !!c.joinLocked,
    showOnNav: c.showOnNav !== false,
    isPrestigeCMoon: !!c.isPrestigeCMoon,
    underAttack: !!c.underAttack,
    showButtonOnPages: !!c.showButtonOnPages,
    allowOptOutJoin: c.allowOptOutJoin !== false,
    captainIds: c.captains.map(cap => cap.userId),
    prizeCtoons: c.prizeCtoons.map(p => ({ ctoonId: p.ctoonId, quantity: p.quantity })),
  })
  currentPageBannerImagePath.value = c.pageBannerImagePath || ''
  pageBannerImageFile.value = null
  if (pageBannerImagePreview.value) URL.revokeObjectURL(pageBannerImagePreview.value)
  pageBannerImagePreview.value = ''
  pageBannerImageError.value = ''
  currentButtonImagePath.value = c.buttonImagePath || ''
  buttonImageFile.value = null
  if (buttonImagePreview.value) URL.revokeObjectURL(buttonImagePreview.value)
  buttonImagePreview.value = ''
  buttonImageError.value = ''
  currentAvatarPath.value = c.avatarPath || ''
  avatarImageFile.value = null
  if (avatarImagePreview.value) URL.revokeObjectURL(avatarImagePreview.value)
  avatarImagePreview.value = ''
  avatarImageError.value = ''
  formError.value = ''
  clearImageSelection()
  currentImagePath.value = c.imagePath || ''
  featuredCtoonSearch.value = ''
  loadFeaturedCtoons(c.id)
  currentPollQuestion.value = c.poll?.question || ''
  if (c.poll?.mode === 'NOMINATION') {
    currentPollNominations.value = [...c.poll.options]
    Object.assign(pollForm, {
      mode: 'NOMINATION',
      question: c.poll.question,
      options: ['', ''],
      submissionOpensAt: toLocalInput(c.poll.submissionOpensAt),
      submissionClosesAt: toLocalInput(c.poll.submissionClosesAt),
      votingOpensAt: toLocalInput(c.poll.votingOpensAt),
      votingClosesAt: toLocalInput(c.poll.votingClosesAt),
    })
  } else {
    currentPollNominations.value = []
    Object.assign(pollForm, {
      mode: 'STANDARD',
      question: c.poll?.question || '',
      options: c.poll ? [...c.poll.options] : ['', ''],
      submissionOpensAt: '', submissionClosesAt: '', votingOpensAt: '', votingClosesAt: '',
    })
  }
  pollError.value = ''
  formOpen.value = true
}

function clearImageSelection() {
  if (imagePreviewUrl.value) rs.revokeObjectUrl(imagePreviewUrl.value)
  selectedImageFile.value = null
  imagePreviewUrl.value = ''
  imageError.value = ''
}

function resetForm() {
  Object.assign(form, emptyForm())
  editId.value = ''
  formError.value = ''
  clearImageSelection()
  currentImagePath.value = ''
  currentPageBannerImagePath.value = ''
  pageBannerImageFile.value = null
  if (pageBannerImagePreview.value) URL.revokeObjectURL(pageBannerImagePreview.value)
  pageBannerImagePreview.value = ''
  pageBannerImageError.value = ''
  currentButtonImagePath.value = ''
  buttonImageFile.value = null
  if (buttonImagePreview.value) URL.revokeObjectURL(buttonImagePreview.value)
  buttonImagePreview.value = ''
  buttonImageError.value = ''
  currentAvatarPath.value = ''
  avatarImageFile.value = null
  if (avatarImagePreview.value) URL.revokeObjectURL(avatarImagePreview.value)
  avatarImagePreview.value = ''
  avatarImageError.value = ''
  featuredCtoons.value = []
  assignableCtoons.value = []
  featuredCtoonSearch.value = ''
  featuredCtoonsError.value = ''
  currentPollQuestion.value = ''
  currentPollNominations.value = []
  Object.assign(pollForm, { mode: 'STANDARD', question: '', options: ['', ''], submissionOpensAt: '', submissionClosesAt: '', votingOpensAt: '', votingClosesAt: '' })
  pollError.value = ''
}

function closeModal() {
  resetForm()
  formOpen.value = false
}

// Ranks: one shared edit-form object, scoped to whichever cMoon it's open for
// (rankCMoon), mirroring the single-form-at-a-time pattern used for cMoons above.
const emptyRankForm = () => ({ id: '', name: '', sortOrder: 0, discordRoleId: '', tierId: null })
const rankForm = reactive(emptyRankForm())
const rankCMoon = ref(null)
const rankModalOpen = ref(false)
const rankFormError = ref('')
const rankSaving = ref(false)

function resetRankForm() {
  Object.assign(rankForm, emptyRankForm())
  rankCMoon.value = null
  rankFormError.value = ''
}

function closeRankModal() {
  resetRankForm()
  rankModalOpen.value = false
}

function startAddRank(c) {
  resetRankForm()
  rankCMoon.value = c
  rankForm.sortOrder = (c.ranks.reduce((max, r) => Math.max(max, r.sortOrder), -1)) + 1
  rankModalOpen.value = true
}

function startEditRank(c, r) {
  resetRankForm()
  rankCMoon.value = c
  Object.assign(rankForm, { id: r.id, name: r.name, sortOrder: r.sortOrder, discordRoleId: r.discordRoleId || '', tierId: r.tierId || null })
  rankFormError.value = ''
  rankModalOpen.value = true
}

async function saveRank(c) {
  if (!c) return
  if (!rankForm.name.trim()) { rankFormError.value = 'Name is required'; return }
  rankFormError.value = ''
  rankSaving.value = true
  try {
    const body = { name: rankForm.name.trim(), sortOrder: rankForm.sortOrder, discordRoleId: rankForm.discordRoleId.trim() }
    if (!rankForm.id) {
      await $fetch(`/api/admin/cmoons/${c.id}/ranks`, { method: 'POST', body })
    } else {
      await $fetch(`/api/admin/cmoons/${c.id}/ranks/${rankForm.id}`, { method: 'PUT', body })
    }
    closeRankModal()
    await load()
  } catch (e) {
    rankFormError.value = e?.data?.statusMessage || 'Save failed'
  } finally {
    rankSaving.value = false
  }
}

async function removeRank(c, r) {
  if (!confirm(`Delete rank "${r.name}"?`)) return
  try {
    await $fetch(`/api/admin/cmoons/${c.id}/ranks/${r.id}`, { method: 'DELETE' })
    await load()
  } catch (e) {
    alert(e?.data?.statusMessage || 'Delete failed')
  }
}

// Rank Ladder: the universal, shared-across-every-cMoon rank tiers (see
// prisma/schema.prisma's CMoonRankTier and server/utils/cmoonRankTiers.js). Reuses the same
// pre-loaded `ctoons` catalog + filteredCtoons() pattern the prize-cToon picker above uses,
// rather than a per-keystroke server search.
const rankTiers = ref([])
const rankTiersLoading = ref(false)
const rankTiersError = ref('')

async function loadRankTiers() {
  rankTiersLoading.value = true
  rankTiersError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-rank-tiers')
    rankTiers.value = res.tiers || []
  } catch (e) {
    rankTiersError.value = e?.data?.statusMessage || 'Failed to load rank ladder'
  } finally {
    rankTiersLoading.value = false
  }
}

// Player rank override: search + lookup + set (mirrors AdminDailyStreak.vue's own "Player
// streak" section — debounced/abortable search + per-request-token detail pattern).
const rankPlayerQuery = ref('')
const rankPlayerResults = ref([])
const rankPlayerSearching = ref(false)
const rankPlayerDropdownOpen = ref(false)

let rankPlayerSearchTimer = null
let rankPlayerSearchAbort = null
let rankPlayerSearchToken = 0
let suppressNextRankPlayerQuerySearch = false

watch(rankPlayerQuery, (q) => {
  if (suppressNextRankPlayerQuerySearch) {
    suppressNextRankPlayerQuerySearch = false
    return
  }
  const trimmed = q.trim()
  if (rankPlayerSearchTimer) clearTimeout(rankPlayerSearchTimer)
  if (trimmed.length < 3) {
    rankPlayerResults.value = []
    rankPlayerSearching.value = false
    if (rankPlayerSearchAbort) rankPlayerSearchAbort.abort()
    return
  }
  rankPlayerSearching.value = true
  rankPlayerSearchTimer = setTimeout(() => runRankPlayerSearch(trimmed), 250)
})

async function runRankPlayerSearch(q) {
  if (rankPlayerSearchAbort) rankPlayerSearchAbort.abort()
  const abort = new AbortController()
  rankPlayerSearchAbort = abort
  const token = ++rankPlayerSearchToken
  try {
    const res = await $fetch('/api/admin/users/search', { params: { q }, signal: abort.signal })
    if (token !== rankPlayerSearchToken) return
    rankPlayerResults.value = res?.users || []
  } catch (e) {
    if (token !== rankPlayerSearchToken) return
    rankPlayerResults.value = []
  } finally {
    if (token === rankPlayerSearchToken) rankPlayerSearching.value = false
  }
}

const rankPlayerDetail = ref(null)
const rankPlayerDetailLoading = ref(false)
const rankPlayerTargetRankId = ref('')
const rankPlayerSetting = ref(false)
const rankPlayerSetError = ref('')
const rankPlayerSetSuccess = ref('')
let rankPlayerDetailToken = 0

async function pickRankPlayer(u) {
  rankPlayerDropdownOpen.value = false
  rankPlayerResults.value = []
  suppressNextRankPlayerQuerySearch = true
  rankPlayerQuery.value = u.username
  rankPlayerSetError.value = ''
  rankPlayerSetSuccess.value = ''
  rankPlayerDetail.value = null
  rankPlayerDetailLoading.value = true
  const token = ++rankPlayerDetailToken
  try {
    const res = await $fetch('/api/admin/cmoon-rank-player', { params: { userId: u.id } })
    if (token === rankPlayerDetailToken) {
      rankPlayerDetail.value = res
      rankPlayerTargetRankId.value = res?.currentCMoonRank?.id || ''
    }
  } catch (e) {
    if (token === rankPlayerDetailToken) rankPlayerSetError.value = e?.data?.statusMessage || 'Failed to load player rank'
  } finally {
    if (token === rankPlayerDetailToken) rankPlayerDetailLoading.value = false
  }
}

async function submitSetRankPlayer() {
  if (!rankPlayerDetail.value?.cMoon) return
  rankPlayerSetting.value = true
  rankPlayerSetError.value = ''
  rankPlayerSetSuccess.value = ''
  const token = rankPlayerDetailToken
  const userId = rankPlayerDetail.value.id
  try {
    const res = await $fetch('/api/admin/cmoon-rank-player', {
      method: 'POST',
      body: { userId, rankId: rankPlayerTargetRankId.value || null },
    })
    if (token !== rankPlayerDetailToken) return
    rankPlayerDetail.value = { ...rankPlayerDetail.value, currentCMoonRank: res.currentCMoonRank }
    rankPlayerSetSuccess.value = `Rank set to ${res.currentCMoonRank?.name || 'None'}.`
  } catch (e) {
    if (token !== rankPlayerDetailToken) return
    rankPlayerSetError.value = e?.data?.statusMessage || 'Failed to set rank'
  } finally {
    rankPlayerSetting.value = false
  }
}

// ── cMoon Prestige ladder ("Prestige 1 needs N points", etc.) — see this component's own
// template comment and server/utils/cmoonPrestige.js. Simple inline add/edit rows rather than a
// separate modal (only 3 fields): prestigeLevelForm.id is '' when no row is being edited/added,
// 'new' while the add-row is open, or an existing level's own id while editing it in place.
const prestigeEnabled = ref(false)
const prestigeFlagSaving = ref(false)
const prestigeLevels = ref([])
const prestigeLevelsLoading = ref(false)
const prestigeLevelsError = ref('')
const emptyPrestigeLevelForm = () => ({ id: '', level: 1, pointThreshold: 0, title: '' })
const prestigeLevelForm = reactive(emptyPrestigeLevelForm())
const prestigeLevelSaving = ref(false)

async function loadPrestigeLevels() {
  prestigeLevelsLoading.value = true
  prestigeLevelsError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-prestige-levels')
    prestigeLevels.value = res.levels || []
  } catch (e) {
    prestigeLevelsError.value = e?.data?.statusMessage || 'Failed to load prestige levels'
  } finally {
    prestigeLevelsLoading.value = false
  }
}

async function togglePrestigeFlag() {
  const next = prestigeEnabled.value
  prestigeFlagSaving.value = true
  try {
    await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonPrestigeEnabled: next } })
  } catch (e) {
    prestigeEnabled.value = !next
    prestigeLevelsError.value = e?.data?.statusMessage || 'Failed to update cMoon Prestige'
  } finally {
    prestigeFlagSaving.value = false
  }
}

// ── Prestige cMoon appearance — the site-wide "epic" gradient ring/badge every isPrestigeCMoon
// cMoon gets (see GlobalGameConfig.cMoonPrestigeGradientColors's own schema comment and
// resolveCMoonPrestigeAppearance in server/utils/cmoon.js). Populated from the already-resolved
// (defaults-applied) GET /api/admin/cmoons response in load() below, so this form always starts
// from concrete values a fresh install can just save unchanged.
const emptyPrestigeAppearanceForm = () => ({
  gradientColors: [...FALLBACK_COLORS],
  accentColor: FALLBACK_ACCENT,
  glowBlurPx: FALLBACK_BLUR_PX,
  glowOpacity: FALLBACK_OPACITY,
})
const prestigeAppearanceForm = reactive(emptyPrestigeAppearanceForm())
const prestigeAppearanceSaving = ref(false)
const prestigeAppearanceError = ref('')
const prestigeAppearanceSaved = ref(false)
// Live preview — the SAME util CMoonNav.vue/CMoonPage.vue use to turn an appearance object into
// CSS vars, fed the form's current (possibly unsaved) values rather than the last-saved ones.
const prestigeAppearancePreviewStyle = computed(() => cMoonPrestigeAppearanceStyle(prestigeAppearanceForm))

function setPrestigeAppearanceForm(appearance) {
  Object.assign(prestigeAppearanceForm, {
    gradientColors: Array.isArray(appearance?.gradientColors) && appearance.gradientColors.length ? [...appearance.gradientColors] : [...FALLBACK_COLORS],
    accentColor: appearance?.accentColor || FALLBACK_ACCENT,
    glowBlurPx: Number.isFinite(appearance?.glowBlurPx) ? appearance.glowBlurPx : FALLBACK_BLUR_PX,
    glowOpacity: Number.isFinite(appearance?.glowOpacity) ? appearance.glowOpacity : FALLBACK_OPACITY,
  })
}

function addPrestigeGradientColor() {
  if (prestigeAppearanceForm.gradientColors.length >= 6) return
  prestigeAppearanceForm.gradientColors.push('#ffffff')
}

function removePrestigeGradientColor(i) {
  if (prestigeAppearanceForm.gradientColors.length <= 2) return
  prestigeAppearanceForm.gradientColors.splice(i, 1)
}

// Resets the FORM only (matching how every other field on this page works) — nothing is saved
// until "Save Appearance" is clicked afterward.
function resetPrestigeAppearanceToDefault() {
  setPrestigeAppearanceForm(null)
  prestigeAppearanceSaved.value = false
}

async function savePrestigeAppearance() {
  prestigeAppearanceSaving.value = true
  prestigeAppearanceError.value = ''
  prestigeAppearanceSaved.value = false
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: {
        cMoonPrestigeGradientColors: prestigeAppearanceForm.gradientColors,
        cMoonPrestigeAccentColor: prestigeAppearanceForm.accentColor,
        cMoonPrestigeGlowBlurPx: prestigeAppearanceForm.glowBlurPx,
        cMoonPrestigeGlowOpacity: prestigeAppearanceForm.glowOpacity,
      },
    })
    setPrestigeAppearanceForm(res.cMoonPrestigeAppearance)
    prestigeAppearanceSaved.value = true
  } catch (e) {
    prestigeAppearanceError.value = e?.data?.statusMessage || 'Failed to save prestige appearance'
  } finally {
    prestigeAppearanceSaving.value = false
  }
}

// ── "Display captains with their cMoon rather than prestige" — see
// GlobalGameConfig.cMoonCaptainDisplayHomeTeamEnabled's own schema comment and
// resolveCaptainDisplayCMoonId in server/utils/cmoon.js.
const captainDisplayHomeTeamEnabled = ref(true)
const captainDisplayHomeTeamSaving = ref(false)
const captainDisplayHomeTeamError = ref('')
async function toggleCaptainDisplayHomeTeam() {
  const next = captainDisplayHomeTeamEnabled.value
  captainDisplayHomeTeamSaving.value = true
  captainDisplayHomeTeamError.value = ''
  try {
    await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonCaptainDisplayHomeTeamEnabled: next } })
  } catch (e) {
    captainDisplayHomeTeamEnabled.value = !next
    captainDisplayHomeTeamError.value = e?.data?.statusMessage || 'Failed to update captain display setting'
  } finally {
    captainDisplayHomeTeamSaving.value = false
  }
}

function startAddPrestigeLevel() {
  const nextLevel = prestigeLevels.value.length
    ? Math.max(...prestigeLevels.value.map(l => l.level)) + 1
    : 1
  Object.assign(prestigeLevelForm, emptyPrestigeLevelForm(), { id: 'new', level: nextLevel })
}
function startEditPrestigeLevel(l) {
  Object.assign(prestigeLevelForm, { id: l.id, level: l.level, pointThreshold: l.pointThreshold, title: l.title || '' })
}
function cancelPrestigeLevelForm() {
  Object.assign(prestigeLevelForm, emptyPrestigeLevelForm())
}
async function savePrestigeLevelForm() {
  prestigeLevelSaving.value = true
  prestigeLevelsError.value = ''
  try {
    const body = { level: prestigeLevelForm.level, pointThreshold: prestigeLevelForm.pointThreshold, title: prestigeLevelForm.title }
    if (prestigeLevelForm.id === 'new') {
      await $fetch('/api/admin/cmoon-prestige-levels', { method: 'POST', body })
    } else {
      await $fetch(`/api/admin/cmoon-prestige-levels/${prestigeLevelForm.id}`, { method: 'PUT', body })
    }
    cancelPrestigeLevelForm()
    await loadPrestigeLevels()
  } catch (e) {
    prestigeLevelsError.value = e?.data?.statusMessage || 'Failed to save prestige level'
  } finally {
    prestigeLevelSaving.value = false
  }
}
async function removePrestigeLevel(l) {
  if (!confirm(`Delete Prestige ${l.level}? Players who already reached it keep their level — this only affects whether anyone can reach it in the future.`)) return
  prestigeLevelsError.value = ''
  try {
    await $fetch(`/api/admin/cmoon-prestige-levels/${l.id}`, { method: 'DELETE' })
    await loadPrestigeLevels()
  } catch (e) {
    prestigeLevelsError.value = e?.data?.statusMessage || 'Failed to delete prestige level'
  }
}

// The SECOND, prestige-exclusive rank ladder — see CMoonPrestigeRankTier's own schema comment
// and server/utils/cmoonPrestigeRankTiers.js. Reuses ctoons/backgrounds/avatarsCatalog already
// loaded above for the universal ladder's own reward pickers; only packs needs a catalog of its
// own here (loaded in load() below).
const prestigeRankPacksCatalog = ref([])
const prestigeRankTiers = ref([])
const prestigeRankTiersLoading = ref(false)
const prestigeRankTiersError = ref('')
const emptyPrestigeRankOption = () => ({
  _key: `new-${Date.now()}-${Math.random()}`, label: '', points: null, ctoons: [], avatars: [], backgrounds: [], packs: [],
})
const emptyPrestigeRankTierForm = () => ({
  id: '', name: '', sortOrder: 0, pointThreshold: 0, options: [emptyPrestigeRankOption()],
})
const prestigeRankTierForm = reactive(emptyPrestigeRankTierForm())
const prestigeRankTierSaving = ref(false)

function prestigeOptionSummary(opt) {
  const parts = []
  if (opt.ctoons?.length) parts.push(opt.ctoons.map(c => `${c.name} ×${c.quantity}`).join(', '))
  if (opt.avatars?.length) parts.push(opt.avatars.map(a => a.label).join(', '))
  if (opt.backgrounds?.length) parts.push(opt.backgrounds.map(b => b.label).join(', '))
  if (opt.packs?.length) parts.push(opt.packs.map(p => `${p.name} pack ×${p.quantity}`).join(', '))
  if (opt.points) parts.push(`${opt.points.toLocaleString()} pts`)
  return `${opt.label}: ${parts.join(' + ') || 'nothing yet'}`
}
function prestigeRankOptionsSummary(t) {
  if (!t.options?.length) return 'No reward options configured'
  if (t.options.length === 1) return prestigeOptionSummary(t.options[0])
  return `${t.options.length} options — ${t.options.map(o => o.label).join(', ')}`
}

async function loadPrestigeRankTiers() {
  prestigeRankTiersLoading.value = true
  prestigeRankTiersError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-prestige-rank-tiers')
    prestigeRankTiers.value = res.tiers || []
  } catch (e) {
    prestigeRankTiersError.value = e?.data?.statusMessage || 'Failed to load prestige ranks'
  } finally {
    prestigeRankTiersLoading.value = false
  }
}

function startAddPrestigeRankTier() {
  const nextOrder = prestigeRankTiers.value.length
    ? Math.max(...prestigeRankTiers.value.map(t => t.sortOrder)) + 1
    : 0
  Object.assign(prestigeRankTierForm, emptyPrestigeRankTierForm(), { id: 'new', sortOrder: nextOrder })
}
function startEditPrestigeRankTier(t) {
  Object.assign(prestigeRankTierForm, {
    id: t.id, name: t.name, sortOrder: t.sortOrder, pointThreshold: t.pointThreshold,
    options: (t.options?.length ? t.options : [{}]).map(o => ({
      _key: o.id || `new-${Date.now()}-${Math.random()}`,
      id: o.id, label: o.label || '', points: o.points ?? null,
      ctoons: (o.ctoons || []).map(c => ({ ...c })),
      avatars: (o.avatars || []).map(a => ({ ...a })),
      backgrounds: (o.backgrounds || []).map(b => ({ ...b })),
      packs: (o.packs || []).map(p => ({ ...p })),
    })),
  })
}
function cancelPrestigeRankTierForm() {
  Object.assign(prestigeRankTierForm, emptyPrestigeRankTierForm())
}
async function savePrestigeRankTierForm() {
  prestigeRankTierSaving.value = true
  prestigeRankTiersError.value = ''
  try {
    const body = {
      name: prestigeRankTierForm.name, sortOrder: prestigeRankTierForm.sortOrder,
      pointThreshold: prestigeRankTierForm.pointThreshold,
      options: prestigeRankTierForm.options.map(o => ({
        id: o.id, label: o.label, points: o.points,
        ctoons: o.ctoons, avatars: o.avatars, backgrounds: o.backgrounds, packs: o.packs,
      })),
    }
    if (prestigeRankTierForm.id === 'new') {
      await $fetch('/api/admin/cmoon-prestige-rank-tiers', { method: 'POST', body })
    } else {
      await $fetch(`/api/admin/cmoon-prestige-rank-tiers/${prestigeRankTierForm.id}`, { method: 'PUT', body })
    }
    cancelPrestigeRankTierForm()
    await loadPrestigeRankTiers()
  } catch (e) {
    prestigeRankTiersError.value = e?.data?.statusMessage || 'Failed to save prestige rank'
  } finally {
    prestigeRankTierSaving.value = false
  }
}
async function removePrestigeRankTier(t) {
  if (!confirm(`Delete the "${t.name}" prestige rank? Blocked if any player currently holds it.`)) return
  prestigeRankTiersError.value = ''
  try {
    await $fetch(`/api/admin/cmoon-prestige-rank-tiers/${t.id}`, { method: 'DELETE' })
    await loadPrestigeRankTiers()
  } catch (e) {
    prestigeRankTiersError.value = e?.data?.statusMessage || 'Failed to delete prestige rank'
  }
}

// Reward-choice count defaults to 5, admin-adjustable 1-6 per rank tier (see
// MIN_TIER_REWARD_CHOICES/MAX_TIER_REWARD_CTOONS/DEFAULT_TIER_REWARD_CHOICES in
// server/utils/cmoonRankTiers.js — kept in sync with those literal bounds here).
const emptyTierForm = () => ({ id: '', name: '', sortOrder: 0, pointThreshold: 0, maxRewardChoices: 5, cMoonEnemyBattleHpBonus: 0, rewardCtoons: [] })
const tierForm = reactive(emptyTierForm())
const tierModalOpen = ref(false)
const tierFormError = ref('')
const tierSaving = ref(false)
const tierRewardSearch = ref('')

const tierRewardSuggestions = computed(() => {
  if (tierForm.rewardCtoons.length >= tierForm.maxRewardChoices) return []
  const already = new Set(tierForm.rewardCtoons.map(r => r.ctoonId))
  return filteredCtoons(tierRewardSearch.value).filter(c => !already.has(c.id))
})

// Lowering the cap below the number of already-picked rewards trims the extras — keeps the
// form's own state consistent with the new limit before it's ever saved.
watch(() => tierForm.maxRewardChoices, (n) => {
  const max = Number.isInteger(n) ? n : 0
  if (tierForm.rewardCtoons.length > max) tierForm.rewardCtoons.length = Math.max(0, max)
})

function resetTierForm() {
  Object.assign(tierForm, emptyTierForm())
  tierFormError.value = ''
  tierRewardSearch.value = ''
}

function closeTierModal() {
  resetTierForm()
  tierModalOpen.value = false
}

function startAddTier() {
  resetTierForm()
  tierForm.sortOrder = (rankTiers.value.reduce((max, t) => Math.max(max, t.sortOrder), -1)) + 1
  tierModalOpen.value = true
}

function startEditTier(t) {
  resetTierForm()
  Object.assign(tierForm, {
    id: t.id, name: t.name, sortOrder: t.sortOrder, pointThreshold: t.pointThreshold,
    maxRewardChoices: t.maxRewardChoices, cMoonEnemyBattleHpBonus: t.cMoonEnemyBattleHpBonus ?? 0,
    rewardCtoons: t.rewardCtoons.map(r => ({ ctoonId: r.ctoonId, name: r.name })),
  })
  tierModalOpen.value = true
}

function addTierRewardCtoon(c) {
  if (tierForm.rewardCtoons.length >= tierForm.maxRewardChoices || tierForm.rewardCtoons.some(r => r.ctoonId === c.id)) return
  tierForm.rewardCtoons.push({ ctoonId: c.id, name: c.name })
  tierRewardSearch.value = ''
}

function removeTierRewardCtoon(i) {
  tierForm.rewardCtoons.splice(i, 1)
}

async function saveTier() {
  if (!tierForm.name.trim()) { tierFormError.value = 'Name is required'; return }
  const threshold = Math.trunc(Number(tierForm.pointThreshold))
  if (!Number.isInteger(threshold) || threshold < 0) {
    tierFormError.value = 'Point threshold must be a non-negative whole number'
    return
  }
  const maxRewardChoices = Math.trunc(Number(tierForm.maxRewardChoices))
  if (!Number.isInteger(maxRewardChoices) || maxRewardChoices < 1 || maxRewardChoices > 6) {
    tierFormError.value = 'Reward choices must be between 1 and 6'
    return
  }
  const cMoonEnemyBattleHpBonus = Math.trunc(Number(tierForm.cMoonEnemyBattleHpBonus))
  if (!Number.isInteger(cMoonEnemyBattleHpBonus) || cMoonEnemyBattleHpBonus < 0 || cMoonEnemyBattleHpBonus > 50) {
    tierFormError.value = 'cMoon Enemy Battles HP bonus must be between 0 and 50'
    return
  }
  tierFormError.value = ''
  tierSaving.value = true
  try {
    const body = {
      name: tierForm.name.trim(),
      sortOrder: tierForm.sortOrder,
      pointThreshold: threshold,
      maxRewardChoices,
      cMoonEnemyBattleHpBonus,
      rewardCtoonIds: tierForm.rewardCtoons.map(r => r.ctoonId),
    }
    if (!tierForm.id) {
      await $fetch('/api/admin/cmoon-rank-tiers', { method: 'POST', body })
    } else {
      await $fetch(`/api/admin/cmoon-rank-tiers/${tierForm.id}`, { method: 'PUT', body })
    }
    closeTierModal()
    // Resyncing a tier changes every cMoon's own mirrored rank, so refresh both lists.
    await Promise.all([loadRankTiers(), load()])
  } catch (e) {
    tierFormError.value = e?.data?.statusMessage || 'Save failed'
  } finally {
    tierSaving.value = false
  }
}

async function removeTier(t) {
  if (!confirm(`Delete rank "${t.name}"? This removes it from every cMoon.`)) return
  try {
    await $fetch(`/api/admin/cmoon-rank-tiers/${t.id}`, { method: 'DELETE' })
    await Promise.all([loadRankTiers(), load()])
  } catch (e) {
    alert(e?.data?.statusMessage || 'Delete failed')
  }
}

// Affinity Levels: same single-shared-form-at-a-time pattern as Ranks above. `backgrounds` and
// `avatarsCatalog` back the two reward pickers — loaded once in load(), refreshed after an
// inline avatar upload so the new avatar is immediately selectable. `czoneEffects` backs the
// border/glow effect pickers the same way — loaded once in load(), managed on the separate
// cZone Effects admin page (components/newsite/AdminCZoneEffects.vue).
const backgrounds = ref([])
const avatarsCatalog = ref([])
const czoneEffects = ref([])
const borderEffects = computed(() => czoneEffects.value.filter(e => e.kind === 'BORDER'))
const glowEffects = computed(() => czoneEffects.value.filter(e => e.kind === 'GLOW'))

const emptyLevelForm = () => ({ id: '', name: '', threshold: 0, sortOrder: 0, borderEffectId: '', glowEffectId: '', rewardBackgroundId: '', rewardAvatarIds: [] })
const levelForm = reactive(emptyLevelForm())
const levelCMoon = ref(null)
const levelModalOpen = ref(false)
const levelFormError = ref('')
const levelSaving = ref(false)

const avatarUploadOpen = ref(false)
const avatarUploadFile = ref(null)
const avatarUploadLabel = ref('')
const avatarUploadCodeOnly = ref(false)
const avatarUploading = ref(false)
const avatarUploadError = ref('')

function resetLevelForm() {
  Object.assign(levelForm, emptyLevelForm())
  levelCMoon.value = null
  levelFormError.value = ''
  avatarUploadOpen.value = false
  avatarUploadFile.value = null
  avatarUploadLabel.value = ''
  avatarUploadCodeOnly.value = false
  avatarUploadError.value = ''
}

function closeLevelModal() {
  resetLevelForm()
  levelModalOpen.value = false
}

function startAddLevel(c) {
  resetLevelForm()
  levelCMoon.value = c
  levelForm.sortOrder = (c.affinityLevels.reduce((max, l) => Math.max(max, l.sortOrder), -1)) + 1
  levelModalOpen.value = true
}

function startEditLevel(c, lvl) {
  resetLevelForm()
  levelCMoon.value = c
  Object.assign(levelForm, {
    id: lvl.id, name: lvl.name, threshold: lvl.threshold, sortOrder: lvl.sortOrder,
    borderEffectId: lvl.borderEffectId || '', glowEffectId: lvl.glowEffectId || '',
    rewardBackgroundId: lvl.rewardBackgroundId || '', rewardAvatarIds: (lvl.rewardAvatarIds || []).slice(),
  })
  levelModalOpen.value = true
}

async function saveLevel(c) {
  if (!c) return
  if (!levelForm.name.trim()) { levelFormError.value = 'Name is required'; return }
  if (!Number.isInteger(levelForm.threshold) || levelForm.threshold <= 0) { levelFormError.value = 'Points required must be a positive whole number'; return }
  levelFormError.value = ''
  levelSaving.value = true
  try {
    const body = {
      name: levelForm.name.trim(),
      threshold: levelForm.threshold,
      sortOrder: levelForm.sortOrder,
      borderEffectId: levelForm.borderEffectId || '',
      glowEffectId: levelForm.glowEffectId || '',
      rewardBackgroundId: levelForm.rewardBackgroundId || '',
      rewardAvatarIds: levelForm.rewardAvatarIds,
    }
    if (!levelForm.id) {
      await $fetch(`/api/admin/cmoons/${c.id}/affinity-levels`, { method: 'POST', body })
    } else {
      await $fetch(`/api/admin/cmoons/${c.id}/affinity-levels/${levelForm.id}`, { method: 'PUT', body })
    }
    closeLevelModal()
    await load()
  } catch (e) {
    levelFormError.value = e?.data?.statusMessage || 'Save failed'
  } finally {
    levelSaving.value = false
  }
}

async function removeLevel(c, lvl) {
  if (!confirm(`Delete affinity level "${lvl.name}"?`)) return
  try {
    await $fetch(`/api/admin/cmoons/${c.id}/affinity-levels/${lvl.id}`, { method: 'DELETE' })
    await load()
  } catch (e) {
    alert(e?.data?.statusMessage || 'Delete failed')
  }
}

function onAvatarFileChange(e) {
  const file = e.target.files?.[0] || null
  e.target.value = ''
  avatarUploadError.value = ''
  avatarUploadFile.value = file
}

async function uploadAvatar() {
  if (!avatarUploadFile.value) return
  avatarUploading.value = true
  avatarUploadError.value = ''
  try {
    const fd = new FormData()
    fd.append('image', avatarUploadFile.value)
    if (avatarUploadLabel.value.trim()) fd.append('label', avatarUploadLabel.value.trim())
    if (avatarUploadCodeOnly.value) fd.append('codeOnly', 'true')
    const created = await $fetch('/api/admin/avatars', { method: 'POST', body: fd })
    avatarsCatalog.value = await $fetch('/api/admin/avatars')
    // A code-only avatar is deliberately excluded from this (and every other) reward picker —
    // see AvatarVisibility's schema comment — so it must never end up auto-selected here either.
    if (!avatarUploadCodeOnly.value && !levelForm.rewardAvatarIds.includes(created.id)) levelForm.rewardAvatarIds.push(created.id)
    avatarUploadOpen.value = false
    avatarUploadFile.value = null
    avatarUploadLabel.value = ''
    avatarUploadCodeOnly.value = false
  } catch (e) {
    avatarUploadError.value = e?.data?.statusMessage || 'Upload failed'
  } finally {
    avatarUploading.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const [data, adminsData, ctoonsData, backgroundsData, avatarsData, joinEffectsData, czoneEffectsData, specialAttacksData] = await Promise.all([
      $fetch('/api/admin/cmoons'),
      $fetch('/api/admin/cmoon-admins'),
      $fetch('/api/admin/list-ctoons'),
      $fetch('/api/admin/backgrounds'),
      $fetch('/api/admin/avatars'),
      $fetch('/api/admin/cmoon-join-effects'),
      $fetch('/api/admin/czone-effects'),
      $fetch('/api/admin/cmoon-special-attacks'),
    ])
    specialAttacks.value = specialAttacksData?.attacks || []
    cmoons.value = data.cmoons || []
    flagEnabled.value = !!data.cMoonEnabled
    cMoonEnabledAt.value = data.cMoonEnabledAt
    optOutCooldownDays.value = Number.isInteger(data.cMoonOptOutCooldownDays) ? data.cMoonOptOutCooldownDays : 14
    prestigeEnabled.value = !!data.cMoonPrestigeEnabled
    setPrestigeAppearanceForm(data.cMoonPrestigeAppearance)
    captainDisplayHomeTeamEnabled.value = data.cMoonCaptainDisplayHomeTeamEnabled !== false
    enemyBattlesEnabled.value = !!data.cMoonEnemyBattlesEnabled
    battlePopupChancePercent.value = Number.isInteger(data.cMoonBattlePopupChancePercent) ? data.cMoonBattlePopupChancePercent : 3
    battlePopupCooldownMinutes.value = Number.isInteger(data.cMoonBattlePopupCooldownMinutes) ? data.cMoonBattlePopupCooldownMinutes : 20
    raidBattlePopupCooldownMinutes.value = Number.isInteger(data.cMoonRaidBattlePopupCooldownMinutes) ? data.cMoonRaidBattlePopupCooldownMinutes : 20
    spawnCapCount.value = Number.isInteger(data.cMoonEnemySpawnCapCount) ? data.cMoonEnemySpawnCapCount : 0
    spawnCapWindowHours.value = Number.isInteger(data.cMoonEnemySpawnCapWindowHours) ? data.cMoonEnemySpawnCapWindowHours : 4
    raidBossDiscordChannelId.value = data.cMoonRaidBossDiscordChannelId || ''
    raidJoinWindowSeconds.value = data.cMoonRaidJoinWindowSeconds ?? 60
    raidJoinWindowAutoStartEnabled.value = data.cMoonRaidJoinWindowAutoStartEnabled !== false
    raidLastJoinerGraceSeconds.value = Number.isInteger(data.cMoonRaidLastJoinerGraceSeconds) ? data.cMoonRaidLastJoinerGraceSeconds : 5
    raidRejoinCooldownEnabled.value = !!data.cMoonRaidRejoinCooldownEnabled
    raidRejoinCooldownSeconds.value = Number.isInteger(data.cMoonRaidRejoinCooldownSeconds) ? data.cMoonRaidRejoinCooldownSeconds : 0
    raidAfkKickPenaltyEnabled.value = !!data.cMoonRaidAfkKickPenaltyEnabled
    raidAfkKickPenaltySeconds.value = Number.isInteger(data.cMoonRaidAfkKickPenaltySeconds) ? data.cMoonRaidAfkKickPenaltySeconds : 0
    raidRoundTimeoutSeconds.value = Number.isInteger(data.cMoonRaidRoundTimeoutSeconds) ? data.cMoonRaidRoundTimeoutSeconds : 15
    raidAfkKickRounds.value = Number.isInteger(data.cMoonRaidAfkKickRounds) ? data.cMoonRaidAfkKickRounds : 4
    raidCountdownSoundPath.value = data.cMoonRaidCountdownStartSoundPath || ''
    raidSoloRewardMultiplierPercent.value = data.cMoonRaidSoloRewardMultiplierPercent ?? 100
    enemyBattleDefaultHp.value = Number.isInteger(data.cMoonEnemyBattleDefaultHp) ? data.cMoonEnemyBattleDefaultHp : 5
    enemyBattleStartingStamina.value = Number.isInteger(data.cMoonEnemyBattleStartingStamina) ? data.cMoonEnemyBattleStartingStamina : 3
    enemyBattleBlockCounterDamage.value = Number.isInteger(data.cMoonEnemyBattleBlockCounterDamage) ? data.cMoonEnemyBattleBlockCounterDamage : 1
    teamMilestoneEnabled.value = !!data.cMoonTeamMilestoneEnabled
    teamMilestoneEnemiesInterval.value = Number.isInteger(data.cMoonTeamMilestoneEnemiesInterval) ? data.cMoonTeamMilestoneEnemiesInterval : 100
    teamMilestonePointsInterval.value = Number.isInteger(data.cMoonTeamMilestonePointsInterval) ? data.cMoonTeamMilestonePointsInterval : 1000
    rankUpAnnounceEnabled.value = !!data.cMoonRankUpAnnounceEnabled
    rankUpAnnounceMinSortOrder.value = Number.isInteger(data.cMoonRankUpAnnounceMinSortOrder) ? data.cMoonRankUpAnnounceMinSortOrder : 0
    finalBossPingEnabled.value = !!data.cMoonFinalBossPingEnabled
    finalBossPingCooldownMinutes.value = Number.isInteger(data.cMoonFinalBossPingCooldownMinutes) ? data.cMoonFinalBossPingCooldownMinutes : 60
    welcomePostEnabled.value = !!data.cMoonWelcomePostEnabled
    weeklyRecapEnabled.value = !!data.cMoonWeeklyRecapEnabled
    weeklyRecapDayOfWeek.value = Number.isInteger(data.cMoonWeeklyRecapDayOfWeek) ? data.cMoonWeeklyRecapDayOfWeek : 0
    weeklyRecapHour.value = Number.isInteger(data.cMoonWeeklyRecapHour) ? data.cMoonWeeklyRecapHour : 9
    weeklyRecapMinute.value = Number.isInteger(data.cMoonWeeklyRecapMinute) ? data.cMoonWeeklyRecapMinute : 0
    seasonMvpRecapEnabled.value = !!data.cMoonSeasonMvpRecapEnabled
    sharedBossDefeatAnnounceEnabled.value = !!data.cMoonSharedBossDefeatAnnounceEnabled
    admins.value = adminsData || []
    ctoons.value = ctoonsData || []
    backgrounds.value = backgroundsData || []
    avatarsCatalog.value = avatarsData || []
    customJoinEffects.value = joinEffectsData?.effects || []
    czoneEffects.value = czoneEffectsData?.effects || []
  } catch (e) {
    formError.value = e?.data?.statusMessage || 'Failed to load cMoons'
  } finally {
    loading.value = false
  }
}

// ── Scoring rules ──────────────────────────────────────────────────────────
const scoring = reactive({
  highScorePoints: 100,
  top10Points: 50,
  dailyTaskPoints: 10,
  minAccountAgeDays: 3,
  top10RankCutoff: 10,
  top10PointsBoardEnabled: true,
  top10CtoonsBoardEnabled: true,
  enemySlayerBoardEnabled: true,
  enemySlayerFirstPlacePoints: 100,
  enemySlayerTop10Points: 50,
  gamesWeeklyScoringEnabled: false,
  enemySlayerWeeklyScoringEnabled: false,
  ogGtoonsWinPoints: 0,
  disabledScoreGames: [],
  disabledWinGames: [],
  runHour: 0,
  runMinute: 0,
  avgShrinkageK: 10,
  // Read-only status from the server, never sent back in saveScoring()'s POST body.
  scoringLastRunDate: null,
  dailyTaskCronLastRanAt: null,
})
const scoreGameOptions = ref([])
const winGameOptions = ref([])
const scoringLoading = ref(false)
const scoringSaving = ref(false)
const runScoringNowLoading = ref(false)
const runScoringNowResult = ref('')
const runScoringNowError = ref('')
const backfillDailyTasksLoading = ref(false)
// 1-14, the backfill endpoint's own DAYS_MIN..DAYS_MAX. Default 3 covers a short outage; a longer
// one (e.g. the Oct 24-27, 2026 DAILY_TASK outage) needs enough days to reach its first missed boundary.
const backfillDailyTasksDays = ref(3)
const backfillDailyTasksResult = ref('')
const backfillDailyTasksError = ref('')
const scoringError = ref('')

function disabledListKey(kind) {
  return kind === 'score' ? 'disabledScoreGames' : 'disabledWinGames'
}

function isGameEnabled(kind, key) {
  return !scoring[disabledListKey(kind)].includes(key)
}

function toggleGame(kind, key) {
  const list = scoring[disabledListKey(kind)]
  const i = list.indexOf(key)
  if (i >= 0) list.splice(i, 1)
  else list.push(key)
}

function setAllGames(kind, enabled) {
  const options = kind === 'score' ? scoreGameOptions.value : winGameOptions.value
  scoring[disabledListKey(kind)] = enabled ? [] : options.map(g => g.key)
}

const enabledGameCount = computed(() => {
  const scoreEnabled = scoreGameOptions.value.filter(g => isGameEnabled('score', g.key)).length
  const winEnabled = winGameOptions.value.filter(g => isGameEnabled('win', g.key)).length
  return scoreEnabled + winEnabled
})

const enabledGameSummary = computed(() => {
  const total = scoreGameOptions.value.length + winGameOptions.value.length
  return `${enabledGameCount.value} of ${total} games eligible for the High Score bonus.`
})

async function loadScoring() {
  scoringLoading.value = true
  try {
    const data = await $fetch('/api/admin/cmoon-scoring')
    Object.assign(scoring, {
      highScorePoints: data.highScorePoints,
      top10Points: data.top10Points,
      dailyTaskPoints: data.dailyTaskPoints,
      minAccountAgeDays: data.minAccountAgeDays,
      top10RankCutoff: data.top10RankCutoff,
      top10PointsBoardEnabled: data.top10PointsBoardEnabled,
      top10CtoonsBoardEnabled: data.top10CtoonsBoardEnabled,
      enemySlayerBoardEnabled: data.enemySlayerBoardEnabled,
      enemySlayerFirstPlacePoints: data.enemySlayerFirstPlacePoints,
      enemySlayerTop10Points: data.enemySlayerTop10Points,
      gamesWeeklyScoringEnabled: !!data.gamesWeeklyScoringEnabled,
      enemySlayerWeeklyScoringEnabled: !!data.enemySlayerWeeklyScoringEnabled,
      ogGtoonsWinPoints: data.ogGtoonsWinPoints ?? 0,
      disabledScoreGames: data.disabledScoreGames || [],
      disabledWinGames: data.disabledWinGames || [],
      runHour: data.runHour ?? 0,
      runMinute: data.runMinute ?? 0,
      avgShrinkageK: data.avgShrinkageK ?? 10,
      scoringLastRunDate: data.scoringLastRunDate ?? null,
      dailyTaskCronLastRanAt: data.dailyTaskCronLastRanAt ?? null,
    })
    scoreGameOptions.value = data.scoreGameOptions || []
    winGameOptions.value = data.winGameOptions || []
  } catch (e) {
    scoringError.value = e?.data?.statusMessage || 'Failed to load scoring rules'
  } finally {
    scoringLoading.value = false
  }
}

// Manually triggers runDailyCMoonScoring right now — see run-scoring-now.post.js's own comment
// for why this is safe to click even right after today's automatic run already happened (it only
// ever fills in gaps, never double-awards). Also refreshes the "Last ran" status afterward.
async function runScoringNow() {
  runScoringNowResult.value = ''
  runScoringNowError.value = ''
  runScoringNowLoading.value = true
  try {
    const res = await $fetch('/api/admin/cmoons/run-scoring-now', { method: 'POST' })
    runScoringNowResult.value = `Done — ${res.awarded} award(s) applied.`
    await loadScoring()
  } catch (e) {
    runScoringNowError.value = e?.data?.statusMessage || 'Failed to run scoring'
  } finally {
    runScoringNowLoading.value = false
  }
}

// Manually re-checks the last few days' daily-task completions against the live cron's own
// boundaries — see backfill-daily-tasks.post.js's own comment for why this is needed on top of
// the live cron itself (an outage that spans a boundary rollover permanently loses that day's
// completions to the live cron alone; this catches up using each day's own past boundary instead
// of "right now"'s). Also refreshes the "last ran" status afterward.
async function backfillDailyTasks() {
  backfillDailyTasksResult.value = ''
  backfillDailyTasksError.value = ''
  backfillDailyTasksLoading.value = true
  try {
    const res = await $fetch('/api/admin/cmoons/backfill-daily-tasks', { method: 'POST', body: { days: backfillDailyTasksDays.value } })
    backfillDailyTasksResult.value = `Done — ${res.recorded} missed completion(s) recorded across the last ${res.days} day(s).`
    await loadScoring()
  } catch (e) {
    backfillDailyTasksError.value = e?.data?.statusMessage || 'Failed to backfill daily tasks'
  } finally {
    backfillDailyTasksLoading.value = false
  }
}

// Lightweight guardrail: a fat-fingered mobile save that zeroes out a bonus or the
// anti-abuse gate takes effect silently at the next weekly run, so surface exactly
// what would change and make the admin confirm rather than just accept it.
function scoringRiskWarnings() {
  const warnings = []
  if (scoring.minAccountAgeDays === 0) warnings.push('the anti-abuse minimum-account-age gate will be off')
  if (scoring.highScorePoints === 0) warnings.push('the High Score bonus will award 0 points')
  if (scoring.top10Points === 0) warnings.push('the Top 10 bonus will award 0 points')
  if (scoring.dailyTaskPoints === 0) warnings.push('the Daily Task bonus will award 0 points')
  if (!scoring.top10PointsBoardEnabled && !scoring.top10CtoonsBoardEnabled) {
    warnings.push('the Top 10 bonus will be effectively disabled (no boards enabled)')
  }
  if (enabledGameCount.value === 0) warnings.push('the High Score bonus will be effectively disabled (no games selected)')
  if (scoring.enemySlayerBoardEnabled && scoring.enemySlayerFirstPlacePoints === 0 && scoring.enemySlayerTop10Points === 0) {
    warnings.push('the Solo Enemy Slayer bonus will award 0 points')
  }
  return warnings
}

async function saveScoring() {
  scoringError.value = ''
  const warnings = scoringRiskWarnings()
  if (warnings.length && !confirm(`Starting next daily run:\n- ${warnings.join('\n- ')}\n\nSave anyway?`)) {
    return
  }
  scoringSaving.value = true
  try {
    const body = {
      highScorePoints: scoring.highScorePoints,
      top10Points: scoring.top10Points,
      dailyTaskPoints: scoring.dailyTaskPoints,
      minAccountAgeDays: scoring.minAccountAgeDays,
      top10RankCutoff: scoring.top10RankCutoff,
      top10PointsBoardEnabled: scoring.top10PointsBoardEnabled,
      top10CtoonsBoardEnabled: scoring.top10CtoonsBoardEnabled,
      enemySlayerBoardEnabled: scoring.enemySlayerBoardEnabled,
      enemySlayerFirstPlacePoints: scoring.enemySlayerFirstPlacePoints,
      enemySlayerTop10Points: scoring.enemySlayerTop10Points,
      gamesWeeklyScoringEnabled: scoring.gamesWeeklyScoringEnabled,
      enemySlayerWeeklyScoringEnabled: scoring.enemySlayerWeeklyScoringEnabled,
      ogGtoonsWinPoints: scoring.ogGtoonsWinPoints,
      disabledScoreGames: scoring.disabledScoreGames,
      disabledWinGames: scoring.disabledWinGames,
      runHour: scoring.runHour,
      runMinute: scoring.runMinute,
      avgShrinkageK: scoring.avgShrinkageK,
    }
    const res = await $fetch('/api/admin/cmoon-scoring', { method: 'POST', body })
    Object.assign(scoring, {
      highScorePoints: res.highScorePoints,
      top10Points: res.top10Points,
      dailyTaskPoints: res.dailyTaskPoints,
      minAccountAgeDays: res.minAccountAgeDays,
      top10RankCutoff: res.top10RankCutoff,
      top10PointsBoardEnabled: res.top10PointsBoardEnabled,
      top10CtoonsBoardEnabled: res.top10CtoonsBoardEnabled,
      enemySlayerBoardEnabled: res.enemySlayerBoardEnabled,
      enemySlayerFirstPlacePoints: res.enemySlayerFirstPlacePoints,
      enemySlayerTop10Points: res.enemySlayerTop10Points,
      gamesWeeklyScoringEnabled: !!res.gamesWeeklyScoringEnabled,
      enemySlayerWeeklyScoringEnabled: !!res.enemySlayerWeeklyScoringEnabled,
      ogGtoonsWinPoints: res.ogGtoonsWinPoints ?? 0,
      disabledScoreGames: res.disabledScoreGames || [],
      disabledWinGames: res.disabledWinGames || [],
      runHour: res.runHour ?? 0,
      runMinute: res.runMinute ?? 0,
      avgShrinkageK: res.avgShrinkageK ?? 10,
    })
  } catch (e) {
    scoringError.value = e?.data?.statusMessage || 'Save failed'
  } finally {
    scoringSaving.value = false
  }
}

async function toggleFlag() {
  flagSaving.value = true
  try {
    const res = await $fetch('/api/admin/cmoon-settings', { method: 'POST', body: { cMoonEnabled: flagEnabled.value } })
    cMoonEnabledAt.value = res.cMoonEnabledAt
  } catch (e) {
    flagEnabled.value = !flagEnabled.value
    alert(e?.data?.statusMessage || 'Failed to update flag')
  } finally {
    flagSaving.value = false
  }
}

async function toggleEnemyBattlesFlag() {
  enemyBattlesFlagSaving.value = true
  try {
    await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonEnemyBattlesEnabled: enemyBattlesEnabled.value },
    })
  } catch (e) {
    enemyBattlesEnabled.value = !enemyBattlesEnabled.value
    alert(e?.data?.statusMessage || 'Failed to update flag')
  } finally {
    enemyBattlesFlagSaving.value = false
  }
}

async function saveCooldown() {
  cooldownSaving.value = true
  cooldownError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonOptOutCooldownDays: optOutCooldownDays.value },
    })
    optOutCooldownDays.value = res.cMoonOptOutCooldownDays
  } catch (e) {
    cooldownError.value = e?.data?.statusMessage || 'Failed to save cooldown'
  } finally {
    cooldownSaving.value = false
  }
}

async function saveBattlePopupSettings() {
  battlePopupSaving.value = true
  battlePopupError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: {
        cMoonBattlePopupChancePercent: battlePopupChancePercent.value,
        cMoonBattlePopupCooldownMinutes: battlePopupCooldownMinutes.value,
        cMoonRaidBattlePopupCooldownMinutes: raidBattlePopupCooldownMinutes.value,
      },
    })
    battlePopupChancePercent.value = res.cMoonBattlePopupChancePercent
    battlePopupCooldownMinutes.value = res.cMoonBattlePopupCooldownMinutes
    raidBattlePopupCooldownMinutes.value = res.cMoonRaidBattlePopupCooldownMinutes
  } catch (e) {
    battlePopupError.value = e?.data?.statusMessage || 'Failed to save battle popup settings'
  } finally {
    battlePopupSaving.value = false
  }
}

async function saveSpawnCap() {
  spawnCapSaving.value = true
  spawnCapError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: {
        cMoonEnemySpawnCapCount: spawnCapCount.value,
        cMoonEnemySpawnCapWindowHours: spawnCapWindowHours.value,
      },
    })
    spawnCapCount.value = res.cMoonEnemySpawnCapCount
    spawnCapWindowHours.value = res.cMoonEnemySpawnCapWindowHours
  } catch (e) {
    spawnCapError.value = e?.data?.statusMessage || 'Failed to save spawn cap'
  } finally {
    spawnCapSaving.value = false
  }
}

async function saveRaidBossDiscordChannel() {
  raidBossChannelSaving.value = true
  raidBossChannelError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidBossDiscordChannelId: raidBossDiscordChannelId.value },
    })
    raidBossDiscordChannelId.value = res.cMoonRaidBossDiscordChannelId || ''
  } catch (e) {
    raidBossChannelError.value = e?.data?.statusMessage || 'Failed to save raid boss Discord channel'
  } finally {
    raidBossChannelSaving.value = false
  }
}

async function saveRaidJoinWindow() {
  raidJoinWindowSaving.value = true
  raidJoinWindowError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidJoinWindowSeconds: raidJoinWindowSeconds.value },
    })
    raidJoinWindowSeconds.value = res.cMoonRaidJoinWindowSeconds
  } catch (e) {
    raidJoinWindowError.value = e?.data?.statusMessage || 'Failed to save raid join window'
  } finally {
    raidJoinWindowSaving.value = false
  }
}

async function saveRaidJoinWindowAutoStart(checked) {
  const previous = raidJoinWindowAutoStartEnabled.value
  raidJoinWindowAutoStartEnabled.value = checked
  raidJoinWindowAutoStartError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidJoinWindowAutoStartEnabled: checked },
    })
    raidJoinWindowAutoStartEnabled.value = res.cMoonRaidJoinWindowAutoStartEnabled !== false
  } catch (e) {
    raidJoinWindowAutoStartEnabled.value = previous
    raidJoinWindowAutoStartError.value = e?.data?.statusMessage || 'Failed to save raid join window auto-start'
  }
}

async function saveRaidLastJoinerGrace() {
  raidLastJoinerGraceSaving.value = true
  raidLastJoinerGraceError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidLastJoinerGraceSeconds: raidLastJoinerGraceSeconds.value },
    })
    raidLastJoinerGraceSeconds.value = res.cMoonRaidLastJoinerGraceSeconds
  } catch (e) {
    raidLastJoinerGraceError.value = e?.data?.statusMessage || 'Failed to save last-joiner grace period'
  } finally {
    raidLastJoinerGraceSaving.value = false
  }
}

async function saveRaidRejoinCooldown() {
  raidRejoinCooldownSaving.value = true
  raidRejoinCooldownError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: {
        cMoonRaidRejoinCooldownEnabled: raidRejoinCooldownEnabled.value,
        cMoonRaidRejoinCooldownSeconds: raidRejoinCooldownSeconds.value,
      },
    })
    raidRejoinCooldownEnabled.value = !!res.cMoonRaidRejoinCooldownEnabled
    raidRejoinCooldownSeconds.value = res.cMoonRaidRejoinCooldownSeconds
  } catch (e) {
    raidRejoinCooldownError.value = e?.data?.statusMessage || 'Failed to save raid rejoin cooldown'
  } finally {
    raidRejoinCooldownSaving.value = false
  }
}

async function saveRaidAfkKickPenalty() {
  raidAfkKickPenaltySaving.value = true
  raidAfkKickPenaltyError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: {
        cMoonRaidAfkKickPenaltyEnabled: raidAfkKickPenaltyEnabled.value,
        cMoonRaidAfkKickPenaltySeconds: raidAfkKickPenaltySeconds.value,
      },
    })
    raidAfkKickPenaltyEnabled.value = !!res.cMoonRaidAfkKickPenaltyEnabled
    raidAfkKickPenaltySeconds.value = res.cMoonRaidAfkKickPenaltySeconds
  } catch (e) {
    raidAfkKickPenaltyError.value = e?.data?.statusMessage || 'Failed to save AFK-kick raid penalty'
  } finally {
    raidAfkKickPenaltySaving.value = false
  }
}

async function saveRaidRoundTimeout() {
  raidRoundTimeoutSaving.value = true
  raidRoundTimeoutError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidRoundTimeoutSeconds: raidRoundTimeoutSeconds.value },
    })
    raidRoundTimeoutSeconds.value = res.cMoonRaidRoundTimeoutSeconds
  } catch (e) {
    raidRoundTimeoutError.value = e?.data?.statusMessage || 'Failed to save move decision timer'
  } finally {
    raidRoundTimeoutSaving.value = false
  }
}

async function saveRaidAfkKickRounds() {
  raidAfkKickRoundsSaving.value = true
  raidAfkKickRoundsError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidAfkKickRounds: raidAfkKickRounds.value },
    })
    raidAfkKickRounds.value = res.cMoonRaidAfkKickRounds
  } catch (e) {
    raidAfkKickRoundsError.value = e?.data?.statusMessage || 'Failed to save AFK-kick threshold'
  } finally {
    raidAfkKickRoundsSaving.value = false
  }
}

async function uploadRaidCountdownSound(ev) {
  raidCountdownSoundError.value = ''
  const f = ev.target.files?.[0] || null
  if (!f) return
  if (!['audio/mpeg', 'audio/ogg', 'audio/wav'].includes(f.type)) {
    raidCountdownSoundError.value = 'MP3, OGG, or WAV only.'
    ev.target.value = ''
    return
  }
  if (f.size > 3 * 1024 * 1024) {
    raidCountdownSoundError.value = 'Audio must be 3MB or smaller.'
    ev.target.value = ''
    return
  }
  raidCountdownSoundSaving.value = true
  try {
    const fd = new FormData()
    fd.append('audio', f)
    const res = await $fetch('/api/admin/cmoon-settings/raid-countdown-sound', { method: 'POST', body: fd })
    raidCountdownSoundPath.value = res.cMoonRaidCountdownStartSoundPath || ''
  } catch (e) {
    raidCountdownSoundError.value = e?.data?.statusMessage || 'Upload failed.'
  } finally {
    raidCountdownSoundSaving.value = false
    ev.target.value = ''
  }
}

async function removeRaidCountdownSound() {
  if (!confirm('Remove the raid countdown-to-start sound?')) return
  raidCountdownSoundError.value = ''
  raidCountdownSoundSaving.value = true
  try {
    await $fetch('/api/admin/cmoon-settings/raid-countdown-sound', { method: 'DELETE' })
    raidCountdownSoundPath.value = ''
  } catch (e) {
    raidCountdownSoundError.value = e?.data?.statusMessage || 'Failed to remove'
  } finally {
    raidCountdownSoundSaving.value = false
  }
}

async function saveRaidSoloRewardMultiplier() {
  raidSoloRewardSaving.value = true
  raidSoloRewardError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonRaidSoloRewardMultiplierPercent: raidSoloRewardMultiplierPercent.value },
    })
    raidSoloRewardMultiplierPercent.value = res.cMoonRaidSoloRewardMultiplierPercent
  } catch (e) {
    raidSoloRewardError.value = e?.data?.statusMessage || 'Failed to save solo raid reward multiplier'
  } finally {
    raidSoloRewardSaving.value = false
  }
}

async function saveDiscordEvents() {
  discordEventsSaving.value = true
  discordEventsError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: {
        cMoonTeamMilestoneEnabled: teamMilestoneEnabled.value,
        cMoonTeamMilestoneEnemiesInterval: teamMilestoneEnemiesInterval.value,
        cMoonTeamMilestonePointsInterval: teamMilestonePointsInterval.value,
        cMoonRankUpAnnounceEnabled: rankUpAnnounceEnabled.value,
        cMoonRankUpAnnounceMinSortOrder: rankUpAnnounceMinSortOrder.value,
        cMoonFinalBossPingEnabled: finalBossPingEnabled.value,
        cMoonFinalBossPingCooldownMinutes: finalBossPingCooldownMinutes.value,
        cMoonWelcomePostEnabled: welcomePostEnabled.value,
        cMoonWeeklyRecapEnabled: weeklyRecapEnabled.value,
        cMoonWeeklyRecapDayOfWeek: weeklyRecapDayOfWeek.value,
        cMoonWeeklyRecapHour: weeklyRecapHour.value,
        cMoonWeeklyRecapMinute: weeklyRecapMinute.value,
        cMoonSeasonMvpRecapEnabled: seasonMvpRecapEnabled.value,
        cMoonSharedBossDefeatAnnounceEnabled: sharedBossDefeatAnnounceEnabled.value,
      },
    })
    teamMilestoneEnabled.value = res.cMoonTeamMilestoneEnabled
    teamMilestoneEnemiesInterval.value = res.cMoonTeamMilestoneEnemiesInterval
    teamMilestonePointsInterval.value = res.cMoonTeamMilestonePointsInterval
    rankUpAnnounceEnabled.value = res.cMoonRankUpAnnounceEnabled
    rankUpAnnounceMinSortOrder.value = res.cMoonRankUpAnnounceMinSortOrder ?? 0
    finalBossPingEnabled.value = res.cMoonFinalBossPingEnabled
    finalBossPingCooldownMinutes.value = res.cMoonFinalBossPingCooldownMinutes
    welcomePostEnabled.value = res.cMoonWelcomePostEnabled
    weeklyRecapEnabled.value = res.cMoonWeeklyRecapEnabled
    weeklyRecapDayOfWeek.value = res.cMoonWeeklyRecapDayOfWeek
    weeklyRecapHour.value = res.cMoonWeeklyRecapHour
    weeklyRecapMinute.value = res.cMoonWeeklyRecapMinute
    seasonMvpRecapEnabled.value = res.cMoonSeasonMvpRecapEnabled
    sharedBossDefeatAnnounceEnabled.value = res.cMoonSharedBossDefeatAnnounceEnabled
  } catch (e) {
    discordEventsError.value = e?.data?.statusMessage || 'Failed to save Discord team events settings'
  } finally {
    discordEventsSaving.value = false
  }
}

async function saveDefaultHp() {
  const hp = Math.trunc(Number(enemyBattleDefaultHp.value))
  if (!Number.isInteger(hp) || hp < 1 || hp > 50) {
    defaultHpError.value = 'Default HP must be a whole number between 1 and 50'
    return
  }
  defaultHpSaving.value = true
  defaultHpError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonEnemyBattleDefaultHp: hp },
    })
    enemyBattleDefaultHp.value = res.cMoonEnemyBattleDefaultHp
  } catch (e) {
    defaultHpError.value = e?.data?.statusMessage || 'Failed to save Default HP'
  } finally {
    defaultHpSaving.value = false
  }
}

async function saveStamina() {
  const stamina = Math.trunc(Number(enemyBattleStartingStamina.value))
  const counter = Math.trunc(Number(enemyBattleBlockCounterDamage.value))
  if (!Number.isInteger(stamina) || stamina < 0 || stamina > 50) {
    staminaError.value = 'Starting stamina must be a whole number between 0 and 50'
    return
  }
  if (!Number.isInteger(counter) || counter < 0 || counter > 50) {
    staminaError.value = 'Block counter damage must be a whole number between 0 and 50'
    return
  }
  staminaSaving.value = true
  staminaError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-settings', {
      method: 'POST',
      body: { cMoonEnemyBattleStartingStamina: stamina, cMoonEnemyBattleBlockCounterDamage: counter },
    })
    enemyBattleStartingStamina.value = res.cMoonEnemyBattleStartingStamina
    enemyBattleBlockCounterDamage.value = res.cMoonEnemyBattleBlockCounterDamage
  } catch (e) {
    staminaError.value = e?.data?.statusMessage || 'Failed to save stamina settings'
  } finally {
    staminaSaving.value = false
  }
}

const COLOR_OVERRIDE_FIELDS = [
  ['pageBgColor', 'Page background color'],
  ['accentColor', 'Accent (banner) color'],
  ['textColor', 'Text color'],
  ['cardBgColor', 'Card background color'],
]

async function save() {
  if (!form.name.trim()) { formError.value = 'Name is required'; return }
  if (!isValidColor(form.color)) { formError.value = 'Color must be a hex value like #3366ff'; return }
  for (const [key, label] of COLOR_OVERRIDE_FIELDS) {
    const v = (form[key] || '').trim()
    if (v && !isValidColor(v)) { formError.value = `${label} must be a hex value like #3366ff, or left blank to auto-derive`; return }
  }
  formError.value = ''
  saving.value = true
  try {
    const body = {
      name: form.name.trim(),
      color: form.color,
      pageBgColor: (form.pageBgColor || '').trim() || null,
      accentColor: (form.accentColor || '').trim() || null,
      textColor: (form.textColor || '').trim() || null,
      cardBgColor: (form.cardBgColor || '').trim() || null,
      discordRoleId: form.discordRoleId.trim(),
      discordChannelId: form.discordChannelId.trim(),
      pageDescription: form.pageDescription,
      effectType: form.effectType || null,
      customJoinEffectId: form.customJoinEffectId || null,
      specialAttackId: form.specialAttackId || null,
      joinLocked: form.joinLocked,
      showOnNav: form.showOnNav,
      isPrestigeCMoon: form.isPrestigeCMoon,
      underAttack: form.underAttack,
      showButtonOnPages: form.showButtonOnPages,
      allowOptOutJoin: form.allowOptOutJoin,
      captainIds: form.captainIds,
      prizeCtoons: form.prizeCtoons,
    }
    let id = editId.value
    if (!id) {
      const res = await $fetch('/api/admin/cmoons', { method: 'POST', body })
      id = res.id
      createWarning.value = res.provisioningFailed
        ? `"${form.name.trim()}" was created, but its rank ladder failed to fully provision — run "HP Catch Up" below to repair it.`
        : ''
    } else {
      await $fetch(`/api/admin/cmoons/${id}`, { method: 'PUT', body })
    }
    // Runs after the main save succeeds so a rejected image never blocks name/color/etc from
    // saving; a failure here surfaces as formError below without undoing the save that already went through.
    await uploadImageIfNeeded(id)
    closeModal()
    await load()
  } catch (e) {
    formError.value = e?.data?.statusMessage || 'Save failed'
  } finally {
    saving.value = false
  }
}

async function remove(c) {
  if (c.memberCount > 0) return
  if (!confirm(`Delete cMoon "${c.name}"?`)) return
  try {
    await $fetch(`/api/admin/cmoons/${c.id}`, { method: 'DELETE' })
    await load()
  } catch (e) {
    alert(e?.data?.statusMessage || 'Delete failed')
  }
}

// ── Disperse cToons ─────────────────────────────────────────────────────
const disperseCMoon = ref(null)

function openDisperse(c) {
  disperseCMoon.value = { id: c.id, name: c.name, memberCount: c.memberCount }
}

function closeDisperse() {
  disperseCMoon.value = null
  load() // member counts / captains etc are unaffected, but keep state fresh either way
}

// One-off repair button for a fixed bug: a big enough single contribution used to jump past an
// affinity level and forfeit that level's background/avatar reward forever (see
// server/api/admin/cmoon-affinity/backfill.post.js). Safe to click more than once — grants are
// idempotent, so a repeat run just reports 0 fixed.
const backfillRunning = ref(false)
const backfillResult  = ref('')
const backfillError   = ref('')
// Surfaced when a newly-created cMoon's rank ladder failed to fully provision (see
// server/api/admin/cmoons.post.js) — self-heals the next time "HP Catch Up" runs, but worth
// flagging immediately rather than leaving the admin to discover it later.
const createWarning = ref('')

async function runAffinityBackfill() {
  if (!confirm('Re-grant any affinity level reward members already qualify for but never received?')) return
  backfillRunning.value = true
  backfillResult.value = ''
  backfillError.value = ''
  try {
    const res = await $fetch('/api/admin/cmoon-affinity/backfill', { method: 'POST' })
    backfillResult.value = `Checked ${res.usersChecked} member(s) — fixed ${res.usersFixed}, granting ${res.backgroundsGranted} background(s) and ${res.avatarsGranted} avatar(s).`
  } catch (e) {
    backfillError.value = e?.data?.statusMessage || 'Repair failed'
  } finally {
    backfillRunning.value = false
  }
}

async function loadPrestigeRankPacksCatalog() {
  try {
    const res = await $fetch('/api/admin/packs', { query: { limit: 200 } })
    prestigeRankPacksCatalog.value = res?.items || []
  } catch {
    prestigeRankPacksCatalog.value = []
  }
}

onMounted(() => {
  load()
  loadScoring()
  loadRankTiers()
  loadPrestigeLevels()
  loadPrestigeRankTiers()
  loadPrestigeRankPacksCatalog()
})
</script>

<style scoped>
/* The newsite layout sets `color: #ffffff` on <body>, which every admin section has
   to opt out of. Without this the whole panel renders white-on-white. */
.admin-cmoon {
  width: 100%;
  min-height: 100%;
  color: #111;
  /* Keeps the UA from painting checkboxes, number spinners and placeholders in
     dark-mode colors on iOS/macOS, which would reintroduce unreadable controls. */
  color-scheme: light;
}

/* Checkboxes and radios are excluded on purpose: painting a background over a
   native checkbox suppresses its tick on WebKit/Blink. Buttons are excluded so
   the Tailwind text-* utilities already on them keep winning. */
.admin-cmoon input:not([type='checkbox']):not([type='radio']):not([type='color']),
.admin-cmoon select,
.admin-cmoon textarea {
  color: #111;
  background: #fff;
  -webkit-text-fill-color: #111;
}

.admin-cmoon input::placeholder {
  color: #6b7280;
  -webkit-text-fill-color: #6b7280;
  opacity: 1;
}

/* 44px minimum touch target without changing the visual text size. */
.cm-tap {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
}

.cm-chip {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.cm-field {
  min-height: 44px;
}

.cm-color-swatch {
  width: 44px;
  height: 44px;
  padding: 2px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
}

.cm-preview-pill {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 700;
}

.cm-theme-preview {
  margin-top: 8px;
  border-radius: 6px;
  overflow: hidden;
  max-width: 320px;
}
.cm-theme-preview-banner {
  padding: 8px 10px;
  font-weight: 700;
  font-size: 0.85rem;
}
.cm-theme-preview-tile {
  margin: 8px;
  padding: 8px 10px;
  border-radius: 4px;
  font-size: 0.8rem;
  font-weight: 600;
}
.cm-theme-preview p { margin: 0 8px 8px; }

.cm-page-image-preview {
  display: block;
  width: 100%;
  max-width: 320px;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 4px;
  margin-bottom: 6px;
}

.cm-button-image-preview {
  display: block;
  width: auto;
  max-width: 232px;
  height: 62px;
  aspect-ratio: 232 / 62;
  object-fit: contain;
  border-radius: 4px;
  margin-bottom: 6px;
}

.cm-page-banner-image-preview {
  display: block;
  width: auto;
  height: auto;
  max-width: 480px;
  max-height: 160px;
  object-fit: contain;
  border-radius: 4px;
  margin-bottom: 6px;
}
</style>
