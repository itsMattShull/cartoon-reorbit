// /composables/useBattleBlitzSocket.js
// The connection to server/utils/battleBlitzSocket.js. Unlike the other game sockets it is not kept for
// the whole visit: only the Battle Blitz online screen uses it, and closes it when the page is left.
import { io } from 'socket.io-client'
import { useRuntimeConfig } from '#imports'

/** Call during setup: the runtime config is not available later, when the socket is opened. */
export function useBattleBlitzSocket() {
  const port = useRuntimeConfig().public.socketPort
  return () => io(
    import.meta.env.PROD ? undefined : `http://localhost:${port}`,
    { reconnectionDelayMax: 5000, withCredentials: true, forceNew: true }
  )
}
