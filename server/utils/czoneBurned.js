// Whether a burned copy's saved cZone placement should survive a cZone load. Burned copies are never
// displayed either way; this only decides whether the placement is also deleted from the layout.
//
// A Holiday Item is burned BEFORE its prize is minted, and the holiday worker then swaps the prize into
// the box's placement. A failed open is un-burned by reconcileHolidayRedemptions. Deleting the placement
// in either window would lose the spot for good.

const SETTLE_MS = 10 * 60 * 1000 // same allowance the reconcile cron gives an open to finish

export function keepBurnedCzoneSlot (uc, now = Date.now()) {
  if (!uc?.burnedAt) return false
  if (now - new Date(uc.burnedAt).getTime() < SETTLE_MS) return true
  const unfinishedOpen = !!uc.ctoon?.holidayItems?.length && !uc.holidayRedemptionAsSource
  return unfinishedOpen
}
