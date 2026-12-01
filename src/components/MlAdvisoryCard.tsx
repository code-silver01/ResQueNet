"use client";

import React from "react";
import type { IncidentMlAnalysisRecord } from "@/lib/ml/types";

export function parseMlAnalysisClient(raw: unknown): IncidentMlAnalysisRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as IncidentMlAnalysisRecord;
  if (!obj.analysis_status) return null;
  return obj;
}

function severityStyle(sev?: string | null) {
  switch (sev) {
    case "Critical":
      return "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800";
    case "High":
      return "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800";
    case "Medium":
      return "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800";
    default:
      return "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800";
  }
}

export function MlSummaryPills({ analysis }: { analysis: unknown }) {
  const rec = parseMlAnalysisClient(analysis);
  if (!rec) return null;

  if (rec.analysis_status === "pending" || rec.analysis_status === "processing") {
    return (
      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 uppercase">
        Pi ML: {rec.analysis_status}
      </span>
    );
  }

  if (rec.analysis_status === "failed") {
    return (
      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 uppercase">
        Pi ML: failed
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {rec.severity_prediction && (
        <span
          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border uppercase tracking-wide ${severityStyle(
            rec.severity_prediction
          )}`}
          title="AI-assisted advisory ML severity computed on Raspberry Pi 4"
        >
          Pi ML: {rec.severity_prediction}
          {typeof rec.severity_confidence === "number"
            ? ` (${Math.round(rec.severity_confidence * 100)}%)`
            : ""}
        </span>
      )}
      {rec.anomaly_detected && (
        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800 uppercase">
          Stat Anomaly
        </span>
      )}
      {rec.anomaly_warnings.length > 0 && (
        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700 uppercase">
          {rec.anomaly_warnings.length} Verification Flag(s)
        </span>
      )}
      {rec.duplicate_candidates?.has_duplicate && rec.duplicate_candidates.top_match && (
        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 uppercase">
          Possible Dup: {rec.duplicate_candidates.top_match.incident_id}
        </span>
      )}
    </div>
  );
}

export default function MlAdvisoryCard({
  analysis,
  compact = false,
}: {
  analysis: unknown;
  compact?: boolean;
}) {
  const rec = parseMlAnalysisClient(analysis);
  if (!rec) return null;

  return (
    <div className="bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400 block">
            RASPBERRY PI 4 EDGE ML • AI-ASSISTED ADVISORY
          </span>
          <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">
            Severity Prediction • Anomaly & Verification • Duplicate Scan
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full border ${
              rec.analysis_status === "completed"
                ? "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                : rec.analysis_status === "failed"
                ? "bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
                : "bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700 animate-pulse"
            }`}
          >
            Status: {rec.analysis_status}
          </span>
          {rec.device_id && (
            <span className="text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700">
              Node: {rec.device_id}
            </span>
          )}
        </div>
      </div>

      {rec.analysis_status === "pending" && (
        <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-[11px] text-slate-600 dark:text-slate-300">
          Queued for Raspberry Pi 4 ML inference. Emergency broadcast and NGO acceptance proceed immediately without waiting.
        </div>
      )}

      {rec.analysis_status === "processing" && (
        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl p-3 text-[11px] text-blue-800 dark:text-blue-200">
          Raspberry Pi 4 is running Severity, Isolation Forest anomaly, and Duplicate Detection models locally...
        </div>
      )}

      {rec.analysis_status === "failed" && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-xl p-3 text-[11px] text-rose-900 dark:text-rose-200">
          Pi ML analysis failed: {rec.error_message || "Unknown worker error"}. Existing emergency dispatch remains unaffected.
        </div>
      )}

      {rec.analysis_status === "completed" && (
        <>
          {rec.unavailable_features.length > 0 && (
            <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
              <strong>Unknown / Unavailable Input Features:</strong>{" "}
              <span className="font-mono">{rec.unavailable_features.join(", ")}</span> (left unprovided rather than
              fabricated; see model imputation note).
            </div>
          )}

          <div className={`grid gap-3 ${compact ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1 lg:grid-cols-3"}`}>
            {/* A. Advisory ML Severity */}
            <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  1. ML Severity (Advisory)
                </span>
                {rec.severity_prediction && (
                  <span
                    className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${severityStyle(
                      rec.severity_prediction
                    )}`}
                  >
                    {rec.severity_prediction}
                    {typeof rec.severity_confidence === "number"
                      ? ` • ${(rec.severity_confidence * 100).toFixed(1)}%`
                      : ""}
                  </span>
                )}
              </div>

              {rec.severity_probabilities ? (
                <div className="space-y-1 pt-1">
                  {["Critical", "High", "Medium", "Low"].map((label) => {
                    const prob = Number(rec.severity_probabilities?.[label] ?? 0);
                    return (
                      <div key={label} className="flex items-center gap-2 text-[10px] font-mono">
                        <span className="w-14 text-slate-500 dark:text-slate-400">{label}</span>
                        <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              label === "Critical"
                                ? "bg-rose-500"
                                : label === "High"
                                ? "bg-orange-500"
                                : label === "Medium"
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.round(prob * 100)}%` }}
                          />
                        </div>
                        <span className="w-10 text-right font-semibold">{Math.round(prob * 100)}%</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">No severity breakdown stored.</p>
              )}
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Rule-based priority score remains authoritative.
              </p>
            </div>

            {/* B. Separated Isolation Forest & Deterministic Validation Warnings */}
            <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                2. Anomaly & Verification Checks
              </span>

              <div className="bg-white dark:bg-[#161D2F] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-slate-500">
                    Isolation Forest (Statistical)
                  </span>
                  {rec.anomaly_detected !== null && (
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                        rec.anomaly_detected
                          ? "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800"
                          : "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                      }`}
                    >
                      {rec.anomaly_detected ? "OUTLIER (-1)" : "NORMAL (+1)"}
                    </span>
                  )}
                </div>
                {typeof rec.anomaly_score === "number" && (
                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    Anomaly Score:{" "}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {rec.anomaly_score.toFixed(4)}
                    </strong>
                  </div>
                )}
                {rec.anomaly_explanation && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {rec.anomaly_explanation}
                  </p>
                )}
              </div>

              <div className="bg-white dark:bg-[#161D2F] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-slate-500">
                    Deterministic Validation Warnings
                  </span>
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                      rec.anomaly_warnings.length > 0
                        ? "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700"
                        : "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                    }`}
                  >
                    {rec.anomaly_warnings.length > 0 ? `${rec.anomaly_warnings.length} FLAG(S)` : "PASS"}
                  </span>
                </div>
                {rec.anomaly_warnings.length > 0 ? (
                  <ul className="space-y-1">
                    {rec.anomaly_warnings.map((w) => (
                      <li
                        key={w.code}
                        className="text-[11px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 rounded px-2 py-1"
                      >
                        <span className="font-mono font-bold text-[10px]">[{w.code}]</span> {w.message}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    No deterministic field conflicts found among provided inputs.
                  </p>
                )}
              </div>
            </div>

            {/* C. Duplicate Emergency Detection */}
            <div
              className={`bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2 ${
                compact ? "md:col-span-2" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  3. Duplicate Emergency Detection
                </span>
                {rec.duplicate_candidates && (
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                      rec.duplicate_candidates.has_duplicate
                        ? "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800"
                        : "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                    }`}
                  >
                    {rec.duplicate_candidates.has_duplicate
                      ? "POSSIBLE DUPLICATE"
                      : `UNIQUE (${rec.duplicate_candidates.candidates_checked} checked)`}
                  </span>
                )}
              </div>

              {rec.duplicate_candidates ? (
                rec.duplicate_candidates.matches.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No prior incidents matched during Pi duplicate check.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {rec.duplicate_candidates.matches.slice(0, 3).map((m) => (
                      <div
                        key={m.incident_id}
                        className={`rounded-lg border p-2 text-[11px] ${
                          m.is_duplicate
                            ? "bg-blue-50/80 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800"
                            : "bg-white dark:bg-[#161D2F] border-slate-200 dark:border-slate-800"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span className="font-mono text-slate-800 dark:text-slate-100">
                            {m.incident_id} ({m.incident_type})
                          </span>
                          <span
                            className={`font-mono ${
                              m.is_duplicate ? "text-blue-700 dark:text-blue-300" : "text-slate-500"
                            }`}
                          >
                            {(m.duplicate_probability * 100).toFixed(1)}%{" "}
                            {m.is_duplicate ? "• Human Review Required" : "• Below Threshold"}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 truncate">{m.location_text}</p>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                          <span>cos:{m.features.cosine_similarity.toFixed(2)}</span>
                          <span>fuzzy:{m.features.fuzzy_similarity.toFixed(2)}</span>
                          <span>loc:{m.features.same_location}</span>
                          <span>type:{m.features.same_type}</span>
                          <span>Δt:{m.features.time_difference_min.toFixed(1)}m</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <p className="text-[11px] text-slate-400">No duplicate scan payload stored.</p>
              )}
            </div>
          </div>

          <p className="text-[10px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-2">
            AI-assisted advisory assessment trained on synthetic prototype data (Severity 89.5% held-out acc; Duplicate
            76.7% acc / 94.4% prec / 56.7% rec; Anomaly 94.6% acc / 46% prec & rec). Not real-world clinical validation.
            Never auto-rejects or alters rescue dispatch.
          </p>
        </>
      )}
    </div>
  );
}
