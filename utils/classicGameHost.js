// utils/classicGameHost.js
//
// Runs a classic game inside an element of the current page, and takes it out again. The games were
// written to own a whole page, so each is handed stand-ins for `window` and `document` that keep it
// inside its element and remember what has to be undone. Browser only.

// Events a game listens to on the whole page that must only come from its own box, or it would
// block scrolling and menus across the site.
const BOX_EVENTS = ['pointerdown', 'pointerup', 'touchstart', 'touchmove', 'contextmenu']

// Keys pressed while one of these has focus, outside the game, belong to the site.
const SITE_CONTROLS = 'input, textarea, select, button, a[href], [contenteditable]:not([contenteditable="false"]), [role="button"], [role="dialog"]'

// The game engine adds its own lowercase methods (tostring, indexof, …) to these.
const BUILTINS = [Object, Function, Array, String, Number, Boolean, Date]

const loading = new Map()
let active = null

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.onload = resolve
    script.onerror = () => {
      script.remove()
      reject(new Error(`Could not load ${src}`))
    }
    document.head.appendChild(script)
  })
}

/** Fetches a game's code and data. The code is loaded once per visit to the site. */
export async function fetchClassicGame(slug) {
  if (!loading.has(slug)) {
    loading.set(slug, loadScript(`/classic-games/${slug}.js`).catch((err) => {
      loading.delete(slug)
      throw err
    }))
  }
  await loading.get(slug)
  const game = window.reorbitClassicGames[slug]
  const data = {}
  await Promise.all(game.data.map(async (id) => {
    const res = await fetch(`/classic-games/${slug}/${id}.json`)
    if (!res.ok) throw new Error(`Could not load ${slug}/${id}.json`)
    data[id] = await res.text()
  }))
  return { game, data }
}

/** Remembers what the built-ins hold now, and returns a function that removes anything added since. */
export function guardBuiltins() {
  const before = BUILTINS.map(type => new Set(Object.getOwnPropertyNames(type.prototype)))
  return () => {
    BUILTINS.forEach((type, i) => {
      for (const name of Object.getOwnPropertyNames(type.prototype)) {
        if (!before[i].has(name)) delete type.prototype[name]
      }
    })
  }
}

/**
 * Starts a loaded game in `box`, whose markup is components/newsite/ClassicGame.vue.
 * Returns { handle, destroy }. Only one game runs at a time.
 */
export function startClassicGame({ game, data }, box) {
  active?.destroy()

  const restoreBuiltins = guardBuiltins()
  const cleanups = []
  const resizers = new Set()
  let alive = true
  let handle = null

  const listen = (target, type, fn, options) => {
    target.addEventListener(type, fn, options)
    cleanups.push(() => target.removeEventListener(type, fn, options))
  }
  const resize = () => {
    if (alive) resizers.forEach(fn => fn())
  }
  const fromSite = target =>
    target instanceof Element && !box.contains(target) && !!target.closest(SITE_CONTROLS)

  // The game cancels the click that would move focus, so take focus off the site's control here.
  listen(box, 'pointerdown', () => {
    const focused = document.activeElement
    if (focused && !box.contains(focused)) focused.blur?.()
  }, true)

  const env = {
    addEventListener(type, fn, options) {
      if (type === 'resize') resizers.add(fn)
      else if (type === 'keydown') listen(window, type, (e) => { if (!fromSite(e.target)) fn(e) }, options)
      else listen(BOX_EVENTS.includes(type) ? box : window, type, fn, options)
    },
    document: {
      getElementById: id => (id in data ? { textContent: data[id] } : box.querySelector(`#${id}`)),
      addEventListener: (type, fn, options) => listen(BOX_EVENTS.includes(type) ? box : document, type, fn, options),
      createElement: name => document.createElement(name),
      documentElement: box,
      body: box,
      get hidden() { return document.hidden },
      get activeElement() { return document.activeElement },
      get fullscreenElement() { return document.fullscreenElement },
      hasFocus: () => document.hasFocus(),
      exitFullscreen: () => document.exitFullscreen()
    },
    window: {
      AudioContext: window.AudioContext,
      webkitAudioContext: window.webkitAudioContext,
      // The site is drawn scaled to fit; include that so the canvas stays sharp.
      get devicePixelRatio() {
        const scale = box.clientWidth ? box.getBoundingClientRect().width / box.clientWidth : 1
        return (window.devicePixelRatio || 1) * scale
      },
      focus() {},
      HOLD: false,
      // Battle Blitz's online play puts a shared random number source here.
      RND: null
    },
    requestAnimationFrame: fn => window.requestAnimationFrame((time) => { if (alive) fn(time) }),
    setTimeout(fn, ms) {
      const id = window.setTimeout(() => { if (alive) fn() }, ms)
      cleanups.push(() => window.clearTimeout(id))
      return id
    },
    get innerWidth() { return box.clientWidth },
    get innerHeight() { return box.clientHeight }
  }

  const session = {
    get handle() { return handle },
    destroy() {
      if (!alive) return
      alive = false
      try {
        handle?.stop()
      } catch (err) {
        console.error('[classic-game] stop failed', err)
      }
      cleanups.forEach(undo => undo())
      if (document.fullscreenElement === box) document.exitFullscreen().catch(() => {})
      restoreBuiltins()
      if (active === session) active = null
    }
  }

  try {
    handle = game.start(env)
  } catch (err) {
    session.destroy()
    throw err
  }

  const observer = new ResizeObserver(resize)
  observer.observe(box)
  cleanups.push(() => observer.disconnect())
  listen(window, 'resize', resize)

  active = session
  return session
}
