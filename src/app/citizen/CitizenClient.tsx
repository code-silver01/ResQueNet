"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import SafetyBanner from "@/components/SafetyBanner";
import Navbar from "@/components/Navbar";
import MlAdvisoryCard from "@/components/MlAdvisoryCard";

interface CitizenRequest {
  id: string;
  incident_id: string;
  created_at: string;
  status: string;
  expires_at: string | null;
  accepted_by_ngo_id: string | null;
  accepted_at: string | null;
  escalated_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  incident_type: string | null;
  emergency_type: string | null;
  headcount: number | null;
  injuries: string | null;
  mobility_needs: string | null;
  location_text: string | null;
  medical_consent: number;
  portal_ref: string | null;
  ngo_name: string | null;
  ngo_worker_name: string | null;
  job_status: string | null;
  job_portal_ref: string | null;
  seconds_left: number;
  ml_analysis?: unknown;
}

interface RequestEvent {
  id: string;
  ts: string;
  actor: string;
  type: string;
  detail: string;
}

export default function CitizenClient({ displayName }: { displayName: string }) {
  const searchParams = useSearchParams();
  const queryRq = searchParams.get("rq");
  const forbidden = searchParams.get("forbidden") === "1";

  const [requests, setRequests] = useState<CitizenRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(queryRq);
  const [events, setEvents] = useState<RequestEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [broadcastingId, setBroadcastingId] = useState<string | null>(null);

  const pollData = useCallback(async () => {
    try {
      const res = await fetch("/api/citizen/requests", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const list: CitizenRequest[] = data.requests || [];
      setRequests(list);

      const targetId = selectedId || queryRq || list[0]?.id || null;
      if (targetId && !selectedId) {
        setSelectedId(targetId);
      }

      if (targetId) {
        const detailRes = await fetch(`/api/citizen/requests/${encodeURIComponent(targetId)}`, {
          cache: "no-store",
        });
        if (detailRes.ok) {
          const detail = await detailRes.json();
          setEvents(detail.events || []);
        }
      }
    } catch {
      // keep existing state during transient network error
    } finally {
      setLoading(false);
    }
  }, [selectedId, queryRq]);

  useEffect(() => {
    pollData();
    const timer = setInterval(pollData, 1000);
    return () => clearInterval(timer);
  }, [pollData]);

  const active = requests.find((r) => r.id === selectedId) || requests[0] || null;

  const handleBroadcast = async (reqId: string) => {
    setBroadcastingId(reqId);
    try {
      await fetch(`/api/citizen/requests/${encodeURIComponent(reqId)}/broadcast`, {
        method: "POST",
      });
      await pollData();
    } finally {
      setBroadcastingId(null);
    }
  };

  const renderStatusChip = (req: CitizenRequest) => {
    if (req.status === "SUBMITTED") {
      return (
        <div className="bg-blue-50 dark:bg-blue-950/60 border-2 border-blue-500 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🆔</span>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">
                REQUEST ID READY • TIMER PAUSED UNTIL BROADCAST
              </div>
              <div className="text-xl sm:text-2xl font-black text-blue-950 dark:text-blue-100">
                REQUEST GENERATED: <span className="font-mono">{req.id}</span>
              </div>
              <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
                Verify your NGO/District tabs are ready, then start the 1-minute broadcast countdown below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleBroadcast(req.id)}
            disabled={broadcastingId === req.id}
            className="bg-rose-600 hover:bg-rose-700 text-white font-black px-5 py-3.5 rounded-2xl text-sm shadow-md transition disabled:opacity-50"
          >
            {broadcastingId === req.id
              ? "Broadcasting..."
              : `📡 Broadcast ${req.id} & Start 1-Min Timer →`}
          </button>
        </div>
      );
    }

    if (req.status === "BROADCAST") {
      return (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-500 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-4 h-4 rounded-full bg-amber-500 animate-ping" />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                BROADCAST TO ALL NGOs
              </div>
              <div className="text-xl sm:text-2xl font-black text-amber-950 dark:text-amber-100">
                WAITING FOR NGO RESPONSE
              </div>
            </div>
          </div>
          <div className="bg-amber-600 text-white px-5 py-3 rounded-2xl text-center min-w-[110px]">
            <div className="text-3xl font-black font-mono leading-none">{req.seconds_left}s</div>
            <div className="text-[10px] font-bold uppercase tracking-wider mt-1">Auto-Escalate</div>
          </div>
        </div>
      );
    }

    if (req.status === "ACCEPTED") {
      return (
        <div className="bg-emerald-50 dark:bg-emerald-950/60 border-2 border-emerald-500 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-4 h-4 rounded-full bg-emerald-500" />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                RESPONDER CONFIRMED • {req.ngo_name || req.accepted_by_ngo_id}
              </div>
              <div className="text-xl sm:text-2xl font-black text-emerald-950 dark:text-emerald-100">
                ACCEPTED BY {req.accepted_by_ngo_id}: RESPONDER ASSIGNED
              </div>
              {req.ngo_worker_name && (
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200 mt-1">
                  Assigned Coordinator: {req.ngo_worker_name}
                  {req.portal_ref ? ` • Portal Confirmation: ${req.portal_ref}` : ""}
                </p>
              )}
            </div>
          </div>
          {req.job_status && (
            <span className="bg-emerald-700 text-white text-xs font-extrabold px-4 py-2 rounded-xl uppercase">
              Portal Job: {req.job_status}
            </span>
          )}
        </div>
      );
    }

    if (req.status === "ESCALATED" || req.status === "EXPIRED") {
      return (
        <div className="bg-orange-50 dark:bg-orange-950/60 border-2 border-orange-500 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-4 h-4 rounded-full bg-orange-500" />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-orange-800 dark:text-orange-300">
                NGO RESPONSE WINDOW ELAPSED • PRIORITY ESCALATION
              </div>
              <div className="text-xl sm:text-2xl font-black text-orange-950 dark:text-orange-100">
                ESCALATED TO DISTRICT AUTHORITY
              </div>
              {req.acknowledged_at && (
                <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                  ✓ Acknowledged by District Commander ({req.acknowledged_by})
                </p>
              )}
            </div>
          </div>
          <span className="bg-orange-600 text-white text-xs font-extrabold px-4 py-2 rounded-xl uppercase">
            DISTRICT QUEUE
          </span>
        </div>
      );
    }

    return (
      <div className="bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl p-4 font-bold">
        Status: {req.status}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-16">
      <SafetyBanner />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        {forbidden && (
          <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 px-4 py-3 rounded-2xl text-xs font-bold">
            Redirected to Citizen portal: your signed-in account has the citizen role.
          </div>
        )}

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-block bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-extrabold px-3 py-0.5 rounded-full uppercase tracking-wider mb-1">
              CITIZEN PORTAL • {displayName}
            </span>
            <h1 className="text-3xl font-black text-slate-900 dark:text-white">
              Citizen Incident & Live Status Tracker
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Live 1-second updates from NGO broadcast queue & District Authority escalation pipeline.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/report"
              className="bg-rose-600 hover:bg-rose-700 text-white font-extrabold px-5 py-3 rounded-xl text-sm shadow-sm transition"
            >
              🚨 Report New Incident →
            </Link>
            <Link
              href="/dashboard"
              className="bg-white dark:bg-[#121827] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold px-4 py-3 rounded-xl text-sm border border-slate-300 dark:border-slate-700 transition"
            >
              📊 Full Audit Dashboard
            </Link>
          </div>
        </div>

        {loading && requests.length === 0 ? (
          <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center text-sm text-slate-500">
            Loading live citizen incident feed...
          </div>
        ) : requests.length === 0 ? (
          <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-4">
            <div className="text-4xl">🆘</div>
            <h2 className="text-xl font-extrabold">No Active Broadcast Requests</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Submit a new incident report (text or voice) to broadcast immediately to all nearby NGOs.
            </p>
            <Link
              href="/report"
              className="inline-block bg-rose-600 hover:bg-rose-700 text-white font-bold px-6 py-3 rounded-xl text-sm"
            >
              Report Incident Now →
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Request List */}
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Your Requests ({requests.length})
              </h2>
              {requests.map((r) => {
                const isSelected = active?.id === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left p-4 rounded-2xl border-2 transition ${
                      isSelected
                        ? "border-blue-600 bg-white dark:bg-[#121827] shadow-sm"
                        : "border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#121827]/70 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-black text-sm">{r.id}</span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                          r.status === "SUBMITTED"
                            ? "bg-blue-100 text-blue-800"
                            : r.status === "BROADCAST"
                            ? "bg-amber-100 text-amber-800"
                            : r.status === "ACCEPTED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-orange-100 text-orange-800"
                        }`}
                      >
                        {r.status === "BROADCAST" ? `WAIT (${r.seconds_left}s)` : r.status}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                      {r.incident_type?.toUpperCase()} • {r.headcount} ppl @ {r.location_text}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Request Status + Timeline */}
            {active && (
              <div className="lg:col-span-2 space-y-5">
                {renderStatusChip(active)}

                {/* Details Card */}
                <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div>
                      <span className="font-mono text-xs text-slate-500">Request ID: {active.id}</span>
                      <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                        {active.location_text || "Disaster Location"}
                      </h2>
                    </div>
                    <div className="flex gap-2">
                      {active.incident_id && (
                        <>
                          <Link
                            href={`/agent/${active.incident_id}`}
                            className="text-xs font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-3 py-1.5 rounded-xl"
                          >
                            Resource Match View →
                          </Link>
                          {active.medical_consent ? (
                            <Link
                              href={`/medical/${active.incident_id}`}
                              className="text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-xl"
                            >
                              Medical Handover →
                            </Link>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                      <span className="text-slate-400 font-bold uppercase text-[10px] block">Incident</span>
                      <span className="font-bold capitalize">{active.incident_type || "flood"}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                      <span className="text-slate-400 font-bold uppercase text-[10px] block">Headcount</span>
                      <span className="font-bold">{active.headcount || 1} People</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                      <span className="text-slate-400 font-bold uppercase text-[10px] block">Injuries</span>
                      <span className="font-bold">{active.injuries || "None"}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl">
                      <span className="text-slate-400 font-bold uppercase text-[10px] block">Mobility</span>
                      <span className="font-bold">{active.mobility_needs || "None"}</span>
                    </div>
                  </div>

                  {active.ml_analysis ? <MlAdvisoryCard analysis={active.ml_analysis} compact /> : null}

                  {/* Live Audit Timeline */}
                  <div className="pt-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3">
                      Live Coordination Timeline ({events.length} Events)
                    </h3>
                    <div className="space-y-2">
                      {events.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-start justify-between gap-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-[10px] px-2 py-0.5 rounded bg-slate-800 text-white">
                                {ev.type}
                              </span>
                              <span className="font-semibold text-slate-500">{ev.actor}</span>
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
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
