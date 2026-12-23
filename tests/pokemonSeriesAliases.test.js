import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPokemonSeries, POKEMON_SERIES_ALIASES } from '../utils/pokemonSeriesAliases.js'

test('isPokemonSeries matches known aliases regardless of case/whitespace', () => {
  assert.equal(isPokemonSeries('Pokemon'), true)
  assert.equal(isPokemonSeries('  pokemon  '), true)
  assert.equal(isPokemonSeries('POKÉMON'), true)
  assert.equal(isPokemonSeries('Pokémon'), true)
})

test('isPokemonSeries is false for anything else, including null/blank', () => {
  assert.equal(isPokemonSeries('Dragon Ball Z'), false)
  assert.equal(isPokemonSeries(''), false)
  assert.equal(isPokemonSeries(null), false)
  assert.equal(isPokemonSeries(undefined), false)
})

test('POKEMON_SERIES_ALIASES stays the frozen, lowercase alias list isPokemonSeries checks against', () => {
  assert.deepEqual(POKEMON_SERIES_ALIASES, ['pokemon', 'pokémon'])
  assert.ok(Object.isFrozen(POKEMON_SERIES_ALIASES))
})
