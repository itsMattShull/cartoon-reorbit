// Module-level singleton — stores function references from the mounted MyCzone instance
const _actions = { save: null, clearZone: null, refreshZone: null }

export const useCzoneActions = () => ({
  register: (save, clearZone, refreshZone) => {
    _actions.save = save
    _actions.clearZone = clearZone
    _actions.refreshZone = refreshZone
  },
  unregister: () => {
    _actions.save = null
    _actions.clearZone = null
    _actions.refreshZone = null
  },
  save: () => _actions.save?.(),
  clearZone: () => _actions.clearZone?.(),
  // Re-fetches the currently-viewed zone's data in place (same zone tab stays active) — used by
  // CzoneEdit.vue after equipping a per-zone border/glow, so the new choice (and its resolved
  // style) comes from the one place that already knows how to reload it: MyCzone.vue's own
  // loadZone, the same call its own "cZone Options" picker already makes.
  refreshZone: () => _actions.refreshZone?.(),
})
