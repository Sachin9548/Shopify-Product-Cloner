import prisma from "../lib/prisma.js";

export class AuthReconnectRequiredError extends Error {
  shopDomain: string;
  constructor(shopDomain: string, message?: string) {
    super(
      message ||
        `Store "${shopDomain}" token expired and could not auto-refresh. Please reconnect store.`
    );
    this.name = "AuthReconnectRequiredError";
    this.shopDomain = shopDomain;
  }
}

export async function refreshStoreToken(shopDomain: string): Promise<string> {
  const store = await prisma.store.findUnique({ where: { shopDomain } });

  if (!store || !store.refreshToken) {
    throw new AuthReconnectRequiredError(
      shopDomain,
      `No refresh token for "${shopDomain}". Please reconnect store once.`
    );
  }

  const body = new URLSearchParams({
    client_id: store.clientId,
    client_secret: store.clientSecret,
    grant_type: "refresh_token",
    refresh_token: store.refreshToken,
  });

  const res = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error(`Refresh token failed for ${shopDomain}:`, text);
    throw new AuthReconnectRequiredError(shopDomain);
  }

  const data = (await res.json()) as {
    access_token: string;
    expires_in?: number;
    refresh_token?: string;
  };

  const tokenExpiresAt = data.expires_in
    ? new Date(Date.now() + data.expires_in * 1000)
    : null;

  await prisma.store.update({
    where: { shopDomain },
    data: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? store.refreshToken,
      tokenExpiresAt,
    },
  });

  return data.access_token;
}

export async function getValidAccessToken(shopDomain: string): Promise<string> {
  const store = await prisma.store.findUnique({ where: { shopDomain } });

  if (!store || !store.accessToken) {
    throw new AuthReconnectRequiredError(
      shopDomain,
      `Store "${shopDomain}" is not connected.`
    );
  }

  // Agar token expire hone me 2 minute se kam bache hain, to pehle hi refresh kar lo
  const twoMinutesMs = 2 * 60 * 1000;
  const isExpiringSoon =
    store.tokenExpiresAt &&
    store.tokenExpiresAt.getTime() - Date.now() < twoMinutesMs;

  if (isExpiringSoon) {
    return refreshStoreToken(shopDomain);
  }

  return store.accessToken;
}