// utils/pokemonSeriesAliases.js
// Shared "is this cToon a Pokémon" check — used by the Economy page's hidePokemon filter
// (server/utils/economyFilters.js) and the cZone builder's "hide Pokémon" toggle
// (components/newsite/CzoneEdit.vue). Zero imports so it's safe for both a server util and a
// client-bundled Vue component.
//
// `Ctoon.series` is nullable free text — the admin form is an <input> with a suggestion-only
// <datalist> (pages/admin/addCtoon.vue), and bulk edit writes it untrimmed
// (server/api/admin/ctoons/bulk-edit.post.js). Real rows therefore carry casing and whitespace
// drift, so match on a normalized alias list rather than `series === 'Pokemon'`.
export const POKEMON_SERIES_ALIASES = Object.freeze(['pokemon', 'pokémon'])

export function isPokemonSeries(series) {
  const normalized = (series || '').trim().toLowerCase()
  return POKEMON_SERIES_ALIASES.includes(normalized)
}
