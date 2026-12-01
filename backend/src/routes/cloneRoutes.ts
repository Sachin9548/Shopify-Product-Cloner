import { Router } from "express";
import { cloneCollection, cloneSingleProduct, getJobStatus, listStoreJobs, resumeJob } from "../controllers/cloneController.js";

const router = Router();
router.post("/single", cloneSingleProduct);
router.post("/collection", cloneCollection);
router.get("/jobs", listStoreJobs);
router.get("/jobs/:jobId", getJobStatus);
router.post("/jobs/:jobId/resume", resumeJob);


export default router;