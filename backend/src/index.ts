import "dotenv/config";
import express from "express";
import cors from "cors";
import storeRoutes from "./routes/storeRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import cloneRoutes from "./routes/cloneRoutes.js";
import migrateRoutes from "./routes/migrateRoutes.js";
import { resumeInterruptedMigrationJobs } from "./services/migrateJobRunner.js";
const app = express();
const PORT = process.env.PORT || 4000;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";

app.use(cors({ origin: FRONTEND_URL }));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", message: "Backend server is running" });
});

app.use("/api/stores", storeRoutes);
app.use("/auth", authRoutes);
app.use("/api/clone", cloneRoutes);
app.use("/api/migrate", migrateRoutes);

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  void resumeInterruptedMigrationJobs();
});
