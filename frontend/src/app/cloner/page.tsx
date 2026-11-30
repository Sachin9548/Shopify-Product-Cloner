"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

type TabType = "single" | "collection" | "store";

type CloneResponse = {
  ok: boolean;
  result: {
    status: "CREATED" | "SKIPPED_DUPLICATE";
    productId: string;
    handle: string;
    title: string;
  };
  summary: {
    variantsCount: number;
    imagesCount: number;
  };
};

function ClonerContent() {
  const searchParams = useSearchParams();
  const shop = searchParams.get("shop") || "";

  const [activeTab, setActiveTab] = useState<TabType>("single");
  const [productUrl, setProductUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tokenExpired, setTokenExpired] = useState(false);
  const [cloneData, setCloneData] = useState<CloneResponse | null>(null);

  const storeSlug = shop.replace(".myshopify.com", "");

  async function handleSingleClone(e: React.FormEvent) {
    e.preventDefault();
    if (!shop) {
      setError("Target store missing. Please go back and select a store.");
      return;
    }

    setLoading(true);
    setError(null);
    setTokenExpired(false);
    setCloneData(null);

    try {
      const res = await fetch(`${BACKEND_URL}/api/clone/single`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shopDomain: shop, productUrl }),
      });

      const data = await res.json();

      if (res.status === 401 && data.code === "TOKEN_EXPIRED") {
        setTokenExpired(true);
        setError(data.error || "Token expired. Please reconnect store.");
        return;
      }

      if (!res.ok) {
        setError(data.error || "Failed to clone product");
        return;
      }

      setCloneData(data as CloneResponse);
    } catch {
      setError("Network error while cloning product.");
    } finally {
      setLoading(false);
    }
  }

  function getNumericProductId(gid: string) {
    return gid.split("/").pop() || "";
  }

  return (
    <main className="min-h-screen bg-slate-50 py-10 px-4 text-slate-900">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <Link
              href="/"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              ← Back to Connected Stores
            </Link>
            <h1 className="text-2xl font-bold mt-1">Product Cloner</h1>
          </div>
          {shop && (
            <div className="text-xs px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
              Target: {shop}
            </div>
          )}
        </div>

        {/* 3 Tabs */}
        <div className="bg-white p-1.5 rounded-xl border border-slate-200 flex gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("single")}
            className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
              activeTab === "single"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            1. Single Product
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("collection")}
            className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
              activeTab === "collection"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            2. Collection
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("store")}
            className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
              activeTab === "store"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            3. Full Store
          </button>
        </div>

        {/* Tab 1: Single Product */}
        {activeTab === "single" && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Clone Single Product</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kisi bhi public Shopify store ke product page ka URL paste karein.
                Product by default DRAFT status me upload hoga.
              </p>
            </div>

            <form onSubmit={handleSingleClone} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Source Shopify Product URL
                </label>
                <input
                  type="text"
                  required
                  placeholder="https://trpwatchcollection.com/products/casio-quartz-vintage-watch"
                  value={productUrl}
                  onChange={(e) => setProductUrl(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !shop}
                className="px-4 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {loading
                  ? "Cloning product (please wait)..."
                  : "Clone Product as Draft"}
              </button>
            </form>

            {error && (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm space-y-2">
                <p>{error}</p>
                {tokenExpired && shop && (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = `${BACKEND_URL}/auth/install?shop=${encodeURIComponent(
                        shop
                      )}`;
                    }}
                    className="px-3 py-1.5 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
                  >
                    Reconnect Store
                  </button>
                )}
              </div>
            )}

            {cloneData && (
              <div
                className={`p-4 rounded-lg border text-sm space-y-2 ${
                  cloneData.result.status === "CREATED"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-amber-50 border-amber-200 text-amber-900"
                }`}
              >
                <div className="font-semibold">
                  {cloneData.result.status === "CREATED"
                    ? "Product Cloned Successfully (DRAFT)!"
                    : "Skipped — Product Already Exists in Store"}
                </div>
                <div className="text-xs space-y-1">
                  <div>
                    <span className="font-medium">Title:</span>{" "}
                    {cloneData.result.title}
                  </div>
                  <div>
                    <span className="font-medium">Handle:</span>{" "}
                    {cloneData.result.handle}
                  </div>
                  <div>
                    <span className="font-medium">Variants:</span>{" "}
                    {cloneData.summary.variantsCount} |{" "}
                    <span className="font-medium">Images:</span>{" "}
                    {cloneData.summary.imagesCount}
                  </div>
                </div>
                {storeSlug && cloneData.result.productId && (
                  <a
                    href={`https://admin.shopify.com/store/${storeSlug}/products/${getNumericProductId(
                      cloneData.result.productId
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block mt-1 text-xs font-semibold underline"
                  >
                    Open in Shopify Admin →
                  </a>
                )}
              </div>
            )}
          </section>
        )}

        {/* Tab 2 & 3 Placeholder (Next Steps) */}
        {activeTab === "collection" && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm text-sm text-slate-600">
            Collection Cloner hum next step me build karenge (after Single
            Product live test passes!).
          </section>
        )}

        {activeTab === "store" && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm text-sm text-slate-600">
            Full Store Cloner hum Collection Cloner ke baad build karenge (with
            DB checkpoint & resume!).
          </section>
        )}
      </div>
    </main>
  );
}

export default function ClonerPage() {
  return (
    <Suspense fallback={<div className="p-10 text-sm">Loading cloner...</div>}>
      <ClonerContent />
    </Suspense>
  );
}