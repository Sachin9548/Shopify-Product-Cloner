import type { Request, Response } from "express";
import prisma from "../lib/prisma.js";
export const CLONER_SCOPES = "read_products,write_products";
export const MIGRATION_SCOPES =
  "read_products,write_products,read_files,write_files,read_metaobjects,write_metaobjects,read_metaobject_definitions,write_metaobject_definitions,read_content,write_content";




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
        scopes: true,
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
      scopes: store.scopes || CLONER_SCOPES,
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
    const { shopDomain, clientId, clientSecret, scopeMode } = req.body as {
      shopDomain?: string;
      clientId?: string;
      clientSecret?: string;
      scopeMode?: "cloner" | "migration";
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

    const scopes = scopeMode === "migration" ? MIGRATION_SCOPES : CLONER_SCOPES;


    const store = await prisma.store.upsert({
      where: { shopDomain: cleanDomain },
      update: {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        scopes,
      },
      create: {
        shopDomain: cleanDomain,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        scopes,
      },
      select: {
        id: true,
        shopDomain: true,
        createdAt: true,
        scopes: true,
      },
    });

    res.status(200).json({ store });
  } catch (error) {
    console.error("saveStore error:", error);
    res.status(500).json({ error: "Failed to save store credentials" });
  }
}
