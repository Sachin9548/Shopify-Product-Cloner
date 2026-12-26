import type { Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { normalizeShopDomain } from "./storeController.js";
import { AuthReconnectRequiredError } from "../services/tokenService.js";
import {
  createAndStartFileMigrationJob,
  isMigrationJobRunning,
  processFileMigrationJob,
} from "../services/migrateJobRunner.js";

// isMigrationJobRunning import karo aur getMigrationJob me return karo:
// res.json({ job, isRunningInMemory: isMigrationJobRunning(job.id) });

export async function startFilesMigration(req: Request, res: Response) {
  try {
    const { oldShop, newShop } = req.body as {
      oldShop?: string;
      newShop?: string;
    };

    if (!oldShop || !newShop) {
      res.status(400).json({ error: "oldShop and newShop are required" });
      return;
    }

    const cleanOld = normalizeShopDomain(oldShop);
    const cleanNew = normalizeShopDomain(newShop);

    const job = await createAndStartFileMigrationJob(cleanOld, cleanNew);
    res.status(202).json({ ok: true, job });
  } catch (error) {
    if (error instanceof AuthReconnectRequiredError) {
      res.status(401).json({
        error: error.message,
        code: "RECONNECT_REQUIRED",
        shopDomain: error.shopDomain,
      });
      return;
    }
    const message =
      error instanceof Error ? error.message : "Failed to start file migration";
    console.error("startFilesMigration error:", error);
    res.status(500).json({ error: message });
  }
}

export async function getMigrationJob(req: Request, res: Response) {
  try {
    const jobId = String(req.params.jobId || "");
    const job = await prisma.migrationJob.findUnique({ where: { id: jobId } });
    if (!job) {
      res.status(404).json({ error: "Migration job not found" });
      return;
    }
    res.json({ job, isRunningInMemory: isMigrationJobRunning(job.id) });
  } catch (error) {
    console.error("getMigrationJob error:", error);
    res.status(500).json({ error: "Failed to fetch migration job" });
  }
}

export async function listMigrationJobs(_req: Request, res: Response) {
  try {
    const jobs = await prisma.migrationJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    res.json({ jobs });
  } catch (error) {
    console.error("listMigrationJobs error:", error);
    res.status(500).json({ error: "Failed to list migration jobs" });
  }
}

export async function resumeMigrationJob(req: Request, res: Response) {
  try {
    const jobId = String(req.params.jobId || "");
    const job = await prisma.migrationJob.findUnique({ where: { id: jobId } });
    if (!job) {
      res.status(404).json({ error: "Migration job not found" });
      return;
    }

    void processFileMigrationJob(job.id).catch((err) => {
      console.error(`Resume migration job ${job.id} error:`, err);
    });

    res.json({ ok: true, message: "Migration job resumed" });
  } catch (error) {
    console.error("resumeMigrationJob error:", error);
    res.status(500).json({ error: "Failed to resume migration job" });
  }
}

export async function deleteMigrationJob(req: Request, res: Response) {
  try {
    const jobId = String(req.params.jobId || "");
    await prisma.migrationJob.delete({ where: { id: jobId } });
    res.json({ ok: true });
  } catch (error) {
    console.error("deleteMigrationJob error:", error);
    res.status(500).json({ error: "Failed to delete migration job" });
  }
}


export async function cleanupMigrationData(req: Request, res: Response) {
  try {
    const rawOld = req.query.oldShop;
    const rawNew = req.query.newShop;

    if (typeof rawOld !== "string" || typeof rawNew !== "string") {
      res.status(400).json({ error: "oldShop and newShop are required" });
      return;
    }

    const oldShop = normalizeShopDomain(rawOld);
    const newShop = normalizeShopDomain(rawNew);

    const [deletedNewFiles, deletedMappings, deletedJobs] = await Promise.all([
      prisma.newStoreFile.deleteMany({ where: { shopDomain: newShop } }),
      prisma.fileMapping.deleteMany({ where: { oldShop, newShop } }),
      prisma.migrationJob.deleteMany({ where: { oldShop, newShop } }),
    ]);

    res.json({
      ok: true,
      deleted: {
        newStoreFiles: deletedNewFiles.count,
        fileMappings: deletedMappings.count,
        jobs: deletedJobs.count,
      },
    });
  } catch (error) {
    console.error("cleanupMigrationData error:", error);
    res.status(500).json({ error: "Failed to clean up migration data" });
  }
}