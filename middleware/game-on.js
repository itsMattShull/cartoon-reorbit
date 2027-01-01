// middleware/game-on.js
// Sends players to the Games page when an admin has switched the game off (Manage Games). The page
// names its game with `gameSlot` in definePageMeta. The game's API refuses new plays on its own;
// this is just the page-level half.
export default defineNuxtRouteMiddleware(async (to) => {
  const slot = to.meta.gameSlot
  const request = useRequestFetch()
  try {
    const { off } = await request('/api/game-switches')
    if (!off.includes(slot)) return
    // Chips on the table are points the player already paid for, so they can still get in to
    // cash out.
    if (slot === 'blackjack' && (await request('/api/game/blackjack/status')).hasGamble) return
  } catch {
    // Could not check: let the page load rather than locking players out of a live game.
    return
  }
  return navigateTo('/Games')
})
