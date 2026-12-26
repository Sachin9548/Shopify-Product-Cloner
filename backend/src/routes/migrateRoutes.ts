import { Router } from "express";
import {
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

export default router;