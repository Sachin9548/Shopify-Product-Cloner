"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

type TabType = "single" | "collection";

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

type FailedItem = {
  id: string;
  position: number;
  pageNumber: number;
  title: string;
  errorMessage: string | null;
};

type CloneJob = {
  id: string;
  shopDomain: string;
  jobType: string;
  sourceUrl: string;
  status:
    | "PENDING"
    | "PROCESSING"
    | "PAUSED_TOKEN_EXPIRED"
    | "COMPLETED"
    | "FAILED";
  totalItems: number;
  processedItems: number;
  successCount: number;
  skippedCount: number;
  failedCount: number;
  errorMessage: string | null;
  items?: FailedItem[];
};

function ClonerContent() {
  const searchParams = useSearchParams();
  const shop = searchParams.get("shop") || "";
  const storeSlug = shop.replace(".myshopify.com", "");

  const [activeTab, setActiveTab] = useState<TabType>("single");

  // Tab 1: Single Product state
  const [productUrl, setProductUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tokenExpired, setTokenExpired] = useState(false);
  const [cloneData, setCloneData] = useState<CloneResponse | null>(null);

  // Tab 2: Collection state
  const [collectionUrl, setCollectionUrl] = useState("");
  const [colLoading, setColLoading] = useState(false);
  const [colError, setColError] = useState<string | null>(null);
  const [colTokenExpired, setColTokenExpired] = useState(false);
  const [activeJob, setActiveJob] = useState<CloneJob | null>(null);

  // Load latest job on mount (useful after Reconnect / refresh)
  useEffect(() => {
    if (!shop) return;
    fetch(`${BACKEND_URL}/api/clone/jobs?shop=${encodeURIComponent(shop)}`)
      .then((res) => res.json())
      .then((data) => {
        const latest = data?.jobs?.[0] as CloneJob | undefined;
        if (latest) {
          setActiveJob(latest);
        }
      })
      .catch(() => {});
  }, [shop]);

  // Poll job status every 2.5s while PROCESSING
  useEffect(() => {
    if (!activeJob || activeJob.status !== "PROCESSING") return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(
          `${BACKEND_URL}/api/clone/jobs/${activeJob.id}`,
        );
        const data = await res.json();
        if (res.ok && data.job) {
          setActiveJob(data.job as CloneJob);
        }
      } catch {
        // ignore temporary polling glitch
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [activeJob]);

  async function handleDeleteJob(jobId: string) {
    if (
      !confirm("Is job ka saara cloned product data DB se delete karna hai?")
    ) {
      return;
    }
    try {
      const res = await fetch(`${BACKEND_URL}/api/clone/jobs/${jobId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setActiveJob(null);
      }
    } catch {
      setColError("Failed to delete job data.");
    }
  }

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

  async function handleCollectionClone(e: React.FormEvent) {
    e.preventDefault();
    if (!shop) {
      setColError("Target store missing.");
      return;
    }

    setColLoading(true);
    setColError(null);
    setColTokenExpired(false);

    try {
      const res = await fetch(`${BACKEND_URL}/api/clone/collection`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shopDomain: shop, collectionUrl }),
      });

      const data = await res.json();

      if (res.status === 401 && data.code === "TOKEN_EXPIRED") {
        setColTokenExpired(true);
        setColError(data.error || "Token expired. Please reconnect store.");
        return;
      }

      if (!res.ok) {
        setColError(data.error || "Failed to start collection clone");
        return;
      }

      // Fetch full initial job state so polling starts
      const jobRes = await fetch(`${BACKEND_URL}/api/clone/jobs/${data.jobId}`);
      const jobData = await jobRes.json();
      if (jobRes.ok && jobData.job) {
        setActiveJob(jobData.job as CloneJob);
      }
    } catch {
      setColError("Network error while starting collection clone.");
    } finally {
      setColLoading(false);
    }
  }

  async function handleResumeJob(jobId: string) {
    setColError(null);
    setColTokenExpired(false);
    try {
      const res = await fetch(`${BACKEND_URL}/api/clone/jobs/${jobId}/resume`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.status === 401 && data.code === "TOKEN_EXPIRED") {
        setColTokenExpired(true);
        setColError(data.error || "Please reconnect store first.");
        return;
      }
      if (!res.ok) {
        setColError(data.error || "Failed to resume job");
        return;
      }
      // Refresh job state to resume polling
      const jobRes = await fetch(`${BACKEND_URL}/api/clone/jobs/${jobId}`);
      const jobData = await jobRes.json();
      if (jobRes.ok && jobData.job) {
        setActiveJob(jobData.job as CloneJob);
      }
    } catch {
      setColError("Network error while resuming job.");
    }
  }

  function getNumericProductId(gid: string) {
    return gid.split("/").pop() || "";
  }

  const progressPercent =
    activeJob && activeJob.totalItems > 0
      ? Math.round((activeJob.processedItems / activeJob.totalItems) * 100)
      : 0;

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

        {/* 2 Clean Tabs */}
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
        </div>

        {/* Tab 1: Single Product */}
        {activeTab === "single" && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Clone Single Product</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kisi bhi public Shopify product page ka URL paste karein.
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
                        shop,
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
                      cloneData.result.productId,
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

        {/* Tab 2: Collection */}
        {activeTab === "collection" && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-5">
            <div>
              <h2 className="text-lg font-semibold">Clone Collection</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Collection create hogi aur uske saare products DRAFT me upload
                hokar collection me link ho jayenge.
              </p>
            </div>

            <form onSubmit={handleCollectionClone} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Source Shopify Collection URL
                </label>
                <input
                  type="text"
                  required
                  placeholder="https://trpwatchcollection.com/collections/mens-watches"
                  value={collectionUrl}
                  onChange={(e) => setCollectionUrl(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={
                  colLoading || !shop || activeJob?.status === "PROCESSING"
                }
                className="px-4 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {colLoading
                  ? "Fetching collection products..."
                  : "Clone Collection as Draft"}
              </button>

              {activeJob && activeJob.status !== "PROCESSING" && (
                <div className="pt-2 border-t border-slate-200 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDeleteJob(activeJob.id)}
                    className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-300 rounded-lg hover:bg-red-50"
                  >
                    Delete Job Data (Free DB Space)
                  </button>
                </div>
              )}
            </form>

            {colError && (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm space-y-2">
                <p>{colError}</p>
                {colTokenExpired && shop && (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = `${BACKEND_URL}/auth/install?shop=${encodeURIComponent(
                        shop,
                      )}`;
                    }}
                    className="px-3 py-1.5 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
                  >
                    Reconnect Store
                  </button>
                )}
              </div>
            )}

            {/* Live Job Progress Card */}
            {activeJob && (
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold">
                    Collection Job Status:{" "}
                    <span
                      className={
                        activeJob.status === "COMPLETED"
                          ? "text-emerald-700"
                          : activeJob.status === "PAUSED_TOKEN_EXPIRED" ||
                              activeJob.status === "FAILED"
                            ? "text-red-700"
                            : "text-blue-700"
                      }
                    >
                      {activeJob.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 font-medium">
                    {activeJob.processedItems} / {activeJob.totalItems} (
                    {progressPercent}%)
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-slate-900 transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <div className="flex flex-wrap gap-3 text-xs">
                  <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-medium">
                    Created: {activeJob.successCount}
                  </span>
                  <span className="px-2 py-1 rounded bg-amber-100 text-amber-800 font-medium">
                    Skipped Duplicate: {activeJob.skippedCount}
                  </span>
                  <span className="px-2 py-1 rounded bg-red-100 text-red-800 font-medium">
                    Failed: {activeJob.failedCount}
                  </span>
                </div>

                {activeJob.errorMessage && (
                  <p className="text-xs text-red-700">
                    {activeJob.errorMessage}
                  </p>
                )}

                {activeJob.status === "PAUSED_TOKEN_EXPIRED" && shop && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        window.location.href = `${BACKEND_URL}/auth/install?shop=${encodeURIComponent(
                          shop,
                        )}`;
                      }}
                      className="px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                    >
                      1. Reconnect Store
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResumeJob(activeJob.id)}
                      className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg hover:bg-emerald-700"
                    >
                      2. Resume Job
                    </button>
                  </div>
                )}

                {activeJob.items && activeJob.items.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 space-y-1">
                    <div className="text-xs font-semibold text-red-700">
                      Failed Items:
                    </div>
                    {activeJob.items.map((item) => (
                      <div key={item.id} className="text-xs text-red-700">
                        #{item.position} (Page {item.pageNumber}) — {item.title}
                        : {item.errorMessage}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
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
