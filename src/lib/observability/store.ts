import { getDbClient } from "@/lib/db/index";

export const METRICS_RETENTION_DAYS = 7;
export const ACTIVE_DEVICE_WINDOW_MS = 5 * 60 * 1000;
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;

const globalForObsStore = globalThis as unknown as {
  __resqnetLastMetricsPruneMs?: number;
};

export interface ApiMetricSampleInput {
  timestamp?: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
}

export interface EndpointMetricSummary {
  method: string;
  endpoint: string;
  totalRequests: number;
  successCount: number;
  clientErrors4xx: number;
  serverErrors5xx: number;
  failedRequests: number;
  errorRatePercent: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  lastStatusCode: number;
  lastSeenAt: string;
}

export interface TimelineBucket {
  bucketStart: string;
  label: string;
  requests: number;
  clientErrors4xx: number;
  serverErrors5xx: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
}

export interface RecentFailureSample {
  timestamp: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
}

export interface ObservabilityMetricsResponse {
  generatedAt: string;
  windowMinutes: number;
  bucketMinutes: number;
  retentionDays: number;
  percentileMethod: string;
  summary: {
    totalRequests: number;
    requestsPerMinute: number;
    avgRequestsPerMinuteInWindow: number;
    failedRequests: number;
    clientErrors4xx: number;
    serverErrors5xx: number;
    errorRatePercent: number;
    avgResponseTimeMs: number;
    p95ResponseTimeMs: number;
    activeDevicesCount: number;
    activeDeviceWindowMinutes: number;
  };
  endpointBreakdown: EndpointMetricSummary[];
  timeline: TimelineBucket[];
  recentFailures: RecentFailureSample[];
}

/**
 * Nearest-rank 95th percentile (`ceil(0.95 * N)`-th 1-based sorted sample).
 * Returns `0` for empty datasets.
 */
export function computeP95NearestRank(sortedAsc: number[]): number {
  if (sortedAsc.length === 0) return 0;
  const rankIdx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil(0.95 * sortedAsc.length) - 1)
  );
  return Number(sortedAsc[rankIdx].toFixed(2));
}

function round2(val: number): number {
  return Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
}

/**
 * Persists a single normalized API request observation into SQLite (`api_request_metrics`)
 * and opportunistically enforces 7-day retention without ever interrupting callers.
 */
