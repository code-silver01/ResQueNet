"use client";

import React, { useEffect, useState, useCallback } from "react";
import SafetyBanner from "@/components/SafetyBanner";
import Navbar from "@/components/Navbar";

interface DemoState {
  server_time: string;
  config: {
    NGO_RESPONSE_TIMEOUT_SEC: number;
    DEVICE_HOLD_SEC: number;
    db_mode: string;
  };
  ngos: Array<{ id: string; name: string; worker_name: string; region: string }>;
  devices: Array<{ id: string; ngo_id: string; online: boolean; last_seen_at: string | null }>;
  requests: Array<{
    id: string;
    status: string;
    accepted_by_ngo_id: string | null;
    expires_at: string | null;
    portal_ref: string | null;
  }>;
  events: Array<{ id: string; request_id: string; ts: string; actor: string; type: string; detail: string }>;
  jobs: Array<{
    id: string;
    request_id: string;
    ngo_id: string;
    status: string;
    approved_at: string | null;
    portal_ref: string | null;
  }>;
}

export default function DemoClient() {
  const [state, setState] = useState<DemoState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pollDemo = useCallback(async () => {
    try {
      const res = await fetch("/api/demo/state", { cache: "no-store" });
      if (res.ok) {
        setState(await res.json());
      }
    } catch {}
  }, []);

  useEffect(() => {
    pollDemo();
    const timer = setInterval(pollDemo, 1000);
    return () => clearInterval(timer);
  }, [pollDemo]);

  const handleReset = async () => {
    setBusy("reset");
    setNotice(null);
    try {
      const res = await fetch("/api/demo/reset", { method: "POST" });
      const data = await res.json();
      setNotice(data.message || "Demo state reset.");
      await pollDemo();
    } finally {
      setBusy(null);
    }
  };

  const handleCreateSample = async () => {
    setBusy("sample");
    setNotice(null);
    try {
      const res = await fetch("/api/demo/sample-request", { method: "POST" });
      const data = await res.json();
      setNotice(`Created sample broadcast request ${data.requestId} (expires in ${data.timeoutSec}s).`);
      await pollDemo();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-16">
      <SafetyBanner />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-block bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-800 text-xs font-extrabold px-3 py-0.5 rounded-full uppercase tracking-wider mb-1">
              DISTRICT ROLE ONLY • DEMO CONTROL PANEL
            </span>
            <h1 className="text-3xl font-black text-slate-900 dark:text-white">
              End-to-End Demo Control & Telemetry
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Reset database state, trigger the 4-person flood/medical broadcast, and monitor hardware + events.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleCreateSample}
              disabled={busy !== null}
              className="bg-rose-600 hover:bg-rose-700 text-white font-black px-5 py-3 rounded-xl text-sm shadow-sm transition disabled:opacity-50"
            >
              {busy === "sample" ? "Broadcasting..." : "🚨 Create Sample Flood Request"}
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={busy !== null}
              className="bg-slate-800 hover:bg-slate-900 text-white font-black px-5 py-3 rounded-xl text-sm shadow-sm transition disabled:opacity-50"
            >
              {busy === "reset" ? "Resetting..." : "🧹 Reset Demo State"}
            </button>
          </div>
        </div>

        {notice && (
          <div className="bg-blue-50 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 px-4 py-3 rounded-2xl text-sm font-bold">
            {notice}
          </div>
        )}

        {state && (
          <>
            {/* Top Grid: Config + Devices */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Runtime Configuration
                </h2>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-slate-400 block font-bold text-[10px]">TIMEOUT</span>
                    <span className="font-mono font-black text-lg">{state.config.NGO_RESPONSE_TIMEOUT_SEC}s</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-slate-400 block font-bold text-[10px]">DEVICE HOLD</span>
                    <span className="font-mono font-black text-lg">{state.config.DEVICE_HOLD_SEC}s</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-slate-400 block font-bold text-[10px]">DATABASE</span>
                    <span className="font-bold text-xs">{state.config.db_mode}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Hardware Devices (Raspberry Pi Boxes)
                </h2>
                <div className="space-y-2">
                  {state.devices.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between bg-slate-50 dark:bg-slate-900 p-3 rounded-xl text-xs"
                    >
                      <div>
                        <span className="font-mono font-black">{d.id}</span>
                        <span className="text-slate-500 ml-2">({d.ngo_id})</span>
                        <div className="text-[10px] font-mono text-slate-400">
                          Last seen: {d.last_seen_at ? new Date(d.last_seen_at).toLocaleTimeString() : "Never"}
                        </div>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full font-black uppercase text-[10px] ${
                          d.online ? "bg-emerald-600 text-white" : "bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {d.online ? "ONLINE" : "OFFLINE"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Active Requests + Jobs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Recent Requests ({state.requests.length})
                </h2>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {state.requests.map((r) => (
                    <div key={r.id} className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl text-xs flex justify-between items-center">
                      <div>
                        <span className="font-mono font-black">{r.id}</span>
                        {r.accepted_by_ngo_id && (
                          <span className="ml-2 text-emerald-600 font-bold">({r.accepted_by_ngo_id})</span>
                        )}
                        {r.portal_ref && <span className="ml-2 font-mono text-blue-600">{r.portal_ref}</span>}
                      </div>
                      <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                        {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Playwright Automation Jobs ({state.jobs.length})
                </h2>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {state.jobs.map((j) => (
                    <div key={j.id} className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl text-xs flex justify-between items-center">
                      <div>
                        <span className="font-mono font-black">{j.id}</span>
                        <span className="ml-2 text-slate-500">{j.request_id} • {j.ngo_id}</span>
                        {j.portal_ref && <span className="ml-2 font-mono text-emerald-600">{j.portal_ref}</span>}
                      </div>
                      <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                        {j.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Last 20 Events */}
            <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Last 20 Audit Events
              </h2>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {state.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs flex items-start justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[10px] px-2 py-0.5 rounded bg-slate-800 text-white">
                          {ev.type}
                        </span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          {ev.request_id}
                        </span>
                        <span className="text-slate-500">{ev.actor}</span>
                      </div>
                      <p className="mt-1 text-slate-700 dark:text-slate-200 font-medium">{ev.detail}</p>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {new Date(ev.ts).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
