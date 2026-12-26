"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

type StoreItem = {
  id: string;
  shopDomain: string;
  isConnected: boolean;
  scopes: string | null;
};

type MigrationJob = {
  id: string;
  oldShop: string;
  newShop: string;
  jobType: string;
  phase: "INDEXING_NEW" | "MIGRATING_OLD" | "COMPLETED";
  status: "PROCESSING" | "COMPLETED" | "PAUSED_AUTH_EXPIRED" | "FAILED";
  totalIndexed: number;
  totalScanned: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  errorMessage: string | null;
  createdAt: string;
};

// const [isRunningInMemory, setIsRunningInMemory] = useState(true); add karo, getMigrationJob response se update karo, aur Resume button condition me || (activeJob.status === "PROCESSING" && !isRunningInMemory) add kar do.

export default function StoreMigrationPage() {
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [oldShop, setOldShop] = useState("");
  const [newShop, setNewShop] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<MigrationJob | null>(null);
  const [recentJobs, setRecentJobs] = useState<MigrationJob[]>([]);
  const [isRunningInMemory, setIsRunningInMemory] = useState(true);
  async function loadStoresAndJobs() {
    try {
      const [storesRes, jobsRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/stores`),
        fetch(`${BACKEND_URL}/api/migrate/jobs`),
      ]);

      const storesData = await storesRes.json();
      const jobsData = await jobsRes.json();

      if (storesRes.ok) {
        const connected = (storesData.stores || []).filter(
          (s: StoreItem) => s.isConnected,
        );
        setStores(connected);
      }

      if (jobsRes.ok) {
        const jobs = (jobsData.jobs || []) as MigrationJob[];
        setRecentJobs(jobs);
        if (!activeJob && jobs[0]) {
          setActiveJob(jobs[0]);
        }
      }
    } catch {
      setError("Backend se connect nahi ho pa raha.");
    }
  }

  useEffect(() => {
    loadStoresAndJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live polling every 2.5s while job is PROCESSING
  useEffect(() => {
    if (!activeJob || activeJob.status !== "PROCESSING") return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(
          `${BACKEND_URL}/api/migrate/jobs/${activeJob.id}`,
        );
        const data = await res.json();
        if (res.ok && data.job) {
          setActiveJob(data.job as MigrationJob);
          setIsRunningInMemory(data.isRunningInMemory);
          setRecentJobs((prev) =>
            prev.map((j) => (j.id === data.job.id ? data.job : j)),
          );
        }
      } catch {
        // ignore temporary polling glitch
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [activeJob]);

  const migrationReadyStores = stores.filter((s) =>
    s.scopes?.includes("read_files"),
  );

  async function handleStartFilesMigration(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!oldShop || !newShop) {
      setError("Old Store aur New Store dono select karein.");
      return;
    }
    if (oldShop === newShop) {
      setError("Old Store aur New Store same nahi ho sakte.");
      return;
    }

    setStarting(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/migrate/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldShop, newShop }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to start media migration");
        return;
      }

      setActiveJob(data.job as MigrationJob);
      setRecentJobs((prev) => [data.job as MigrationJob, ...prev]);
    } catch {
      setError("Network error while starting migration.");
    } finally {
      setStarting(false);
    }
  }

  async function handleResume(jobId: string) {
    setError(null);
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/migrate/jobs/${jobId}/resume`,
        { method: "POST" },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to resume job");
        return;
      }
      const jobRes = await fetch(`${BACKEND_URL}/api/migrate/jobs/${jobId}`);
      const jobData = await jobRes.json();
      if (jobRes.ok && jobData.job) {
        setActiveJob(jobData.job as MigrationJob);
      }
    } catch {
      setError("Network error while resuming.");
    }
  }

  async function handleDelete(jobId: string) {
    if (!confirm("Is migration job ka log delete karna hai?")) return;
    try {
      const res = await fetch(`${BACKEND_URL}/api/migrate/jobs/${jobId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setRecentJobs((prev) => prev.filter((j) => j.id !== jobId));
        if (activeJob?.id === jobId) {
          setActiveJob(null);
        }
      }
    } catch {
      setError("Failed to delete job.");
    }
  }


  async function handleCleanupAllData(oldDomain: string, newDomain: string) {
    if (
      !confirm(
        "Is store pair ke saare indexed files, mappings aur job logs DB se delete karne hain? (Store credentials safe rahenge)"
      )
    ) {
      return;
    }
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/migrate/cleanup?oldShop=${encodeURIComponent(
          oldDomain
        )}&newShop=${encodeURIComponent(newDomain)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setRecentJobs((prev) =>
          prev.filter(
            (j) => !(j.oldShop === oldDomain && j.newShop === newDomain)
          )
        );
        if (
          activeJob?.oldShop === oldDomain &&
          activeJob?.newShop === newDomain
        ) {
          setActiveJob(null);
        }
      }
    } catch {
      setError("Failed to clean up migration data.");
    }
  }
  return (
    <main className="min-h-screen bg-slate-50 py-10 px-4 text-slate-900">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <Link
            href="/"
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            ← Back to Connected Stores
          </Link>
          <h1 className="text-2xl font-bold mt-1">
            Store-to-Store Migration (API)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Step 1: Media & Files (Images, Banners, PDFs, Videos) migrate karein
            with duplicate skip & alt text preservation.
          </p>
        </div>

        {/* Store Selection + Start Form */}
        <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h2 className="text-lg font-semibold">1. Media & Files Migration</h2>

          {migrationReadyStores.length < 2 && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
              Note: Dono stores (Old & New) ko{" "}
              <span className="font-semibold">Full Store Migration</span> scope
              mode ke saath connect hona chahiye. Home page par jaakar dono
              stores connect karein.
            </div>
          )}

          <form onSubmit={handleStartFilesMigration} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Old Store (Source)
                </label>
                <select
                  required
                  value={oldShop}
                  onChange={(e) => setOldShop(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Select Old Store --</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.shopDomain}>
                      {s.shopDomain}{" "}
                      {s.scopes?.includes("read_files")
                        ? "(Migration Ready)"
                        : "(Cloner Only!)"}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">
                  New Store (Target)
                </label>
                <select
                  required
                  value={newShop}
                  onChange={(e) => setNewShop(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Select New Store --</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.shopDomain}>
                      {s.shopDomain}{" "}
                      {s.scopes?.includes("read_files")
                        ? "(Migration Ready)"
                        : "(Cloner Only!)"}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={starting || activeJob?.status === "PROCESSING"}
              className="px-4 py-2.5 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {starting
                ? "Starting Media Migration..."
                : "Start Media & Files Migration"}
            </button>
          </form>
        </section>

        {/* Active Job Progress Card */}
        {activeJob && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">
                  {activeJob.oldShop} → {activeJob.newShop}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Phase:{" "}
                  <span className="font-medium text-slate-700">
                    {activeJob.phase === "INDEXING_NEW"
                      ? "1/2 Indexing existing New Store files..."
                      : activeJob.phase === "MIGRATING_OLD"
                        ? "2/2 Scanning Old Store & uploading missing files..."
                        : "Completed"}
                  </span>
                </div>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  activeJob.status === "COMPLETED"
                    ? "bg-emerald-100 text-emerald-800"
                    : activeJob.status === "PROCESSING"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-red-100 text-red-800"
                }`}
              >
                {activeJob.status}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">New Indexed</div>
                <div className="text-base font-bold">
                  {activeJob.totalIndexed}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Old Scanned</div>
                <div className="text-base font-bold">
                  {activeJob.totalScanned}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                <div className="text-xs text-emerald-700">Uploaded</div>
                <div className="text-base font-bold text-emerald-800">
                  {activeJob.uploadedCount}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                <div className="text-xs text-amber-700">Skipped</div>
                <div className="text-base font-bold text-amber-800">
                  {activeJob.skippedCount}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200">
                <div className="text-xs text-red-700">Failed</div>
                <div className="text-base font-bold text-red-800">
                  {activeJob.failedCount}
                </div>
              </div>
            </div>

            {activeJob.errorMessage && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                Last Error: {activeJob.errorMessage}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {(activeJob.status === "PAUSED_AUTH_EXPIRED" ||
                (activeJob.status === "PROCESSING" && !isRunningInMemory) ||
                activeJob.status === "FAILED") && (
                <>
                  <Link
                    href="/"
                    className="px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                  >
                    Reconnect Store
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleResume(activeJob.id)}
                    className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg hover:bg-emerald-700"
                  >
                    Resume Migration
                  </button>
                </>
              )}

              {activeJob.status !== "PROCESSING" && (
                <button
                  type="button"
                  onClick={() => handleDelete(activeJob.id)}
                  className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-300 rounded-lg hover:bg-red-50"
                >
                  Delete Job Log
                </button>
              )}

              {activeJob.status !== "PROCESSING" && (
                <button
                  type="button"
                  onClick={() =>
                    handleCleanupAllData(activeJob.oldShop, activeJob.newShop)
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-lg hover:bg-red-700"
                >
                  Delete All Media Data (Free DB Space)
                </button>
              )}
            </div>
          </section>
        )}

        {/* Recent Jobs List */}
        {recentJobs.length > 0 && (
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <h3 className="text-sm font-semibold">Recent Migration Jobs</h3>
            <div className="space-y-2">
              {recentJobs.map((j) => (
                <div
                  key={j.id}
                  onClick={() => setActiveJob(j)}
                  className="p-3 border border-slate-200 rounded-lg flex items-center justify-between text-xs cursor-pointer hover:bg-slate-50"
                >
                  <div>
                    <span className="font-medium">
                      {j.oldShop} → {j.newShop}
                    </span>
                    <span className="text-slate-500 ml-2">
                      (Uploaded: {j.uploadedCount}, Skipped: {j.skippedCount},
                      Failed: {j.failedCount})
                    </span>
                  </div>
                  <span className="font-semibold">{j.status}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
