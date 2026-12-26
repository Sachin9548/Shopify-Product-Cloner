import prisma from "../lib/prisma.js";
import {
  AuthReconnectRequiredError,
  getValidAccessToken,
} from "./tokenService.js";
import {
  fetchFilesPage,
  type ParsedShopifyFile,
  uploadNonVideoFilesBatch,
  uploadVideoToShopify,
} from "./shopifyFileMigrator.js";

const runningMigrationJobs = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createAndStartFileMigrationJob(
  oldShop: string,
  newShop: string
) {
  if (oldShop === newShop) {
    throw new Error("Old Store and New Store cannot be the same.");
  }

  // Verify both stores have valid/refreshable tokens before starting
  await getValidAccessToken(oldShop);
  await getValidAccessToken(newShop);

  // Clear stale NewStoreFile index for fresh accurate duplicate checking
  await prisma.newStoreFile.deleteMany({
    where: { shopDomain: newShop },
  });

  const job = await prisma.migrationJob.create({
    data: {
      oldShop,
      newShop,
      jobType: "FILES",
      phase: "INDEXING_NEW",
      status: "PROCESSING",
    },
  });

  void processFileMigrationJob(job.id).catch((err) => {
    console.error(`Migration job ${job.id} crashed:`, err);
  });

  return job;
}

