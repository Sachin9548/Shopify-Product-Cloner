import { Router } from "express";
import { cloneCollection, cloneSingleProduct, deleteJob, getJobStatus, listStoreJobs, resumeJob } from "../controllers/cloneController.js";

const router = Router();
router.post("/single", cloneSingleProduct);
router.post("/collection", cloneCollection);
router.get("/jobs", listStoreJobs);
router.get("/jobs/:jobId", getJobStatus);
router.post("/jobs/:jobId/resume", resumeJob);
router.delete("/jobs/:jobId", deleteJob);


export default router;