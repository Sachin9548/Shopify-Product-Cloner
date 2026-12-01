import prisma from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { NormalizedProduct } from "../types/shopify.js";
import {
  fetchCollectionMeta,
  fetchPaginatedProducts,
  parseCollectionUrl,
} from "./shopifyFetcher.js";
import {
  TokenExpiredError,
  addProductToCollection,
  findOrCreateCollection,
  uploadProductToShopify,
} from "./shopifyUploader.js";

// Prevent same job from running twice in memory
const runningJobs = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createAndStartCollectionJob(
  shopDomain: string,
  accessToken: string,
  collectionUrl: string,
) {
  const { origin, handle } = parseCollectionUrl(collectionUrl);

  // 1. Source collection metadata fetch karo & target store me find/create karo
  const collectionMeta = await fetchCollectionMeta(origin, handle);
  const targetCollection = await findOrCreateCollection(
    shopDomain,
    accessToken,
    collectionMeta,
  );

  // 2. Saare pages ke products fetch karo (limit=250 loop)
  const fetchedItems = await fetchPaginatedProducts(
    `${origin}/collections/${handle}/products.json`,
  );

  if (fetchedItems.length === 0) {
    throw new Error("Is collection me koi public products nahi mile.");
  }

  // 3. DB me Job aur saare PENDING items ek saath save karo (Checkpoint!)
  const job = await prisma.cloneJob.create({
    data: {
      shopDomain,
      jobType: "COLLECTION",
      sourceUrl: collectionUrl.trim(),
      status: "PROCESSING",
      totalItems: fetchedItems.length,
    },
  });

  const allItems = fetchedItems.map((entry, idx) => ({
    jobId: job.id,
    position: idx + 1,
    pageNumber: entry.pageNumber,
    sourceHandle: entry.product.handle,
    title: entry.product.title,
    productData: JSON.parse(
      JSON.stringify(entry.product),
    ) as Prisma.InputJsonValue,
    collectionIds: [targetCollection.id],
    status: "PENDING",
  }));

  for (let i = 0; i < allItems.length; i += 100) {
    await prisma.cloneJobItem.createMany({
      data: allItems.slice(i, i + 100),
    });
  }

  // 4. Background loop start karo (HTTP request wait nahi karegi)
  void processCloneJob(job.id).catch((err) => {
    console.error(`Background job ${job.id} crashed:`, err);
  });

  return {
    jobId: job.id,
    collection: targetCollection,
    totalItems: fetchedItems.length,
  };
}

export async function processCloneJob(jobId: string): Promise<void> {
  if (runningJobs.has(jobId)) return;
  runningJobs.add(jobId);

  try {
    const job = await prisma.cloneJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    const store = await prisma.store.findUnique({
      where: { shopDomain: job.shopDomain },
    });

    if (!store || !store.accessToken) {
      await prisma.cloneJob.update({
        where: { id: jobId },
        data: {
          status: "PAUSED_TOKEN_EXPIRED",
          errorMessage: "Store is not connected. Please reconnect and resume.",
        },
      });
      return;
    }

    await prisma.cloneJob.update({
      where: { id: jobId },
      data: { status: "PROCESSING", errorMessage: null },
    });

    const pendingItems = await prisma.cloneJobItem.findMany({
      where: { jobId, status: "PENDING" },
      orderBy: { position: "asc" },
    });

    for (const item of pendingItems) {
      // Check expiry before uploading item
      if (store.tokenExpiresAt && new Date() > store.tokenExpiresAt) {
        await prisma.cloneJob.update({
          where: { id: jobId },
          data: {
            status: "PAUSED_TOKEN_EXPIRED",
            errorMessage: `Token expired at item #${item.position} (Page ${item.pageNumber}). Reconnect store and click Resume.`,
          },
        });
        return;
      }

      try {
        const product = item.productData as unknown as NormalizedProduct;
        const result = await uploadProductToShopify(
          store.shopDomain,
          store.accessToken,
          product,
          item.collectionIds,
        );

        if (result.status === "CREATED") {
          await prisma.cloneJobItem.update({
            where: { id: item.id },
            data: { status: "SUCCESS", targetProductId: result.productId },
          });
          await prisma.cloneJob.update({
            where: { id: jobId },
            data: {
              processedItems: { increment: 1 },
              successCount: { increment: 1 },
            },
          });
        } else {
          // Product pehle se store me tha -> fir bhi target collection me link kar do
          for (const colId of item.collectionIds) {
            await addProductToCollection(
              store.shopDomain,
              store.accessToken,
              colId,
              result.productId,
            );
          }

          await prisma.cloneJobItem.update({
            where: { id: item.id },
            data: {
              status: "SKIPPED_DUPLICATE",
              targetProductId: result.productId,
            },
          });
          await prisma.cloneJob.update({
            where: { id: jobId },
            data: {
              processedItems: { increment: 1 },
              skippedCount: { increment: 1 },
            },
          });
        }
      } catch (err) {
        if (err instanceof TokenExpiredError) {
          await prisma.cloneJob.update({
            where: { id: jobId },
            data: {
              status: "PAUSED_TOKEN_EXPIRED",
              errorMessage: `Token expired at item #${item.position} (Page ${item.pageNumber}). Reconnect store and click Resume.`,
            },
          });
          return;
        }

        const msg = err instanceof Error ? err.message : "Unknown upload error";
        await prisma.cloneJobItem.update({
          where: { id: item.id },
          data: { status: "FAILED", errorMessage: msg },
        });
        await prisma.cloneJob.update({
          where: { id: jobId },
          data: {
            processedItems: { increment: 1 },
            failedCount: { increment: 1 },
          },
        });
      }

      await sleep(350);
    }

    await prisma.cloneJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", errorMessage: null },
    });
  } catch (fatalError) {
    const msg = fatalError instanceof Error ? fatalError.message : "Job failed";
    await prisma.cloneJob.update({
      where: { id: jobId },
      data: { status: "FAILED", errorMessage: msg },
    });
  } finally {
    runningJobs.delete(jobId);
  }
}
