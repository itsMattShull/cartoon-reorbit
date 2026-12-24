import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { getPokemonBattleAssets } from '@/server/utils/pokemonBattleAssets'
import { getOgGtoonsConfig } from '@/server/utils/ogGtoonsConfig'
import { getClashConfig } from '@/server/utils/clashConfig'
import { CLASSIC_GAMES } from '@/utils/classicGames'
import { enabledClassicGames } from '@/server/utils/classicGameClaims'

export default defineEventHandler(async () => {
  const cfg = await db.globalGameConfig.findUnique({
    where: { id: 'singleton' },
    select: {
      gameTileWinballImagePath:      true,
      gameTileLottoImagePath:        true,
      gameTileWinwheelImagePath:     true,
      gameTileClashImagePath:        true,
      gameTileTkoImagePath:          true,
      gameTileReorbitmatchImagePath: true,
      gameTileTowerImagePath:        true,
      gameTileReorbitmemoryImagePath: true,
      gameTileGuessctoonImagePath:   true,
      gameTileAsteroidImagePath:     true,
      gameTileFlappyImagePath:       true,
      gameTileBlackjackImagePath:    true,
      gameTileEdrpsImagePath:        true,
      gameTileFruitsamuraiImagePath: true,
      gameTilePokemonbattleImagePath: true,
      gameTileGtoonsclassicImagePath: true,
      ...Object.fromEntries(CLASSIC_GAMES.map(g => [g.tileColumn, true]))
    }
  })

  // A game an admin has switched off is reported separately from its tile, because an absent
  // tile only means "no image uploaded" -- GamesHome still renders a text tile in that case,
  // which would leave a switched-off game plainly visible.
  const { config } = await getPokemonBattleAssets()
  const og = await getOgGtoonsConfig()
  // gtoonsclassic is hidden either when an admin has explicitly switched off its Games page
  // tile (ogGtoonsGamesPageVisible), or — same as before that flag existed — once every
  // functional section is closed, matching the hub page itself, which shows an "unavailable"
  // notice rather than an empty shell whenever a section is still open.
  const ogGtoonsFunctionallyOpen = og.matchmakingEnabled || og.gameEnabled || og.deckBuildingEnabled || og.leaderboardEnabled
  const clash = await getClashConfig()
  // The classic games start off: no config row means hidden.
  const classicOn = new Set((await enabledClassicGames(db)).map(g => g.gameName))

  const hidden = [
    ...CLASSIC_GAMES.filter(g => !classicOn.has(g.gameName)).map(g => g.tileSlot),
    ...(clash.hidden ? ['clash'] : []),
    ...(config.enabled ? [] : ['pokemonbattle']),
    ...(og.gamesPageVisible && ogGtoonsFunctionallyOpen ? [] : ['gtoonsclassic'])
  ]

  return {
    hidden,
    winball:      cfg?.gameTileWinballImagePath      ?? null,
    lotto:        cfg?.gameTileLottoImagePath        ?? null,
    winwheel:     cfg?.gameTileWinwheelImagePath     ?? null,
    clash:        cfg?.gameTileClashImagePath        ?? null,
    tko:          cfg?.gameTileTkoImagePath          ?? null,
    reorbitmatch: cfg?.gameTileReorbitmatchImagePath ?? null,
    tower:        cfg?.gameTileTowerImagePath        ?? null,
    reorbitmemory: cfg?.gameTileReorbitmemoryImagePath ?? null,
    guessctoon:   cfg?.gameTileGuessctoonImagePath    ?? null,
    asteroid:     cfg?.gameTileAsteroidImagePath      ?? null,
    flappy:       cfg?.gameTileFlappyImagePath        ?? null,
    blackjack:    cfg?.gameTileBlackjackImagePath     ?? null,
    edrps:        cfg?.gameTileEdrpsImagePath         ?? null,
    fruitsamurai: cfg?.gameTileFruitsamuraiImagePath  ?? null,
    pokemonbattle: cfg?.gameTilePokemonbattleImagePath ?? null,
    gtoonsclassic: cfg?.gameTileGtoonsclassicImagePath ?? null,
    ...Object.fromEntries(CLASSIC_GAMES.map(g => [g.tileSlot, cfg?.[g.tileColumn] ?? null]))
  }
})
