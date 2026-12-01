"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import SafetyBanner from "@/components/SafetyBanner";
import Navbar from "@/components/Navbar";
import MlAdvisoryCard, { MlSummaryPills } from "@/components/MlAdvisoryCard";

interface EscalatedRequest {
  id: string;
  created_at: string;
  escalated_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  incident_type: string;
  emergency_type: string;
  headcount: number;
  injuries: string;
  mobility_needs: string;
  location_text: string;
  ml_analysis?: unknown;
  recipients: Array<{
    ngo_id: string;
    ngo_name: string;
    worker_name: string;
    region: string;
    view_status: string;
    updated_at: string;
  }>;
  events: Array<{
    id: string;
    ts: string;
    actor: string;
    type: string;
    detail: string;
  }>;
}

export default function DistrictClient({ displayName }: { displayName: string }) {
  const [requests, setRequests] = useState<EscalatedRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const pollDistrict = useCallback(async () => {
    try {
      const res = await fetch("/api/district/requests", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const list: EscalatedRequest[] = data.requests || [];
      setRequests(list);
      if (!selectedId && list.length > 0) {
        setSelectedId(list[0].id);
      }
    } catch {
      // ignore transient hiccups
    }
  }, [selectedId]);

  useEffect(() => {
    pollDistrict();
    const timer = setInterval(pollDistrict, 1000);
    return () => clearInterval(timer);
  }, [pollDistrict]);

  const handleAcknowledge = async (id: string) => {
    setBusyId(id);
    try {
      await fetch(`/api/district/requests/${encodeURIComponent(id)}/acknowledge`, {
        method: "POST",
      });
      await pollDistrict();
    } finally {
      setBusyId(null);
    }
  };

  const active = requests.find((r) => r.id === selectedId) || requests[0] || null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-16">
      <SafetyBanner />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-block bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-xs font-extrabold px-3 py-0.5 rounded-full uppercase tracking-wider mb-1">
              DISTRICT COMMAND AUTHORITY • {displayName}
            </span>
            <h1 className="text-3xl font-black text-slate-900 dark:text-white">
              Escalated Requests Queue
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Requests auto-escalated when all NGOs timed out without acceptance.
            </p>
          </div>

          <Link
            href="/demo"
            className="bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white font-extrabold px-5 py-3 rounded-xl text-sm shadow-sm transition"
          >
            🎛️ Open Demo Control Panel →
          </Link>
        </div>

        {requests.length === 0 ? (
          <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-2">
            <div className="text-4xl">🏛️</div>
            <h2 className="text-xl font-extrabold">No Escalated Requests</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Requests appear here automatically when the NGO response window expires without an accept.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Queue */}
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Escalated ({requests.length})
              </h2>
              {requests.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition ${
                    active?.id === r.id
                      ? "border-amber-500 bg-white dark:bg-[#121827] shadow-sm"
                      : "border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#121827]/70"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono font-black text-sm">{r.id}</span>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                        r.acknowledged_at
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-orange-100 text-orange-800"
                      }`}
                    >
                      {r.acknowledged_at ? "ACKNOWLEDGED" : "ESCALATED"}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                    {r.incident_type?.toUpperCase()} • {r.headcount} ppl @ {r.location_text}
                  </div>
                  <div className="mt-1.5">
                    <MlSummaryPills analysis={r.ml_analysis} />
                  </div>
                </button>
              ))}
            </div>

            {/* Detail View */}
            {active && (
              <div className="lg:col-span-2 bg-white dark:bg-[#121827] border-2 border-amber-500/60 rounded-3xl p-6 space-y-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      ESCALATED AT {active.escalated_at ? new Date(active.escalated_at).toLocaleTimeString() : "-"}
                    </div>
                    <h2 className="text-2xl font-black text-slate-900 dark:text-white">
                      {active.id} — {active.location_text}
                    </h2>
                  </div>

                  {!active.acknowledged_at ? (
                    <button
                      type="button"
                      onClick={() => handleAcknowledge(active.id)}
                      disabled={busyId === active.id}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-black px-5 py-3 rounded-xl text-sm shadow-sm transition disabled:opacity-50"
                    >
                      {busyId === active.id ? "Acknowledging..." : "✓ Acknowledge Escalation"}
                    </button>
                  ) : (
                    <span className="bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-400 text-emerald-800 dark:text-emerald-200 px-4 py-2 rounded-xl text-xs font-black">
                      ✓ ACKNOWLEDGED ({active.acknowledged_by})
                    </span>
                  )}
                </div>

                {/* Request Specs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Emergency</span>
                    <span className="font-bold">{active.emergency_type}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Headcount</span>
                    <span className="font-bold">{active.headcount} People</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Injuries</span>
                    <span className="font-bold">{active.injuries}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Mobility</span>
                    <span className="font-bold">{active.mobility_needs}</span>
                  </div>
                </div>

                {active.ml_analysis ? <MlAdvisoryCard analysis={active.ml_analysis} /> : null}

                {/* Per-NGO Recipient Breakdown */}
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                    Per-NGO Broadcast Outcome
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {active.recipients.map((rec) => (
                      <div
                        key={rec.ngo_id}
                        className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold">
                          <span>{rec.ngo_id}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-orange-100 text-orange-800">
                            {rec.view_status}
                          </span>
                        </div>
                        <div className="text-slate-500 mt-1">{rec.ngo_name}</div>
                        <div className="text-[10px] font-mono text-slate-400 mt-1">
                          Updated: {rec.updated_at ? new Date(rec.updated_at).toLocaleTimeString() : "-"}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit Timeline */}
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                    Full Audit & Device Packet Timeline
                  </h3>
                  <div className="space-y-2">
                    {active.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[10px] px-2 py-0.5 rounded bg-slate-800 text-white">
                              {ev.type}
                            </span>
                            <span className="text-slate-500 font-semibold">{ev.actor}</span>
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
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
