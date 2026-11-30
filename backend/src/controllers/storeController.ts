import type { Request, Response } from "express";
import prisma from "../lib/prisma.js";

export function normalizeShopDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
}

export async function listStores(_req: Request, res: Response) {
  try {
    const stores = await prisma.store.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        shopDomain: true,
        accessToken: true,
        tokenExpiresAt: true,
        createdAt: true,
      },
    });

    const safeStores = stores.map((store) => ({
      id: store.id,
      shopDomain: store.shopDomain,
      isConnected: Boolean(store.accessToken),
      isTokenExpired: store.tokenExpiresAt
        ? new Date() > store.tokenExpiresAt
        : false,
      tokenExpiresAt: store.tokenExpiresAt,
      createdAt: store.createdAt,
    }));

    res.json({ stores: safeStores });
  } catch (error) {
    console.error("listStores error:", error);
    res.status(500).json({ error: "Failed to fetch stores" });
  }
}

export async function saveStore(req: Request, res: Response) {
  try {
    const { shopDomain, clientId, clientSecret } = req.body as {
      shopDomain?: string;
      clientId?: string;
      clientSecret?: string;
    };

    if (!shopDomain || !clientId || !clientSecret) {
      res.status(400).json({
        error: "shopDomain, clientId, and clientSecret are required",
      });
      return;
    }

    const cleanDomain = normalizeShopDomain(shopDomain);
    if (!cleanDomain.endsWith(".myshopify.com")) {
      res.status(400).json({
        error: "Store domain must end with .myshopify.com",
      });
      return;
    }

    const store = await prisma.store.upsert({
      where: { shopDomain: cleanDomain },
      update: {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
      },
      create: {
        shopDomain: cleanDomain,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
      },
      select: {
        id: true,
        shopDomain: true,
        createdAt: true,
      },
    });

    res.status(200).json({ store });
  } catch (error) {
    console.error("saveStore error:", error);
    res.status(500).json({ error: "Failed to save store credentials" });
  }
}