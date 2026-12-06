-- Admin Auctions Administration tool: one row per reversed auction sale. The unique auctionId is what stops a sale
-- being reversed twice. New table only, so existing rows are untouched.

-- CreateTable
CREATE TABLE "AuctionReversal" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "adminUsername" TEXT,
    "reason" TEXT,
    "amount" INTEGER NOT NULL,
    "winnerId" TEXT NOT NULL,
    "winnerUsername" TEXT,
    "sellerId" TEXT NOT NULL,
    "sellerUsername" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuctionReversal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuctionReversal_auctionId_key" ON "AuctionReversal"("auctionId");

-- CreateIndex
CREATE INDEX "AuctionReversal_createdAt_idx" ON "AuctionReversal"("createdAt");

-- AddForeignKey
ALTER TABLE "AuctionReversal" ADD CONSTRAINT "AuctionReversal_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "Auction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
