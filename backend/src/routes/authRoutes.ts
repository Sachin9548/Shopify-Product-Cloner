import { Router } from "express";
import { authCallback, installApp, testShop } from "../controllers/authController.js";

const router = Router();
router.get("/install", installApp);
router.get("/callback", authCallback);
router.get("/test-shop", testShop);

export default router;