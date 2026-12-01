"use client";

import React, { useEffect, useState, useCallback } from "react";
import SafetyBanner from "@/components/SafetyBanner";
import Navbar from "@/components/Navbar";
import MlAdvisoryCard, { MlSummaryPills } from "@/components/MlAdvisoryCard";

interface NgoJob {
  id: string;
  request_id: string;
  ngo_id: string;
  status: string;
  approved_at: string | null;
  portal_ref: string | null;
  log: Array<{ ts: string; step: string; detail: string }>;
  screenshot_url: string | null;
  ts: string;
}

interface NgoRequest {
  id: string;
  status: string;
  view_status: "NEW" | "ACCEPTED" | "CLAIMED_BY_OTHER" | "EXPIRED";
  seconds_left: number;
  accepted_by_ngo_id: string | null;
  accepted_ngo_name: string | null;
  incident_type: string;
  emergency_type: string;
  headcount: number;
  injuries: string;
  mobility_needs: string;
  location_text: string;
  medical_consent: number;
  ml_analysis?: unknown;
  consented_medical_profile: {
    name: string;
    blood_type: string;
    allergies: string;
    conditions: string;
    medications: string;
    emergency_contact_name: string;
    emergency_contact_phone: string;
  } | null;
  job: NgoJob | null;
}

