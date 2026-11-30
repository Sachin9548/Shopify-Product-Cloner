import { Router } from "express";
import { listStores, saveStore } from "../controllers/storeController.js";

const router = Router();
router.get("/", listStores);
router.post("/", saveStore);

export default router;