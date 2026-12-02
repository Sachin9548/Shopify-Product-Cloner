"use client";

import { useState, useEffect } from "react";

export default function PasswordGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const unlocked = sessionStorage.getItem("app_unlocked");
    if (unlocked === "true") {
      setIsUnlocked(true);
    }
    setIsChecking(false);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const expectedPassword = process.env.NEXT_PUBLIC_PIN;

    if (expectedPassword && password === expectedPassword) {
      setIsUnlocked(true);
      setError("");
      sessionStorage.setItem("app_unlocked", "true");
    } else {
      setError("Incorrect password");
    }
  };

  if (isChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center px-4 text-slate-900">
        <div className="w-full max-w-sm bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <div>
            <h1 className="text-lg font-bold">Shopify Product Cloner</h1>
            <p className="text-xs text-slate-500 mt-1">
              Aage badhne ke liye password enter karein.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="password"
              required
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />

            {error && <p className="text-xs text-red-600">{error}</p>}

            <button
              type="submit"
              className="w-full py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800"
            >
              Unlock
            </button>
          </form>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}