-- Per-game, admin-set match payouts for the head-to-head games (see GameConfig in schema.prisma).
ALTER TABLE "GameConfig"
  ADD COLUMN IF NOT EXISTS "matchPvpWinPoints"  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "matchPvpLossPoints" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "matchBotWinPoints"  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "matchBotLossPoints" INTEGER NOT NULL DEFAULT 0;

-- One-time carry-over, so this deploy does not change what any game pays. Until now the code paid
-- TKO, gToons Clash, OG gToons and Ed, Edd n Eddy RPS a fixed share of the daily games pool: the
-- whole pool for a win, for a loss against another player, and half of it for a loss against the
-- computer. Those amounts are written here as plain numbers, worked out from the pool cap as it
-- stands today; from now on they are whatever an admin types on the game's admin tab.
UPDATE "GameConfig" g
   SET "matchPvpWinPoints"  = c."dailyPointLimit",
       "matchPvpLossPoints" = c."dailyPointLimit",
       "matchBotWinPoints"  = c."dailyPointLimit",
       "matchBotLossPoints" = c."dailyPointLimit" / 2
  FROM "GlobalGameConfig" c
 WHERE c."id" = 'singleton'
   AND g."gameName" IN ('TKO', 'Clash', 'OgGtoons', 'EdRps');

-- Pokemon paid its winner "points per win" and its loser nothing; it has no computer opponent on
-- the server.
UPDATE "GameConfig"
   SET "matchPvpWinPoints" = GREATEST(COALESCE("pointsPerWin", 0), 0)
 WHERE "gameName" = 'PokemonBattle';
