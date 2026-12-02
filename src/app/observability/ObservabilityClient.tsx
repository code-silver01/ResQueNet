"use client";

import React, { useCallback, useEffect, useState } from "react";
import SafetyBanner from "@/components/SafetyBanner";
import Navbar from "@/components/Navbar";
import type { ObservabilityMetricsResponse } from "@/lib/observability/store";

const WINDOW_OPTIONS = [
  { minutes: 5, label: "5m" },
  { minutes: 15, label: "15m" },
  { minutes: 60, label: "1h" },
  { minutes: 360, label: "6h" },
  { minutes: 1440, label: "24h" },
];

export default function ObservabilityClient() {
  const [windowMinutes, setWindowMinutes] = useState<number>(60);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [data, setData] = useState<ObservabilityMetricsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = useCallback(async () => {
    try {
      const res = await fetch(`/api/observability/metrics?window=${windowMinutes}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setData(json as ObservabilityMetricsResponse);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load metrics");
    } finally {
      setLoading(false);
    }
  }, [windowMinutes]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const res = await fetch(`/api/observability/metrics?window=${windowMinutes}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        if (active) {
          setData(json as ObservabilityMetricsResponse);
          setError(null);
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load metrics");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    const initialTimer = setTimeout(() => {
      void load();
    }, 0);

    const intervalTimer = autoRefresh
      ? setInterval(() => {
          void load();
        }, 5000)
      : null;

    return () => {
      active = false;
      clearTimeout(initialTimer);
      if (intervalTimer) clearInterval(intervalTimer);
    };
  }, [windowMinutes, autoRefresh]);

  const summary = data?.summary;
  const timeline = data?.timeline ?? [];
  const maxTrafficBucket = Math.max(1, ...timeline.map((b) => b.requests));
  const maxLatencyMs = Math.max(
    10,
    ...timeline.map((b) => Math.max(b.avgLatencyMs, b.p95LatencyMs))
  );

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#121316] text-[#202124] dark:text-[#E8EAED] pb-16 transition-colors duration-200">
      <SafetyBanner />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="bg-blue-500/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-bold text-xs px-2.5 py-0.5 rounded-full uppercase tracking-wider border border-blue-500/30">
                CUSTOM SQLITE OBSERVABILITY
              </span>
              {data && (
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  Updated {new Date(data.generatedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              RESQNET — Application Observability
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Real request telemetry persisted in SQLite (<code className="font-mono">api_request_metrics</code>,{" "}
              {data?.retentionDays ?? 7}-day retention). Excludes <code className="font-mono">/api/observability/metrics</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-xl p-1">
              {WINDOW_OPTIONS.map((opt) => (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => setWindowMinutes(opt.minutes)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    windowMinutes === opt.minutes
                      ? "bg-[#151b5b] text-white dark:bg-blue-600"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${
                autoRefresh
                  ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                  : "bg-white text-slate-600 border-slate-300 dark:bg-[#1E1F23] dark:text-slate-300 dark:border-slate-700"
              }`}
            >
              {autoRefresh ? "● Auto 5s" : "○ Paused"}
            </button>

            <button
              type="button"
              onClick={() => void fetchMetrics()}
              className="bg-white dark:bg-[#1E1F23] hover:bg-slate-100 dark:hover:bg-[#282A2E] text-slate-700 dark:text-slate-200 font-bold px-3.5 py-2 rounded-xl text-xs border border-slate-300 dark:border-slate-700 shadow-2xs transition"
            >
              🔄 Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-2xl p-4 text-sm font-medium">
            Could not refresh observability metrics: {error}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Total Requests
            </span>
            <div className="text-2xl font-black mt-1 font-mono text-slate-900 dark:text-white">
              {loading && !summary ? "—" : summary?.totalRequests ?? 0}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Last {windowMinutes}m window
            </span>
          </div>

          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Requests / Min
            </span>
            <div className="text-2xl font-black mt-1 font-mono text-blue-600 dark:text-blue-400">
              {loading && !summary ? "—" : summary?.requestsPerMinute ?? 0}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Window avg: {summary?.avgRequestsPerMinuteInWindow ?? 0}/m
            </span>
          </div>

          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Failed Requests
            </span>
            <div
              className={`text-2xl font-black mt-1 font-mono ${
                (summary?.failedRequests ?? 0) > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {loading && !summary ? "—" : summary?.failedRequests ?? 0}
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono mt-0.5">
              <span className="text-amber-600 dark:text-amber-400 font-bold">
                4xx: {summary?.clientErrors4xx ?? 0}
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                5xx: {summary?.serverErrors5xx ?? 0}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Error Rate
            </span>
            <div
              className={`text-2xl font-black mt-1 font-mono ${
                (summary?.errorRatePercent ?? 0) >= 5
                  ? "text-rose-600 dark:text-rose-400"
                  : (summary?.errorRatePercent ?? 0) > 0
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {loading && !summary ? "—" : `${summary?.errorRatePercent ?? 0}%`}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              (failed / total) × 100
            </span>
          </div>

          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Avg Latency
            </span>
            <div className="text-2xl font-black mt-1 font-mono text-slate-900 dark:text-white">
              {loading && !summary ? "—" : `${summary?.avgResponseTimeMs ?? 0} ms`}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Arithmetic mean
            </span>
          </div>

          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              P95 Latency
            </span>
            <div className="text-2xl font-black mt-1 font-mono text-indigo-600 dark:text-indigo-400">
              {loading && !summary ? "—" : `${summary?.p95ResponseTimeMs ?? 0} ms`}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Nearest-rank 95th %ile
            </span>
          </div>

          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Active Devices
            </span>
            <div
              className={`text-2xl font-black mt-1 font-mono ${
                (summary?.activeDevicesCount ?? 0) > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {loading && !summary ? "—" : summary?.activeDevicesCount ?? 0}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Seen in last {summary?.activeDeviceWindowMinutes ?? 5}m
            </span>
          </div>
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Request Traffic & 4xx/5xx Chart */}
          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Request Traffic &amp; Errors Over Time
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {data?.bucketMinutes ?? 1}m buckets • Peak: {maxTrafficBucket} req/bucket
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span className="flex items-center gap-1 text-blue-600 dark:text-blue-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" /> 2xx/3xx
                </span>
                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> 4xx
                </span>
                <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> 5xx
                </span>
              </div>
            </div>

            {timeline.every((b) => b.requests === 0) ? (
              <div className="h-44 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                No recorded API requests in the selected {windowMinutes}m window yet.
              </div>
            ) : (
              <div>
                <div className="h-44 flex items-end gap-1 pt-2 border-b border-slate-200 dark:border-slate-800">
                  {timeline.map((b) => {
                    const okCount = Math.max(0, b.requests - b.clientErrors4xx - b.serverErrors5xx);
                    const totalPct = (b.requests / maxTrafficBucket) * 100;
                    const okPct = b.requests > 0 ? (okCount / b.requests) * 100 : 0;
                    const err4Pct = b.requests > 0 ? (b.clientErrors4xx / b.requests) * 100 : 0;
                    const err5Pct = b.requests > 0 ? (b.serverErrors5xx / b.requests) * 100 : 0;
                    return (
                      <div
                        key={b.bucketStart}
                        title={`${b.label} UTC: ${b.requests} total (${okCount} ok, ${b.clientErrors4xx} 4xx, ${b.serverErrors5xx} 5xx)`}
                        className="flex-1 h-full flex flex-col justify-end group"
                      >
                        <div
                          className="w-full rounded-t-xs overflow-hidden flex flex-col-reverse transition-all group-hover:opacity-80"
                          style={{ height: `${b.requests > 0 ? Math.max(4, totalPct) : 0}%` }}
                        >
                          {okCount > 0 && (
                            <div className="bg-blue-500 w-full" style={{ height: `${okPct}%` }} />
                          )}
                          {b.clientErrors4xx > 0 && (
                            <div className="bg-amber-500 w-full" style={{ height: `${err4Pct}%` }} />
                          )}
                          {b.serverErrors5xx > 0 && (
                            <div className="bg-rose-500 w-full" style={{ height: `${err5Pct}%` }} />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1.5">
                  <span>{timeline[0]?.label} UTC</span>
                  <span>{timeline[Math.floor(timeline.length / 2)]?.label} UTC</span>
                  <span>{timeline[timeline.length - 1]?.label} UTC</span>
                </div>
              </div>
            )}
          </div>

          {/* Latency Trend Chart (Avg vs P95) */}
          <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Response Latency Trend (Avg vs P95)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Scale: 0 – {Math.round(maxLatencyMs)} ms ({data?.percentileMethod || "Nearest-rank"})
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <span className="w-3 h-0.5 bg-emerald-500 inline-block" /> Avg (ms)
                </span>
                <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                  <span className="w-3 h-0.5 bg-indigo-500 inline-block" /> P95 (ms)
                </span>
              </div>
            </div>

            {timeline.every((b) => b.requests === 0) ? (
              <div className="h-44 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Latency points appear automatically once API requests are observed.
              </div>
            ) : (
              <div>
                <div className="h-44 border-b border-slate-200 dark:border-slate-800">
                  <svg viewBox="0 0 600 160" preserveAspectRatio="none" className="w-full h-full">
                    <line x1="0" y1="80" x2="600" y2="80" stroke="currentColor" strokeOpacity="0.1" />
                    <polyline
                      fill="none"
                      stroke="#6366f1"
                      strokeWidth="2.5"
                      points={timeline
                        .map((b, i) => {
                          const x = timeline.length > 1 ? (i / (timeline.length - 1)) * 600 : 300;
                          const y = 152 - (b.p95LatencyMs / maxLatencyMs) * 140;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(" ")}
                    />
                    <polyline
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="2.5"
                      points={timeline
                        .map((b, i) => {
                          const x = timeline.length > 1 ? (i / (timeline.length - 1)) * 600 : 300;
                          const y = 152 - (b.avgLatencyMs / maxLatencyMs) * 140;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(" ")}
                    />
                  </svg>
                </div>
                <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1.5">
                  <span>{timeline[0]?.label} UTC</span>
                  <span>{timeline[Math.floor(timeline.length / 2)]?.label} UTC</span>
                  <span>{timeline[timeline.length - 1]?.label} UTC</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Endpoint Breakdown Table */}
        <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                API Endpoint Request &amp; Error Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Grouped by HTTP method and normalized route pattern (no raw IDs or query strings).
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {data?.endpointBreakdown.length ?? 0} active endpoints
            </span>
          </div>

          {!data || data.endpointBreakdown.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No instrumented API calls recorded in the last {windowMinutes} minutes. Trigger citizen, NGO, district, or Raspberry Pi device actions to see real measurements.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 pr-3">Method</th>
                    <th className="py-2.5 pr-3">Normalized Endpoint</th>
                    <th className="py-2.5 pr-3 text-right">Requests</th>
                    <th className="py-2.5 pr-3 text-right">OK</th>
                    <th className="py-2.5 pr-3 text-right">4xx</th>
                    <th className="py-2.5 pr-3 text-right">5xx</th>
                    <th className="py-2.5 pr-3 text-right">Err %</th>
                    <th className="py-2.5 pr-3 text-right">Avg (ms)</th>
                    <th className="py-2.5 pr-3 text-right">P95 (ms)</th>
                    <th className="py-2.5 text-right">Last Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                  {data.endpointBreakdown.map((row) => (
                    <tr
                      key={`${row.method}:${row.endpoint}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 pr-3 font-bold">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] ${
                            row.method === "POST"
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {row.method}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-900 dark:text-slate-100 font-semibold">
                        {row.endpoint}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-bold">{row.totalRequests}</td>
                      <td className="py-2.5 pr-3 text-right text-emerald-600 dark:text-emerald-400">
                        {row.successCount}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-amber-600 dark:text-amber-400 font-bold">
                        {row.clientErrors4xx}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-rose-600 dark:text-rose-400 font-bold">
                        {row.serverErrors5xx}
                      </td>
                      <td className="py-2.5 pr-3 text-right">{row.errorRatePercent}%</td>
                      <td className="py-2.5 pr-3 text-right">{row.avgLatencyMs}</td>
                      <td className="py-2.5 pr-3 text-right font-bold">{row.p95LatencyMs}</td>
                      <td className="py-2.5 text-right">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            row.lastStatusCode >= 500
                              ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                              : row.lastStatusCode >= 400
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          }`}
                        >
                          {row.lastStatusCode}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent 4xx / 5xx Failure Log */}
        <div className="bg-white dark:bg-[#1E1F23] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white mb-1">
            Recent Failed Requests (4xx / 5xx)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Aggregate status log only—request bodies, headers, tokens, and PII are never stored.
          </p>

          {!data || data.recentFailures.length === 0 ? (
            <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3">
              Zero 4xx or 5xx responses recorded in the current {windowMinutes}m window.
            </div>
          ) : (
            <div className="space-y-1.5 font-mono text-xs">
              {data.recentFailures.map((fail, idx) => (
                <div
                  key={`${fail.timestamp}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        fail.statusCode >= 500
                          ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                      }`}
                    >
                      HTTP {fail.statusCode}
                    </span>
                    <span className="font-bold text-slate-700 dark:text-slate-300">{fail.method}</span>
                    <span className="text-slate-900 dark:text-slate-100">{fail.endpoint}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{fail.durationMs} ms</span>
                    <span>{new Date(fail.timestamp).toLocaleTimeString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
