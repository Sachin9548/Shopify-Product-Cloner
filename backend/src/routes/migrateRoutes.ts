import { Router } from "express";
import {
    cleanupMigrationData,
  deleteMigrationJob,
  getMigrationJob,
  listMigrationJobs,
  resumeMigrationJob,
  startFilesMigration,
} from "../controllers/migrateController.js";

const router = Router();

router.post("/files", startFilesMigration);
router.get("/jobs", listMigrationJobs);
router.get("/jobs/:jobId", getMigrationJob);
router.post("/jobs/:jobId/resume", resumeMigrationJob);
router.delete("/jobs/:jobId", deleteMigrationJob);

router.delete("/cleanup", cleanupMigrationData);

export default router;