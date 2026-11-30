import { Router } from "express";
import { cloneSingleProduct } from "../controllers/cloneController.js";

const router = Router();
router.post("/single", cloneSingleProduct);

export default router;