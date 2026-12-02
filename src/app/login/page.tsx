"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import SafetyBanner from "@/components/SafetyBanner";
import Navbar from "@/components/Navbar";

type RoleKey = "citizen" | "ngo" | "district";

const ROLES: Array<{
  key: RoleKey;
  title: string;
  subtitle: string;
  badge: string;
  icon: string;
  usernameHint: string;
  accent: string;
}> = [
    {
      key: "citizen",
      title: "Citizen",
      subtitle: "Report distress incidents, run intake & track live NGO/District assignment.",
      badge: "CITIZEN PORTAL",
      icon: "🆘",
      usernameHint: "citizen1",
      accent: "border-[#ff5a1f] bg-[#FFEAE0] dark:border-rose-500 dark:bg-rose-950/30",
    },
    {
      key: "ngo",
      title: "NGO Responder",
      subtitle: "Monitor broadcast alerts, accept requests, review & approve browser-agent forms.",
      badge: "NGO DISPATCH",
      icon: "🚤",
      usernameHint: "ngo1, ngo2, or ngo3",
      accent: "border-emerald-600 bg-emerald-50/90 dark:border-emerald-500 dark:bg-emerald-950/30",
    },
    {
      key: "district",
      title: "District Authority",
      subtitle: "Manage escalated requests when NGOs time out, inspect timelines & control demo state.",
      badge: "COMMAND AUTHORITY",
      icon: "🏛️",
      usernameHint: "district1",
      accent: "border-[#2c4be0] bg-[#E8EDFF] dark:border-amber-500 dark:bg-amber-950/30",
    },
  ];

export default function LoginPage() {
  const router = useRouter();
  const [selectedRole, setSelectedRole] = useState<RoleKey>("citizen");
  const [username, setUsername] = useState("citizen1");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectRole = (role: RoleKey) => {
    setSelectedRole(role);
    setError(null);
    if (role === "citizen") setUsername("citizen1");
    if (role === "ngo") setUsername("ngo1");
    if (role === "district") setUsername("district1");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: selectedRole, username, password }),
      });
      const rawText = await res.text();
      let data: { success?: boolean; error?: string; redirectTo?: string } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(
            !res.ok
              ? `Server returned HTTP ${res.status} (${rawText.slice(0, 120)}).`
              : `Invalid JSON response from login endpoint.`
          );
        }
      } else if (!res.ok) {
        throw new Error(
          `Server returned HTTP ${res.status} with an empty response. On Render/cloud, check service memory/logs or wait a few seconds for cold start.`
        );
      }
      if (!res.ok || !data.success || !data.redirectTo) {
        setError(data.error || `Sign in failed (HTTP ${res.status}).`);
        return;
      }
      router.push(data.redirectTo);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Network failure during login.");
    } finally {
      setLoading(false);
    }
  };

  const activeSpec = ROLES.find((r) => r.key === selectedRole)!;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-16">
      <SafetyBanner />
      <Navbar />

      <main className="max-w-4xl mx-auto px-4 py-10">
        <div className="text-center mb-8">
          <span className="inline-block bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-extrabold px-3 py-1 rounded-full uppercase tracking-wider mb-3">
            ROLE-BASED ACCESS CONTROL
          </span>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white">
            Sign in to RESQNET
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
            Select your operational role below. Sessions are stored in signed httpOnly cookies.
          </p>
        </div>

        {/* Role Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          {ROLES.map((r) => {
            const isSelected = selectedRole === r.key;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => handleSelectRole(r.key)}
                className={`text-left p-5 rounded-2xl border-2 transition-all ${isSelected
                    ? `${r.accent} shadow-md`
                    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121827] hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-3xl">{r.icon}</span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200">
                    {r.badge}
                  </span>
                </div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">{r.title}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {r.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        {/* Credentials Form */}
        <form
          onSubmit={handleSubmit}
          className="max-w-md mx-auto bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-5"
        >
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {activeSpec.badge} LOGIN
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
              {activeSpec.title} Credentials
            </h3>
          </div>

          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Username
            </label>
            <input
              id="login-username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder={activeSpec.usernameHint}
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Seeded usernames: <span className="font-mono font-semibold">{activeSpec.usernameHint}</span>
            </p>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Enter password from env or seed output"
            />
          </div>

          {error && (
            <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold p-3 rounded-xl">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-3.5 px-4 rounded-xl shadow-sm transition text-sm disabled:opacity-50"
          >
            {loading ? "Authenticating..." : `Sign In as ${activeSpec.title} →`}
          </button>

          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
            Passwords are loaded from server environment variables or printed once by <code className="font-mono">npm run seed</code>.
          </p>
        </form>
      </main>
    </div>
  );
}
