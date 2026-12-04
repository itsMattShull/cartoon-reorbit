-- Per-pack switch for auto-balanced odds: the server sets the pack's per-cToon weights and per-rarity chances from
-- how many of each cToon are left to mint, so everything in the pack sells out together. Defaults to false so every
-- existing pack keeps the odds an admin set by hand; it is turned on per pack on the create/edit pack page.
ALTER TABLE "Pack" ADD COLUMN IF NOT EXISTS "autoOdds" BOOLEAN NOT NULL DEFAULT false;
