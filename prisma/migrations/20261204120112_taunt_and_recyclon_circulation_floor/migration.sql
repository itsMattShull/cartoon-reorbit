-- AlterEnum
ALTER TYPE "CMoonSpecialAttackEffectType" ADD VALUE 'TAUNT';

-- AlterTable
ALTER TABLE "ReOrbitRecyclonConfig" ADD COLUMN     "circulationFloor" INTEGER NOT NULL DEFAULT 400;
