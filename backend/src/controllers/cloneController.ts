import type { Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { normalizeShopDomain } from "./storeController.js";
import { fetchSingleProduct } from "../services/shopifyFetcher.js";
import {
  TokenExpiredError,
  uploadProductToShopify,
} from "../services/shopifyUploader.js";
import { createAndStartCollectionJob, processCloneJob } from "../services/jobRunner.js";

export async function cloneSingleProduct(req: Request, res: Response) {
  try {
    const { shopDomain, productUrl } = req.body as {
      shopDomain?: string;
      productUrl?: string;
    };

    if (!shopDomain || !productUrl) {
      res.status(400).json({
        error: "shopDomain and productUrl are required",
      });
      return;
    }

    const cleanShop = normalizeShopDomain(shopDomain);
    const store = await prisma.store.findUnique({
      where: { shopDomain: cleanShop },
    });

    if (!store || !store.accessToken) {
      res.status(401).json({
        error: "Store is not connected. Please authorize first.",
        code: "NOT_CONNECTED",
      });
      return;
    }

    if (store.tokenExpiresAt && new Date() > store.tokenExpiresAt) {
      res.status(401).json({
        error: "Token expired. Please reconnect store.",
        code: "TOKEN_EXPIRED",
      });
      return;
    }

    // Step 1: Fetch & normalize source product JSON
    const normalizedProduct = await fetchSingleProduct(productUrl);

    // Step 2: Upload as DRAFT via GraphQL productSet (includes duplicate check)
    const uploadResult = await uploadProductToShopify(
      store.shopDomain,
      store.accessToken,
      normalizedProduct
    );

    res.status(200).json({
      ok: true,
      result: uploadResult,
      summary: {
        variantsCount: normalizedProduct.variants.length,
        imagesCount: normalizedProduct.images.length,
      },
    });
  } catch (error) {
    if (error instanceof TokenExpiredError) {
      res.status(401).json({
        error: error.message,
        code: "TOKEN_EXPIRED",
      });
      return;
    }

    const message =
      error instanceof Error ? error.message : "Failed to clone product";
    console.error("cloneSingleProduct error:", error);
    res.status(500).json({ error: message });
  }
}

export async function cloneCollection(req: Request, res: Response) {
  try {
    const { shopDomain, collectionUrl } = req.body as {
      shopDomain?: string;
      collectionUrl?: string;
    };

    if (!shopDomain || !collectionUrl) {
      res.status(400).json({
        error: "shopDomain and collectionUrl are required",
      });
      return;
    }

    const cleanShop = normalizeShopDomain(shopDomain);
    const store = await prisma.store.findUnique({
      where: { shopDomain: cleanShop },
    });

    if (!store || !store.accessToken) {
      res.status(401).json({
        error: "Store is not connected. Please authorize first.",
        code: "NOT_CONNECTED",
      });
      return;
    }

    if (store.tokenExpiresAt && new Date() > store.tokenExpiresAt) {
      res.status(401).json({
        error: "Token expired. Please reconnect store.",
        code: "TOKEN_EXPIRED",
      });
      return;
    }

    const result = await createAndStartCollectionJob(
      store.shopDomain,
      store.accessToken,
      collectionUrl
    );

    res.status(202).json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof TokenExpiredError) {
      res.status(401).json({ error: error.message, code: "TOKEN_EXPIRED" });
      return;
    }
    const message =
      error instanceof Error ? error.message : "Failed to start collection clone";
    console.error("cloneCollection error:", error);
    res.status(500).json({ error: message });
  }
}

export async function getJobStatus(req: Request, res: Response) {
  try {
    const jobId = String(req.params.jobId || "");
    const job = await prisma.cloneJob.findUnique({
      where: { id: jobId },
      include: {
        items: {
          where: { status: "FAILED" },
          select: {
            id: true,
            position: true,
            pageNumber: true,
            title: true,
            errorMessage: true,
          },
          orderBy: { position: "asc" },
        },
      },
    });

    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }

    res.json({ job });
  } catch (error) {
    console.error("getJobStatus error:", error);
    res.status(500).json({ error: "Failed to fetch job status" });
  }
}

export async function listStoreJobs(req: Request, res: Response) {
  try {
    const rawShop = req.query.shop;
    if (!rawShop || typeof rawShop !== "string") {
      res.status(400).json({ error: "Missing shop query param" });
      return;
    }

    const cleanShop = normalizeShopDomain(rawShop);
    const jobs = await prisma.cloneJob.findMany({
      where: { shopDomain: cleanShop },
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    res.json({ jobs });
  } catch (error) {
    console.error("listStoreJobs error:", error);
    res.status(500).json({ error: "Failed to fetch jobs" });
  }
}

export async function resumeJob(req: Request, res: Response) {
  try {
    const jobId = String(req.params.jobId || "");
    const job = await prisma.cloneJob.findUnique({ where: { id: jobId } });

    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }

    const store = await prisma.store.findUnique({
      where: { shopDomain: job.shopDomain },
    });

    if (!store || !store.accessToken) {
      res.status(401).json({
        error: "Store is not connected.",
        code: "NOT_CONNECTED",
      });
      return;
    }

    if (store.tokenExpiresAt && new Date() > store.tokenExpiresAt) {
      res.status(401).json({
        error: "Token still expired. Please reconnect store first.",
        code: "TOKEN_EXPIRED",
      });
      return;
    }

    void processCloneJob(job.id).catch((err) => {
      console.error(`Resume job ${job.id} error:`, err);
    });

    res.json({ ok: true, message: "Job resumed" });
  } catch (error) {
    console.error("resumeJob error:", error);
    res.status(500).json({ error: "Failed to resume job" });
  }
}

export async function deleteJob(req: Request, res: Response) {
  try {
    const jobId = String(req.params.jobId || "");
    await prisma.cloneJob.delete({ where: { id: jobId } });
    res.json({ ok: true, message: "Job and its product data deleted from DB" });
  } catch (error) {
    console.error("deleteJob error:", error);
    res.status(500).json({ error: "Failed to delete job" });
  }
}