export async function recordApiRequestMetric(input: ApiMetricSampleInput): Promise<void> {
  try {
    if (input.endpoint === "/api/observability/metrics" || input.endpoint === "/api/metrics") {
      return;
    }

    const db = await getDbClient();
    const nowMs = Date.now();
    const timestamp = input.timestamp || new Date(nowMs).toISOString();
    const method = (input.method || "GET").toUpperCase().slice(0, 16);
    const endpoint = (input.endpoint || "/api/unknown").slice(0, 180);
    const statusCode = Number.isFinite(input.statusCode) ? Math.trunc(input.statusCode) : 500;
    const durationMs =
      Number.isFinite(input.durationMs) && input.durationMs >= 0
        ? round2(input.durationMs)
        : 0;

    await db.run(
      `INSERT INTO api_request_metrics (timestamp, method, endpoint, status_code, duration_ms)
       VALUES (?, ?, ?, ?, ?)`,
      [timestamp, method, endpoint, statusCode, durationMs]
    );

    const lastPrune = globalForObsStore.__resqnetLastMetricsPruneMs ?? 0;
    if (nowMs - lastPrune >= PRUNE_INTERVAL_MS) {
      globalForObsStore.__resqnetLastMetricsPruneMs = nowMs;
      const retentionCutoff = new Date(
        nowMs - METRICS_RETENTION_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      await db.run("DELETE FROM api_request_metrics WHERE timestamp < ?", [retentionCutoff]);
    }
  } catch {
    // Observability persistence must never break emergency operations
  }
}

export async function pruneExpiredApiMetrics(nowMs = Date.now()): Promise<number> {
  const db = await getDbClient();
  const retentionCutoff = new Date(
    nowMs - METRICS_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const res = await db.run("DELETE FROM api_request_metrics WHERE timestamp < ?", [retentionCutoff]);
  return res.changes;
}

interface RawMetricRow {
  timestamp: string;
  method: string;
  endpoint: string;
  status_code: number;
  duration_ms: number;
}

export async function getObservabilityMetrics(
  requestedWindowMinutes = 60,
  nowMs = Date.now()
): Promise<ObservabilityMetricsResponse> {
  const windowMinutes = Math.min(10080, Math.max(1, Math.trunc(requestedWindowMinutes || 60)));
  const db = await getDbClient();

  const windowStartMs = nowMs - windowMinutes * 60 * 1000;
  const windowStartIso = new Date(windowStartMs).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const rolling1mCutoffIso = new Date(nowMs - 60 * 1000).toISOString();
  const activeDeviceCutoffIso = new Date(nowMs - ACTIVE_DEVICE_WINDOW_MS).toISOString();

  const rows = await db.all<RawMetricRow>(
    `SELECT timestamp, method, endpoint, status_code, duration_ms
     FROM api_request_metrics
     WHERE timestamp >= ? AND timestamp <= ?
     ORDER BY timestamp ASC`,
    [windowStartIso, nowIso]
  );

  const rpmRow = await db.get<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM api_request_metrics
     WHERE timestamp >= ? AND timestamp <= ?`,
    [rolling1mCutoffIso, nowIso]
  );

  const activeDeviceRow = await db.get<{ count: number }>(
    `SELECT COUNT(DISTINCT id) AS count
     FROM devices
     WHERE last_seen_at IS NOT NULL AND last_seen_at >= ?`,
    [activeDeviceCutoffIso]
  );

  let clientErrors4xx = 0;
  let serverErrors5xx = 0;
  let durationSum = 0;
  const durations: number[] = [];

  const groupMap = new Map<
    string,
    {
      method: string;
      endpoint: string;
      total: number;
      success: number;
      err4xx: number;
      err5xx: number;
      durations: number[];
      durationSum: number;
      lastStatusCode: number;
      lastSeenAt: string;
    }
  >();

  const recentFailures: RecentFailureSample[] = [];

  for (const row of rows) {
    const status = Number(row.status_code);
    const dur = Math.max(0, Number(row.duration_ms) || 0);
    durationSum += dur;
    durations.push(dur);

    const is4xx = status >= 400 && status < 500;
    const is5xx = status >= 500;
    if (is4xx) clientErrors4xx++;
    if (is5xx) serverErrors5xx++;

    if (is4xx || is5xx) {
      recentFailures.push({
        timestamp: row.timestamp,
        method: row.method,
        endpoint: row.endpoint,
        statusCode: status,
        durationMs: round2(dur),
      });
    }

    const key = `${row.method} ${row.endpoint}`;
    let group = groupMap.get(key);
    if (!group) {
      group = {
        method: row.method,
        endpoint: row.endpoint,
        total: 0,
        success: 0,
        err4xx: 0,
        err5xx: 0,
        durations: [],
        durationSum: 0,
        lastStatusCode: status,
        lastSeenAt: row.timestamp,
      };
      groupMap.set(key, group);
    }

    group.total++;
    if (is4xx) group.err4xx++;
    else if (is5xx) group.err5xx++;
    else group.success++;

    group.durationSum += dur;
    group.durations.push(dur);
    if (row.timestamp >= group.lastSeenAt) {
      group.lastSeenAt = row.timestamp;
      group.lastStatusCode = status;
    }
  }

  const totalRequests = rows.length;
  const failedRequests = clientErrors4xx + serverErrors5xx;
  const errorRatePercent = totalRequests > 0 ? round2((failedRequests / totalRequests) * 100) : 0;
  const avgResponseTimeMs = totalRequests > 0 ? round2(durationSum / totalRequests) : 0;
  durations.sort((a, b) => a - b);
  const p95ResponseTimeMs = computeP95NearestRank(durations);

  const endpointBreakdown: EndpointMetricSummary[] = Array.from(groupMap.values())
    .map((g) => {
      g.durations.sort((a, b) => a - b);
      const failed = g.err4xx + g.err5xx;
      return {
        method: g.method,
        endpoint: g.endpoint,
        totalRequests: g.total,
        successCount: g.success,
        clientErrors4xx: g.err4xx,
        serverErrors5xx: g.err5xx,
        failedRequests: failed,
        errorRatePercent: g.total > 0 ? round2((failed / g.total) * 100) : 0,
        avgLatencyMs: g.total > 0 ? round2(g.durationSum / g.total) : 0,
        p95LatencyMs: computeP95NearestRank(g.durations),
        lastStatusCode: g.lastStatusCode,
        lastSeenAt: g.lastSeenAt,
      };
    })
    .sort((a, b) => b.totalRequests - a.totalRequests || a.endpoint.localeCompare(b.endpoint));

  // Build adaptive fixed-width time buckets (up to 60 points so 5m..24h stay crisp)
  const bucketMinutes = Math.max(1, Math.ceil(windowMinutes / 60));
  const bucketMs = bucketMinutes * 60 * 1000;
  const numBuckets = Math.max(1, Math.ceil(windowMinutes / bucketMinutes));
  const alignedEndMs = nowMs;
  const alignedStartMs = alignedEndMs - numBuckets * bucketMs;

  const buckets = Array.from({ length: numBuckets }, (_, i) => {
    const startMs = alignedStartMs + i * bucketMs;
    const d = new Date(startMs);
    const label = d.toISOString().slice(11, 16);
    return {
      bucketStart: d.toISOString(),
      label,
      requests: 0,
      clientErrors4xx: 0,
      serverErrors5xx: 0,
      durationSum: 0,
      durations: [] as number[],
    };
  });

  for (const row of rows) {
    const tsMs = Date.parse(row.timestamp);
    if (!Number.isFinite(tsMs)) continue;
    const idx = Math.floor((tsMs - alignedStartMs) / bucketMs);
    if (idx >= 0 && idx < buckets.length) {
      const b = buckets[idx];
      const status = Number(row.status_code);
      const dur = Math.max(0, Number(row.duration_ms) || 0);
      b.requests++;
      if (status >= 400 && status < 500) b.clientErrors4xx++;
      else if (status >= 500) b.serverErrors5xx++;
      b.durationSum += dur;
      b.durations.push(dur);
    }
  }

  const timeline: TimelineBucket[] = buckets.map((b) => {
    b.durations.sort((a, c) => a - c);
    return {
      bucketStart: b.bucketStart,
      label: b.label,
      requests: b.requests,
      clientErrors4xx: b.clientErrors4xx,
      serverErrors5xx: b.serverErrors5xx,
      avgLatencyMs: b.requests > 0 ? round2(b.durationSum / b.requests) : 0,
      p95LatencyMs: computeP95NearestRank(b.durations),
    };
  });

  return {
    generatedAt: nowIso,
    windowMinutes,
    bucketMinutes,
    retentionDays: METRICS_RETENTION_DAYS,
    percentileMethod: "Nearest-rank (ceil(0.95 * N)-th sorted duration sample in window)",
    summary: {
      totalRequests,
      requestsPerMinute: Number(rpmRow?.count ?? 0),
      avgRequestsPerMinuteInWindow: round2(totalRequests / Math.max(1, windowMinutes)),
      failedRequests,
      clientErrors4xx,
      serverErrors5xx,
      errorRatePercent,
      avgResponseTimeMs,
      p95ResponseTimeMs,
      activeDevicesCount: Number(activeDeviceRow?.count ?? 0),
      activeDeviceWindowMinutes: ACTIVE_DEVICE_WINDOW_MS / 60000,
    },
    endpointBreakdown,
    timeline,
    recentFailures: recentFailures.slice(-15).reverse(),
  };
}
