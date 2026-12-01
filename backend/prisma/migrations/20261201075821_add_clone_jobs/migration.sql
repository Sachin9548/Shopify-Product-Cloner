-- CreateTable
CREATE TABLE "CloneJob" (
    "id" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "jobType" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "processedItems" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CloneJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CloneJobItem" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "pageNumber" INTEGER NOT NULL DEFAULT 1,
    "sourceHandle" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "productData" JSONB NOT NULL,
    "collectionIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "targetProductId" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CloneJobItem_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "CloneJobItem" ADD CONSTRAINT "CloneJobItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CloneJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
