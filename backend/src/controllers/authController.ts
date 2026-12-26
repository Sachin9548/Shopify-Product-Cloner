import type { Request, Response } from "express";
import crypto from "node:crypto";
import prisma from "../lib/prisma.js";
import { CLONER_SCOPES, normalizeShopDomain } from "./storeController.js";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:4000";
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";
const SHOPIFY_SCOPES = "read_products,write_products";
const SHOPIFY_API_VERSION = "2026-10";

// Temporary state store (CSRF protection during OAuth)
const oauthStates = new Map<string, { shop: string; createdAt: number }>();

export async function installApp(req: Request, res: Response) {
  try {
    const rawShop = req.query.shop;
    if (!rawShop || typeof rawShop !== "string") {
      res.status(400).send("Missing shop query parameter");
      return;
    }

    const shop = normalizeShopDomain(rawShop);
    const store = await prisma.store.findUnique({
      where: { shopDomain: shop },
    });

    if (!store) {
      res.status(404).send("Store credentials not found. Save store first.");
      return;
    }

    const scopes = store.scopes || CLONER_SCOPES;

    const state = crypto.randomBytes(16).toString("hex");
    oauthStates.set(state, { shop, createdAt: Date.now() });

    const redirectUri = `${BACKEND_URL}/auth/callback`;
    const installUrl =
      `https://${shop}/admin/oauth/authorize` +
      `?client_id=${encodeURIComponent(store.clientId)}` +
      `&scope=${encodeURIComponent(scopes)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(state)}`;

    res.redirect(installUrl);
  } catch (error) {
    console.error("installApp error:", error);
    res.status(500).send("Failed to start Shopify OAuth");
  }
}

export async function authCallback(req: Request, res: Response) {
  try {
    const { shop: rawShop, code, hmac, state } = req.query;

    if (
      typeof rawShop !== "string" ||
      typeof code !== "string" ||
      typeof hmac !== "string" ||
      typeof state !== "string"
    ) {
      res.status(400).send("Invalid OAuth callback parameters");
      return;
    }

    const shop = normalizeShopDomain(rawShop);

    // 1. State check
    const savedState = oauthStates.get(state);
    if (!savedState || savedState.shop !== shop) {
      res.status(403).send("Invalid or expired OAuth state");
      return;
    }
    oauthStates.delete(state);

    // 2. Store credentials DB se lao
    const store = await prisma.store.findUnique({
      where: { shopDomain: shop },
    });
    if (!store) {
      res.status(404).send("Store not registered");
      return;
    }

    // 3. HMAC Verification
    const sortedParams = Object.keys(req.query)
      .filter((key) => key !== "hmac" && key !== "signature")
      .sort()
      .map((key) => {
        const val = req.query[key];
        const strVal = Array.isArray(val) ? String(val[0]) : String(val ?? "");
        return `${key}=${strVal}`;
      })
      .join("&");

    const generatedHmac = crypto
      .createHmac("sha256", store.clientSecret)
      .update(sortedParams)
      .digest("hex");

    const genBuf = Buffer.from(generatedHmac, "utf8");
    const reqBuf = Buffer.from(hmac, "utf8");
    if (
      genBuf.length !== reqBuf.length ||
      !crypto.timingSafeEqual(genBuf, reqBuf)
    ) {
      res.status(403).send("HMAC verification failed");
      return;
    }

    // 4. Exchange code for Access Token
    const tokenRes = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: store.clientId,
        client_secret: store.clientSecret,
        code,
        expiring: 1,
      }),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      console.error("Shopify token exchange failed:", errText);
      res.status(500).send("Failed to exchange access token with Shopify");
      return;
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      expires_in?: number;
      refresh_token?: string;
    };

    const tokenExpiresAt = tokenData.expires_in
      ? new Date(Date.now() + tokenData.expires_in * 1000)
      : null;

    await prisma.store.update({
      where: { shopDomain: shop },
      data: {
        accessToken: tokenData.access_token,
        tokenExpiresAt,
        refreshToken: tokenData.refresh_token ?? null,
      },
    });

    // Frontend par wapas redirect karo success indicator ke saath
    res.redirect(`${FRONTEND_URL}/?connected=${encodeURIComponent(shop)}`);
  } catch (error) {
    console.error("authCallback error:", error);
    res.status(500).send("OAuth callback error");
  }
}

export async function testShop(req: Request, res: Response) {
  try {
    const rawShop = req.query.shop;
    if (!rawShop || typeof rawShop !== "string") {
      res.status(400).json({ error: "Missing shop parameter" });
      return;
    }

    const shop = normalizeShopDomain(rawShop);
    const store = await prisma.store.findUnique({
      where: { shopDomain: shop },
    });

    if (!store || !store.accessToken) {
      res.status(401).json({
        error: "Store not connected. Please authorize first.",
        code: "NOT_CONNECTED",
      });
      return;
    }

    const gqlRes = await fetch(
      `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": store.accessToken,
        },
        body: JSON.stringify({
          query: `
            query {
              shop {
                name
                myshopifyDomain
                currencyCode
              }
            }
          `,
        }),
      },
    );

    if (gqlRes.status === 401) {
      res.status(401).json({
        error: "Token expired. Please reconnect store.",
        code: "TOKEN_EXPIRED",
      });
      return;
    }

    const gqlData = await gqlRes.json();
    res.json({ ok: true, shop: gqlData?.data?.shop });
  } catch (error) {
    console.error("testShop error:", error);
    res.status(500).json({ error: "Failed to test Shopify connection" });
  }
}