export async function processFileMigrationJob(jobId: string): Promise<void> {
  if (runningMigrationJobs.has(jobId)) return;
  runningMigrationJobs.add(jobId);

  try {
    let job = await prisma.migrationJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    await prisma.migrationJob.update({
      where: { id: jobId },
      data: { status: "PROCESSING", errorMessage: null },
    });

    // ====================================================
    // PHASE 1: Index existing files on New Store (250/page)
    // ====================================================
    if (job.phase === "INDEXING_NEW") {
      let cursor = job.newCursor;

      while (true) {
        const page = await fetchFilesPage(job.newShop, cursor);

        if (page.files.length > 0) {
          await prisma.newStoreFile.createMany({
            data: page.files.map((f) => ({
              shopDomain: job!.newShop,
              filename: f.filename,
              fileId: f.id,
              url: f.url,
            })),
            skipDuplicates: true,
          });
        }

        cursor = page.endCursor;
        await prisma.migrationJob.update({
          where: { id: jobId },
          data: {
            newCursor: cursor,
            totalIndexed: { increment: page.files.length },
          },
        });

        if (!page.hasNextPage) {
          job = await prisma.migrationJob.update({
            where: { id: jobId },
            data: { phase: "MIGRATING_OLD" },
          });
          break;
        }

        await sleep(250);
      }
    }

    // ====================================================
    // PHASE 2: Stream Old Store files & upload missing ones
    // ====================================================
    if (job.phase === "MIGRATING_OLD") {
      let cursor = job.oldCursor;

      while (true) {
        const page = await fetchFilesPage(job.oldShop, cursor);
        console.log(`[Job ${jobId}] Old page scanned: ${page.files.length}, hasNextPage: ${page.hasNextPage}`);

        if (page.files.length > 0) {
          const filenames = Array.from(
            new Set(page.files.map((f) => f.filename))
          );

          const existingRows = await prisma.newStoreFile.findMany({
            where: {
              shopDomain: job.newShop,
              filename: { in: filenames },
            },
          });

          const existingMap = new Map<
            string,
            { fileId: string; url: string }
          >();
          for (const row of existingRows) {
            existingMap.set(row.filename, {
              fileId: row.fileId,
              url: row.url,
            });
          }

          const duplicateMappings: Array<{
            oldShop: string;
            newShop: string;
            oldFileId: string;
            newFileId: string;
            oldUrl: string;
            newUrl: string;
            filename: string;
            mediaType: string;
          }> = [];

          const toUploadNonVideo: ParsedShopifyFile[] = [];
          const toUploadVideos: ParsedShopifyFile[] = [];
          const seenInCurrentPage = new Set<string>();

          for (const file of page.files) {
            const match = existingMap.get(file.filename);
            if (match) {
              duplicateMappings.push({
                oldShop: job.oldShop,
                newShop: job.newShop,
                oldFileId: file.id,
                newFileId: match.fileId,
                oldUrl: file.url,
                newUrl: match.url,
                filename: file.filename,
                mediaType: file.mediaType,
              });
              continue;
            }

            if (seenInCurrentPage.has(file.filename)) {
              continue;
            }
            seenInCurrentPage.add(file.filename);

            if (file.mediaType === "VIDEO") {
              toUploadVideos.push(file);
            } else {
              toUploadNonVideo.push(file);
            }
          }

          // Save skipped duplicate mappings
          if (duplicateMappings.length > 0) {
            await prisma.fileMapping.createMany({
              data: duplicateMappings,
              skipDuplicates: true,
            });
            await prisma.migrationJob.update({
              where: { id: jobId },
              data: { skippedCount: { increment: duplicateMappings.length } },
            });
          }

          // Upload Images / GenericFiles / ExternalVideos in batches of 20
          for (let i = 0; i < toUploadNonVideo.length; i += 20) {
            const batch = toUploadNonVideo.slice(i, i + 20);
            const { succeeded, failed } = await uploadNonVideoFilesBatch(
              job.newShop,
              batch
            );

            if (succeeded.length > 0) {
              await prisma.newStoreFile.createMany({
                data: succeeded.map((s) => ({
                  shopDomain: job!.newShop,
                  filename: s.source.filename,
                  fileId: s.newFileId,
                  url: s.newUrl,
                })),
                skipDuplicates: true,
              });

              await prisma.fileMapping.createMany({
                data: succeeded.map((s) => ({
                  oldShop: job!.oldShop,
                  newShop: job!.newShop,
                  oldFileId: s.source.id,
                  newFileId: s.newFileId,
                  oldUrl: s.source.url,
                  newUrl: s.newUrl,
                  filename: s.source.filename,
                  mediaType: s.source.mediaType,
                })),
                skipDuplicates: true,
              });
            }

            const lastErr = failed[failed.length - 1]?.error;
            await prisma.migrationJob.update({
              where: { id: jobId },
              data: {
                uploadedCount: { increment: succeeded.length },
                failedCount: { increment: failed.length },
                ...(lastErr ? { errorMessage: lastErr } : {}),
              },
            });

            await sleep(300);
          }

          // Upload Videos 1-by-1 via stagedUploadsCreate
          for (const video of toUploadVideos) {
            try {
              const { newFileId, newUrl } = await uploadVideoToShopify(
                job.newShop,
                video
              );

              await prisma.newStoreFile.createMany({
                data: [
                  {
                    shopDomain: job.newShop,
                    filename: video.filename,
                    fileId: newFileId,
                    url: newUrl,
                  },
                ],
                skipDuplicates: true,
              });

              await prisma.fileMapping.createMany({
                data: [
                  {
                    oldShop: job.oldShop,
                    newShop: job.newShop,
                    oldFileId: video.id,
                    newFileId,
                    oldUrl: video.url,
                    newUrl,
                    filename: video.filename,
                    mediaType: video.mediaType,
                  },
                ],
                skipDuplicates: true,
              });

              await prisma.migrationJob.update({
                where: { id: jobId },
                data: { uploadedCount: { increment: 1 } },
              });
            } catch (videoErr) {
              const msg =
                videoErr instanceof Error
                  ? videoErr.message
                  : "Video upload failed";
              await prisma.migrationJob.update({
                where: { id: jobId },
                data: {
                  failedCount: { increment: 1 },
                  errorMessage: msg,
                },
              });
            }
            await sleep(300);
          }
        }

        cursor = page.endCursor;
        await prisma.migrationJob.update({
          where: { id: jobId },
          data: {
            oldCursor: cursor,
            totalScanned: { increment: page.files.length },
          },
        });

        if (!page.hasNextPage) {
          break;
        }

        await sleep(250);
      }
    }

    await prisma.migrationJob.update({
      where: { id: jobId },
      data: {
        phase: "COMPLETED",
        status: "COMPLETED",
      },
    });
  } catch (error) {
    if (error instanceof AuthReconnectRequiredError) {
      await prisma.migrationJob.update({
        where: { id: jobId },
        data: {
          status: "PAUSED_AUTH_EXPIRED",
          errorMessage: error.message,
        },
      });
      return;
    }

    const msg = error instanceof Error ? error.message : "Migration failed";
    console.error(`processFileMigrationJob ${jobId} error:`, error);
    await prisma.migrationJob.update({
      where: { id: jobId },
      data: {
        status: "FAILED",
        errorMessage: msg,
      },
    });
  } finally {
    runningMigrationJobs.delete(jobId);
  }
}

export function isMigrationJobRunning(jobId: string): boolean {
  return runningMigrationJobs.has(jobId);
}

export async function resumeInterruptedMigrationJobs(): Promise<void> {
  try {
    const stuckJobs = await prisma.migrationJob.findMany({
      where: { status: "PROCESSING" },
    });
    for (const job of stuckJobs) {
      if (!runningMigrationJobs.has(job.id)) {
        console.log(`Auto-resuming interrupted migration job: ${job.id}`);
        void processFileMigrationJob(job.id).catch((err) => {
          console.error(`Auto-resume failed for ${job.id}:`, err);
        });
      }
    }
  } catch (err) {
    console.error("Failed to check interrupted migration jobs:", err);
  }
}