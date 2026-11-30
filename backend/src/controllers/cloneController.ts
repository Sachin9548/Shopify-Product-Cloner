import type { Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { normalizeShopDomain } from "./storeController.js";
import { fetchSingleProduct } from "../services/shopifyFetcher.js";
import {
  TokenExpiredError,
  uploadProductToShopify,
} from "../services/shopifyUploader.js";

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