// composables/usePublicCodes.js
// The codes shown in the site-wide marquee (components/newsite/CodeMarquee.vue).
//
// Fetched with useFetch, like composables/useSiteTheme.js, so the server render already knows
// whether there is anything to show. That matters more than usual here: the marquee adds a row
// to the fixed-height site chrome, so loading it only in the browser would make every page
// jump down by that row a moment after it appears.
//
// The server decides which codes qualify (server/utils/publicCodes.js). The one thing redone
// here is expiry, so a tab left open drops a code the moment it lapses.

const POLL_MS = 60_000

export function usePublicCodes() {
  const { data, refresh } = useFetch('/api/codes/public', {
    key: 'public-codes-marquee',
    default: () => []
  })

  // Null until mounted: the first client render must match the server's HTML exactly, so no
  // clock is read (and nothing is filtered out) before hydration has finished.
  const now = ref(null)

  const codes = computed(() => {
    const list = Array.isArray(data.value) ? data.value : []
    if (now.value === null) return list
    return list.filter(c => !c.expiresAt || new Date(c.expiresAt).getTime() > now.value)
  })

  let pollHandle = null
  let clockHandle = null

  const tick = () => { now.value = Date.now() }
  const poll = () => {
    // A failed poll keeps the codes already on screen; the next one tries again.
    if (!document.hidden) refresh().catch(() => {})
  }
  const onVisibilityChange = () => {
    if (document.hidden) return
    tick()
    poll()
  }

  onMounted(() => {
    tick()
    clockHandle = setInterval(tick, 15_000)
    pollHandle = setInterval(poll, POLL_MS)
    document.addEventListener('visibilitychange', onVisibilityChange)
  })

  onBeforeUnmount(() => {
    if (clockHandle) clearInterval(clockHandle)
    if (pollHandle) clearInterval(pollHandle)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  return { codes }
}
