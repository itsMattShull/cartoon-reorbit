-- CreateTable
CREATE TABLE "RoundUpIssue" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoundUpIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoundUpPage" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "imagePath" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "captionText" TEXT NOT NULL DEFAULT '',
    "captionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoundUpPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoundUpTextBox" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "xPercent" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "yPercent" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "widthPercent" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "heightPercent" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "fontSizePx" INTEGER NOT NULL DEFAULT 18,
    "color" TEXT NOT NULL DEFAULT '#ffffff',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoundUpTextBox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoundUpIssue_slug_key" ON "RoundUpIssue"("slug");

-- CreateIndex
CREATE INDEX "RoundUpIssue_active_issueDate_idx" ON "RoundUpIssue"("active", "issueDate");

-- CreateIndex
CREATE INDEX "RoundUpPage_issueId_sortOrder_idx" ON "RoundUpPage"("issueId", "sortOrder");

-- CreateIndex
CREATE INDEX "RoundUpTextBox_pageId_sortOrder_idx" ON "RoundUpTextBox"("pageId", "sortOrder");

-- AddForeignKey
ALTER TABLE "RoundUpPage" ADD CONSTRAINT "RoundUpPage_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "RoundUpIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundUpTextBox" ADD CONSTRAINT "RoundUpTextBox_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "RoundUpPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
