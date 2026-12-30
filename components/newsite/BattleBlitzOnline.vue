<!--
  The online play screen of Teen Titans Battle Blitz, over the game inside components/newsite/ClassicGame.vue's
  box: find a random opponent, or challenge someone who is also here. utils/battleBlitzOnline.js does the work.
-->
<template>
  <!-- Keys and drags in here must not reach the game. -->
  <div
    v-if="!['closed', 'playing'].includes(state.screen)"
    class="online"
    role="dialog"
    aria-modal="true"
    aria-label="Play online"
    @keydown.stop
    @touchmove.stop
  >
    <div class="card">
      <template v-if="state.screen === 'lobby'">
        <template v-if="state.received">
          <h2>{{ state.received.username }} wants to fight!</h2>
          <button type="button" class="go" @click="online.answer(true)">Accept</button>
          <button type="button" @click="online.answer(false)">No thanks</button>
        </template>

        <template v-else>
          <h2>Play online</h2>
          <p v-if="state.message" class="message" role="status">{{ state.message }}</p>
          <p v-if="!state.connected">Connecting…</p>

          <template v-else-if="state.sent">
            <p role="status">Waiting for {{ state.sent.username }} to answer…</p>
            <button type="button" @click="online.cancelChallenge()">Take it back</button>
          </template>

          <template v-else-if="state.searching">
            <p role="status">Looking for someone to fight. Keep this screen open.</p>
            <button type="button" @click="online.stopSearch()">Stop looking</button>
          </template>

          <template v-else>
            <button type="button" class="go" @click="online.search()">
              {{ state.waiting ? 'Find a match (someone is waiting)' : 'Find a match' }}
            </button>
            <h3>Or challenge a player</h3>
            <ul v-if="state.players.length">
              <li v-for="name in state.players" :key="name">
                <button type="button" @click="online.challenge(name)"><span>{{ name }}</span> <em>Challenge</em></button>
              </li>
            </ul>
            <p v-else>Nobody to challenge right now. To play a friend, have them open this screen too.</p>
          </template>
          <button type="button" @click="online.close()">Close</button>
        </template>
      </template>

      <template v-else-if="state.screen === 'starting'">
        <h2>You vs. {{ state.opponent }}</h2>
        <p role="status">Getting the fight ready…</p>
      </template>

      <template v-else-if="state.screen === 'waiting'">
        <h2>Waiting for {{ state.opponent }}…</h2>
        <p role="status">The connection paused, or they switched apps. The fight picks up where it left off.</p>
        <button type="button" @click="online.leave()">Leave</button>
      </template>

      <template v-else-if="state.screen === 'leaving'">
        <h2>Leave the fight?</h2>
        <button type="button" class="go" @click="online.leave()">Leave</button>
        <button type="button" @click="online.stay()">Keep playing</button>
      </template>

      <template v-else>
        <h2>Fight over</h2>
        <p role="status">{{ state.message }}</p>
        <button type="button" class="go" @click="online.toLobby()">Play again</button>
        <button type="button" @click="online.close()">Close</button>
      </template>
    </div>
  </div>
</template>

<script setup>
import { reactive, onBeforeUnmount } from 'vue'
import { useBattleBlitzSocket } from '@/composables/useBattleBlitzSocket'
import { createBattleBlitzOnline, newOnlineState } from '@/utils/battleBlitzOnline'

const props = defineProps({
  // The running game's handle, or null until it has started.
  game: { type: Object, default: null }
})

const state = reactive(newOnlineState())
const online = createBattleBlitzOnline({
  state,
  getSocket: useBattleBlitzSocket(),
  getGame: () => props.game?.ROOT.online ?? null
})

defineExpose({ press: online.press })
onBeforeUnmount(online.destroy)
</script>

<style scoped>
.online {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(8, 10, 4, .82);
  color: #eef2e4;
  font: 600 15px system-ui, sans-serif;
}
.card {
  display: grid;
  gap: 8px;
  width: min(360px, 100%);
  max-height: 100%;
  overflow: auto;
  padding: 20px;
  border: 1px solid #43512a;
  border-radius: 16px;
  background: #1d2413;
  text-align: center;
}
h2 { margin: 0; color: inherit; font-size: 20px; font-weight: 700; overflow-wrap: anywhere; }
h3 { margin: 8px 0 0; color: #c3cbb0; font-size: 14px; font-weight: 600; }
p { margin: 0 0 6px; color: #c3cbb0; font-weight: 500; line-height: 1.45; }
.message { color: #f0d060; }
button {
  min-height: 48px;
  padding: 8px 14px;
  border: 0;
  border-radius: 12px;
  background: #28301a;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
button:focus-visible { outline: 3px solid #c6e41b; outline-offset: -3px; }
.go { background: #c6e41b; color: #111; }
ul { display: grid; gap: 6px; max-height: 160px; margin: 0; padding: 0; overflow: auto; list-style: none; }
li button { display: flex; justify-content: space-between; gap: 10px; width: 100%; min-height: 44px; }
li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
li em { color: #c6e41b; font-style: normal; }
</style>
