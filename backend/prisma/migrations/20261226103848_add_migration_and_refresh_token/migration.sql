-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "refreshToken" TEXT,
ADD COLUMN     "scopes" TEXT;

-- CreateTable
CREATE TABLE "MigrationJob" (
    "id" TEXT NOT NULL,
    "oldShop" TEXT NOT NULL,
    "newShop" TEXT NOT NULL,
    "jobType" TEXT NOT NULL DEFAULT 'FILES',
    "phase" TEXT NOT NULL DEFAULT 'INDEXING_NEW',
    "status" TEXT NOT NULL DEFAULT 'PROCESSING',
    "newCursor" TEXT,
    "oldCursor" TEXT,
    "totalIndexed" INTEGER NOT NULL DEFAULT 0,
    "totalScanned" INTEGER NOT NULL DEFAULT 0,
    "uploadedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MigrationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewStoreFile" (
    "id" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NewStoreFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileMapping" (
    "id" TEXT NOT NULL,
    "oldShop" TEXT NOT NULL,
    "newShop" TEXT NOT NULL,
    "oldFileId" TEXT NOT NULL,
    "newFileId" TEXT NOT NULL,
    "oldUrl" TEXT NOT NULL,
    "newUrl" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NewStoreFile_shopDomain_filename_key" ON "NewStoreFile"("shopDomain", "filename");

-- CreateIndex
CREATE UNIQUE INDEX "FileMapping_oldShop_newShop_oldFileId_key" ON "FileMapping"("oldShop", "newShop", "oldFileId");