export default function NgoClient({ ngoId }: { ngoId: string }) {
  const [ngoInfo, setNgoInfo] = useState<{ id: string; name: string; worker_name: string; region: string } | null>(
    null
  );
  const [device, setDevice] = useState<{ id: string; online: boolean; last_seen_at: string | null } | null>(null);
  const [requests, setRequests] = useState<NgoRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  const fetchNgoQueue = useCallback(async () => {
    try {
      const res = await fetch("/api/ngo/requests", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setNgoInfo(data.ngo || null);
      setDevice(data.device || null);
      setRequests(data.requests || []);
    } catch {
      // ignore transient poll hiccups
    }
  }, []);

  useEffect(() => {
    fetchNgoQueue();
    const timer = setInterval(fetchNgoQueue, 1000);
    return () => clearInterval(timer);
  }, [fetchNgoQueue]);

  const handleAccept = async (requestId: string) => {
    setBusyId(requestId);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/ngo/requests/${encodeURIComponent(requestId)}/accept`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setActionMsg({ type: "err", text: data.error || `Accept rejected (${res.status})` });
      } else {
        setActionMsg({ type: "ok", text: `Accepted ${requestId}. Job ${data.jobId} queued for browser worker.` });
      }
      await fetchNgoQueue();
    } catch (err: unknown) {
      setActionMsg({ type: "err", text: err instanceof Error ? err.message : "Accept error" });
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveJob = async (jobId: string) => {
    setBusyId(jobId);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/ngo/jobs/${encodeURIComponent(jobId)}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setActionMsg({ type: "err", text: data.error || "Approval failed" });
      } else {
        setActionMsg({ type: "ok", text: `Approved job ${jobId}. Playwright worker is submitting now.` });
      }
      await fetchNgoQueue();
    } catch (err: unknown) {
      setActionMsg({ type: "err", text: err instanceof Error ? err.message : "Approval error" });
    } finally {
      setBusyId(null);
    }
  };

  const renderViewBadge = (req: NgoRequest) => {
    if (req.view_status === "NEW") {
      return (
        <span className="inline-flex items-center gap-2 bg-rose-600 text-white text-xs font-black px-3.5 py-1.5 rounded-full animate-pulse">
          NEW • {req.seconds_left}s LEFT
        </span>
      );
    }
    if (req.view_status === "ACCEPTED") {
      return (
        <span className="inline-flex items-center gap-1.5 bg-emerald-600 text-white text-xs font-black px-3.5 py-1.5 rounded-full">
          ✓ ACCEPTED
        </span>
      );
    }
    if (req.view_status === "CLAIMED_BY_OTHER") {
      return (
        <span className="inline-flex items-center gap-1.5 bg-slate-600 text-white text-xs font-black px-3.5 py-1.5 rounded-full">
          CLAIMED BY ANOTHER NGO ({req.accepted_by_ngo_id})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 bg-orange-600 text-white text-xs font-black px-3.5 py-1.5 rounded-full">
        REQUEST EXPIRED
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-16">
      <SafetyBanner />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        {/* Header */}
        <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div>
            <span className="inline-block bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold px-3 py-0.5 rounded-full uppercase tracking-wider mb-1">
              NGO RESPONDER CONSOLE • {ngoId}
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              {ngoInfo?.name || ngoId}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Assigned Worker: <strong>{ngoInfo?.worker_name || "Responder"}</strong> • Sector:{" "}
              {ngoInfo?.region || "Field"}
            </p>
          </div>

          {/* Hardware Pi Box Online/Offline Status */}
          <div className="flex items-center gap-3">
            {device ? (
              <div
                className={`px-4 py-2.5 rounded-2xl border-2 text-xs font-black flex items-center gap-2 ${device.online
                    ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-200"
                    : "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                  }`}
              >
                <span
                  className={`w-3 h-3 rounded-full ${device.online ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                    }`}
                />
                <span>{device.online ? "PI BOX ONLINE" : "PI BOX OFFLINE"}</span>
              </div>
            ) : (
              <div className="px-4 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-500">
                Web-Only Responder
              </div>
            )}
          </div>
        </div>

        {actionMsg && (
          <div
            className={`p-4 rounded-2xl border text-sm font-bold ${actionMsg.type === "ok"
                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-900 dark:text-emerald-200"
                : "bg-rose-50 dark:bg-rose-950/60 border-rose-400 text-rose-900 dark:text-rose-200"
              }`}
          >
            {actionMsg.text}
          </div>
        )}

        {/* Request Queue */}
        {requests.length === 0 ? (
          <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-2">
            <div className="text-4xl">📡</div>
            <h2 className="text-xl font-extrabold">Listening for Broadcast Requests...</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Any incoming citizen SOS will appear immediately across all NGO consoles with a live countdown.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {requests.map((req) => (
              <div
                key={req.id}
                className={`bg-white dark:bg-[#121827] border-2 rounded-3xl p-6 shadow-sm space-y-5 ${req.view_status === "NEW"
                    ? "border-rose-500"
                    : req.view_status === "ACCEPTED"
                      ? "border-emerald-500"
                      : "border-slate-200 dark:border-slate-800 opacity-90"
                  }`}
              >
                {/* Request Header */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-lg font-black text-slate-900 dark:text-white">
                        {req.id}
                      </span>
                      {renderViewBadge(req)}
                      <MlSummaryPills analysis={req.ml_analysis} />
                    </div>
                    <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
                      {req.incident_type?.toUpperCase()} — {req.location_text}
                    </h2>
                  </div>

                  {req.view_status === "NEW" && (
                    <button
                      type="button"
                      onClick={() => handleAccept(req.id)}
                      disabled={busyId === req.id}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-black px-6 py-4 rounded-2xl text-base shadow-md transition disabled:opacity-50"
                    >
                      {busyId === req.id ? "Claiming..." : "✓ Accept Request (Web Fallback)"}
                    </button>
                  )}
                </div>

                {/* Request Specs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Emergency</span>
                    <span className="font-bold">{req.emergency_type}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Headcount</span>
                    <span className="font-bold">{req.headcount} People</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Injuries</span>
                    <span className="font-bold">{req.injuries}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Mobility</span>
                    <span className="font-bold">{req.mobility_needs}</span>
                  </div>
                </div>

                {/* Consented Medical Handover */}
                {req.consented_medical_profile && (
                  <div className="bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-2xl p-4 text-xs space-y-1">
                    <div className="font-extrabold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                      🩺 Consented Medical Handover Attached
                    </div>
                    <p>
                      <strong>Patient:</strong> {req.consented_medical_profile.name} •{" "}
                      <strong>Blood Type:</strong> {req.consented_medical_profile.blood_type}
                    </p>
                    <p>
                      <strong>Allergies:</strong> {req.consented_medical_profile.allergies} •{" "}
                      <strong>Conditions:</strong> {req.consented_medical_profile.conditions}
                    </p>
                    <p>
                      <strong>Medications:</strong> {req.consented_medical_profile.medications} •{" "}
                      <strong>Emergency Contact:</strong>{" "}
                      {req.consented_medical_profile.emergency_contact_name} (
                      {req.consented_medical_profile.emergency_contact_phone})
                    </p>
                  </div>
                )}

                {req.ml_analysis ? <MlAdvisoryCard analysis={req.ml_analysis} compact /> : null}

                {/* Automation Panel when accepted by THIS NGO */}
                {req.view_status === "ACCEPTED" && req.job && (
                  <div className="bg-slate-50 dark:bg-slate-900/90 border-2 border-blue-500/40 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                          PLAYWRIGHT AUTOMATION WORKER • {req.job.id}
                        </span>
                        <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                          Portal Auto-Fill & Human Approval Gate
                        </h3>
                      </div>
                      <span
                        className={`text-xs font-black px-3 py-1.5 rounded-full uppercase ${req.job.status === "AWAITING_APPROVAL"
                            ? "bg-amber-500 text-white animate-pulse"
                            : req.job.status === "SUBMITTED"
                              ? "bg-emerald-600 text-white"
                              : req.job.status === "FAILED"
                                ? "bg-rose-600 text-white"
                                : "bg-blue-600 text-white"
                          }`}
                      >
                        {req.job.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Step Log */}
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {req.job.log.map((entry, idx) => (
                          <div
                            key={idx}
                            className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                                {entry.step}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {new Date(entry.ts).toLocaleTimeString()}
                              </span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-300 mt-0.5">{entry.detail}</p>
                          </div>
                        ))}
                      </div>

                      {/* Screenshot & Approval */}
                      <div className="space-y-3">
                        {req.job.screenshot_url ? (
                          <div className="bg-white dark:bg-[#121827] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                            <div className="text-[11px] font-bold text-slate-500 mb-1.5">
                              Pre-filled Response Portal Screenshot (Click to zoom):
                            </div>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={req.job.screenshot_url}
                              alt="Filled NGO response portal screenshot"
                              onClick={() => setLightboxImg(req.job!.screenshot_url)}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                            />
                          </div>
                        ) : (
                          <div className="bg-amber-50 dark:bg-amber-950/30 p-5 rounded-xl border border-dashed border-amber-400 dark:border-amber-700 text-xs space-y-2">
                            <div className="font-extrabold text-amber-900 dark:text-amber-200">
                              ⏳ Waiting for Presenter Laptop Worker (`npm run agent`)
                            </div>
                            <p className="text-amber-800 dark:text-amber-300">
                              Open a 2nd terminal in <code className="font-mono">ResQueNet</code> and run:
                            </p>
                            <pre className="bg-slate-900 text-emerald-300 font-mono text-xs px-3 py-2 rounded-lg overflow-x-auto">
                              npm run agent
                            </pre>
                            <p className="text-[11px] text-amber-700 dark:text-amber-400">
                              It will claim {req.job.id}, visibly open `/portals/ngo-response` in Chromium, fill the form, and pause here for your approval.
                            </p>
                          </div>
                        )}

                        {req.job.status === "AWAITING_APPROVAL" && !req.job.approved_at && (
                          <button
                            type="button"
                            onClick={() => handleApproveJob(req.job!.id)}
                            disabled={busyId === req.job.id}
                            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3.5 px-4 rounded-xl shadow-md transition text-sm"
                          >
                            {busyId === req.job.id
                              ? "Sending Approval..."
                              : "✓ Approve Submission (Allow Worker to Click Submit)"}
                          </button>
                        )}

                        {req.job.approved_at && req.job.status !== "SUBMITTED" && (
                          <div className="bg-blue-50 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs font-bold p-3 rounded-xl">
                            ✓ Supervisor approved at {new Date(req.job.approved_at).toLocaleTimeString()}. Worker submitting form...
                          </div>
                        )}

                        {req.job.status === "SUBMITTED" && req.job.portal_ref && (
                          <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-400 text-emerald-900 dark:text-emerald-200 p-4 rounded-xl">
                            <div className="text-xs font-bold uppercase">Final Portal Reference</div>
                            <div className="text-2xl font-mono font-black mt-0.5">{req.job.portal_ref}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      {lightboxImg && (
        <div
          className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4"
          onClick={() => setLightboxImg(null)}
        >
          <div className="max-w-4xl w-full bg-white dark:bg-slate-900 rounded-2xl overflow-hidden p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={lightboxImg} alt="Full screenshot" className="w-full max-h-[85vh] object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
