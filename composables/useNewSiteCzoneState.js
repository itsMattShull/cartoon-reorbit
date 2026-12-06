export const useNewSiteCzoneState = () => useState('newSiteCzoneState', () => ({
  // The username whose cZone is currently loaded — set on every loadZone(), not just while
  // editing. Lets CzoneEdit.vue (which otherwise has no idea whose zone it's editing) pass
  // targetUsername along when it differs from the logged-in user — i.e. an admin editing the
  // Official account's cZone (see MyCzone.vue's own isAdminEditable wiring).
  targetUsername:     null,
  buildMode:          false,
  zones:              [{ background: '', toons: [] }],
  activeZone:         0,
  mainZoneIndex:      0,
  saving:             false,
  collection:         [],
  loadingCollection:  false,
  backgrounds:        [],
  loadingBackgrounds: false,
  activeDrag:         null,   // { ctoon: {...} } when dragging from CzoneEdit
  ghostX:             0,
  ghostY:             0,
}))
