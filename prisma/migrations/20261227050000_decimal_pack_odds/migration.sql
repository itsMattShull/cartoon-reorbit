-- Pack odds get 2 decimal places, so more than 100 cToons of one rarity can still total 100%.
-- Existing whole-number values convert unchanged.
ALTER TABLE "PackCtoonOption" ALTER COLUMN "weight" SET DATA TYPE DOUBLE PRECISION;
ALTER TABLE "PackRarityConfig" ALTER COLUMN "probabilityPercent" SET DATA TYPE DOUBLE PRECISION;
