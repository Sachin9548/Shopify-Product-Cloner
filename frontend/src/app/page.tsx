"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type StoreItem = {
  id: string;
  shopDomain: string;
  isConnected: boolean;
  isTokenExpired: boolean;
  tokenExpiresAt: string | null;
  scopes: string | null;
  createdAt: string;
};

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

export default function ConnectStorePage() {
  const [shopDomain, setShopDomain] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [scopeMode, setScopeMode] = useState<"cloner" | "migration">("cloner");
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, string>>({});

  async function fetchStores() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/stores`);
      const data = await res.json();
      if (res.ok) {
        setStores(data.stores || []);
      }
    } catch {
      setErrorMessage("Backend se connect nahi ho pa raha. Check server.");
    }
  }

  useEffect(() => {
    fetchStores();
    const params = new URLSearchParams(window.location.search);
    const connectedShop = params.get("connected");
    if (connectedShop) {
      setStatusMessage(`Store "${connectedShop}" successfully connected!`);
      window.history.replaceState({}, "", "/");
    }
  }, []);

  async function handleSaveAndConnect(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setLoading(true);

    try {
      const res = await fetch(`${BACKEND_URL}/api/stores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopDomain,
          clientId,
          clientSecret,
          scopeMode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Failed to save store");
        setLoading(false);
        return;
      }

      window.location.href = `${BACKEND_URL}/auth/install?shop=${encodeURIComponent(
        data.store.shopDomain
      )}`;
    } catch {
      setErrorMessage("Network error while saving store.");
      setLoading(false);
    }
  }

  async function handleTestConnection(domain: string) {
    setTestResult((prev) => ({ ...prev, [domain]: "Testing..." }));
    try {
      const res = await fetch(
        `${BACKEND_URL}/auth/test-shop?shop=${encodeURIComponent(domain)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setTestResult((prev) => ({
          ...prev,
          [domain]: `Error: ${data.error || "Connection failed"}`,
        }));
        return;
      }
      setTestResult((prev) => ({
        ...prev,
        [domain]: `Connected: ${data.shop?.name} (${data.shop?.currencyCode})`,
      }));
    } catch {
      setTestResult((prev) => ({ ...prev, [domain]: "Network error" }));
    }
  }

  function handleReconnect(domain: string) {
    window.location.href = `${BACKEND_URL}/auth/install?shop=${encodeURIComponent(
      domain
    )}`;
  }

  return (
    <main className="min-h-screen bg-slate-50 py-10 px-4 text-slate-900">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Shopify Product Cloner</h1>
            <p className="text-sm text-slate-600 mt-1">
              Store connect karein — Public Cloner ya Full Store Migration use
              karne ke liye.
            </p>
          </div>
          <Link
            href="/migrate"
            className="px-4 py-2 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 text-center"
          >
            Store Migration (API-to-API) →
          </Link>
        </div>

        {statusMessage && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
            {errorMessage}
          </div>
        )}

        {/* Connect Store Form */}
        <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <h2 className="text-lg font-semibold mb-4">Connect New Store</h2>
          <form onSubmit={handleSaveAndConnect} className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">
                Shopify Store Domain
              </label>
              <input
                type="text"
                required
                placeholder="my-test-store.myshopify.com"
                value={shopDomain}
                onChange={(e) => setShopDomain(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Client ID</label>
              <input
                type="text"
                required
                placeholder="Shopify App Client ID"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Client Secret
              </label>
              <input
                type="password"
                required
                placeholder="Shopify App Client Secret"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                App Permissions (Scope Mode)
              </label>
              <select
                value={scopeMode}
                onChange={(e) =>
                  setScopeMode(e.target.value as "cloner" | "migration")
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="cloner">
                  Public Cloner Only (read_products, write_products)
                </option>
                <option value="migration">
                  Full Store Migration (Products + Files + Metaobjects + Content)
                </option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? "Redirecting to Shopify..." : "Save & Connect Shopify"}
            </button>
          </form>
        </section>

        {/* Connected Stores List */}
        <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <h2 className="text-lg font-semibold mb-4">Connected Stores</h2>

          {stores.length === 0 ? (
            <p className="text-sm text-slate-500">
              Abhi koi store save nahi hua hai.
            </p>
          ) : (
            <div className="space-y-3">
              {stores.map((store) => {
                const isMigrationReady =
                  store.scopes?.includes("read_files") ?? false;

                return (
                  <div
                    key={store.id}
                    className="p-4 border border-slate-200 rounded-lg flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="font-medium text-sm">
                        {store.shopDomain}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {!store.isConnected ? (
                          <span className="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                            Not Authorized
                          </span>
                        ) : store.isTokenExpired ? (
                          <span className="text-xs px-2 py-0.5 rounded bg-red-100 text-red-800">
                            Token Expired (Auto-refresh / Reconnect)
                          </span>
                        ) : (
                          <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Connected
                          </span>
                        )}

                        <span
                          className={`text-xs px-2 py-0.5 rounded ${
                            isMigrationReady
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {isMigrationReady ? "Full Migration" : "Cloner Only"}
                        </span>
                      </div>
                      {testResult[store.shopDomain] && (
                        <p className="text-xs text-slate-600 mt-1">
                          {testResult[store.shopDomain]}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleTestConnection(store.shopDomain)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100"
                      >
                        Test Connection
                      </button>

                      <button
                        type="button"
                        onClick={() => handleReconnect(store.shopDomain)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100"
                      >
                        Reconnect
                      </button>

                      {store.isConnected && (
                        <Link
                          href={`/cloner?shop=${encodeURIComponent(
                            store.shopDomain
                          )}`}
                          className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                        >
                          Open Cloner →
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}