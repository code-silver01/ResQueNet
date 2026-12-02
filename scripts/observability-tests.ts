import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "resqnet-sqlite-obs-test-"));
process.env.SQLITE_DB_PATH = path.join(tmpDir, "test-sqlite-obs.db");
process.env.SESSION_SECRET = "resqnet-observability-test-secret-123456";
process.env.DEVICE_TOKEN_NGO1 = "resqnet-pi-box-01-secret-token";
process.env.SEED_CITIZEN_PASSWORD = "citizen-test-pass";
process.env.SEED_NGO1_PASSWORD = "ngo1-test-pass";
process.env.SEED_DISTRICT_PASSWORD = "district-test-pass";

async function run(): Promise<void> {
  const { seedDatabase } = await import("../src/lib/db/seed");
  const { getDbClient } = await import("../src/lib/db/index");
  const { signSession, getRoleCookieName } = await import("../src/lib/auth");
  const {
    computeP95NearestRank,
    pruneExpiredApiMetrics,
    recordApiRequestMetric,
  } = await import("../src/lib/observability/store");
  const { withMetrics, normalizeRouteLabel } = await import(
    "../src/lib/observability/instrumentation"
  );
  const { GET: metricsGet } = await import("../src/app/api/observability/metrics/route");
  const { POST: confirmPost } = await import("../src/app/api/intake/confirm/route");
  const { POST: acceptPost } = await import("../src/app/api/ngo/requests/[id]/accept/route");
  const { GET: deviceStateGet } = await import("../src/app/api/device/state/route");
  const { GET: districtGet } = await import("../src/app/api/district/requests/route");
  const { POST: mlResultPost } = await import("../src/app/api/device/ml/jobs/[id]/result/route");

  await seedDatabase();
  const db = await getDbClient();

  const citizenCookie = `${getRoleCookieName("citizen")}=${signSession({
    userId: "u-citizen1",
    username: "citizen1",
    role: "citizen",
    ngoId: null,
    displayName: "Citizen Tester",
  })}`;
  const ngo1Cookie = `${getRoleCookieName("ngo")}=${signSession({
    userId: "u-ngo1",
    username: "ngo1",
    role: "ngo",
    ngoId: "NGO1",
    displayName: "NGO1 Tester",
  })}`;
  const districtCookie = `${getRoleCookieName("district")}=${signSession({
    userId: "u-district1",
    username: "district1",
    role: "district",
    ngoId: null,
    displayName: "District Tester",
  })}`;

  async function fetchMetricsJson(windowMinutes = 60) {
    const resp = await metricsGet(
      new NextRequest(`http://localhost:3000/api/observability/metrics?window=${windowMinutes}`, {
        headers: { Cookie: districtCookie },
      })
    );
    assert.equal(resp.status, 200);
    return resp.json();
  }

  let passed = 0;
  async function check(label: string, fn: () => Promise<void> | void) {
    await fn();
    passed++;
    console.log(`PASS: ${label}`);
  }

  await check("1. Prometheus/Grafana artifacts and prom-client are completely removed", () => {
    assert.equal(fs.existsSync("docker-compose.monitoring.yml"), false);
    assert.equal(fs.existsSync("monitoring"), false);
    assert.equal(fs.existsSync("src/app/api/metrics"), false);
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf-8"));
    assert.equal(Boolean(pkg.dependencies["prom-client"]), false);
  });

  await check("2. Observability API enforces authentication and handles empty window safely", async () => {
    const unauth = await metricsGet(
      new NextRequest("http://localhost:3000/api/observability/metrics?window=60")
    );
    assert.equal(unauth.status, 401);

    const empty = await fetchMetricsJson(15);
    assert.equal(empty.summary.totalRequests, 0);
    assert.equal(empty.summary.errorRatePercent, 0);
    assert.equal(empty.summary.avgResponseTimeMs, 0);
    assert.equal(empty.summary.p95ResponseTimeMs, 0);
  });

  await check("3. Route normalization strips query params and raw IDs cleanly", () => {
    assert.equal(
      normalizeRouteLabel("/api/ngo/requests/RQ-1234/accept?foo=bar"),
      "/api/ngo/requests/[id]/accept"
    );
    assert.equal(normalizeRouteLabel("/api/incidents/INC-ABCD1234"), "/api/incidents/[id]");
    assert.equal(
      normalizeRouteLabel("/api/device/ml/jobs/MLJ-99887766/result"),
      "/api/device/ml/jobs/[id]/result"
    );
  });

  await check("4. P95 nearest-rank calculation matches known sorted durations", () => {
    const samples = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 1000];
    // ceil(0.95 * 20) = 19th 1-based item = 190
    assert.equal(computeP95NearestRank(samples), 190);
    assert.equal(computeP95NearestRank([]), 0);
  });

  await check("5. Successful API calls persist in SQLite with real latency and rolling RPM", async () => {
    const resp = await districtGet(
      new NextRequest("http://localhost:3000/api/district/requests", {
        headers: { Cookie: districtCookie },
      })
    );
    assert.equal(resp.status, 200);

    const metrics = await fetchMetricsJson(60);
    assert.ok(metrics.summary.totalRequests >= 1);
    assert.ok(metrics.summary.requestsPerMinute >= 1);
    assert.ok(metrics.summary.avgResponseTimeMs > 0);
    assert.ok(metrics.summary.p95ResponseTimeMs > 0);
    assert.ok(
      (
        metrics.endpointBreakdown as Array<{ method: string; endpoint: string; successCount: number }>
      ).some(
        (r) => r.method === "GET" && r.endpoint === "/api/district/requests" && r.successCount === 1
      )
    );
  });

  await check("6. 4xx vs 5xx errors are distinguished accurately without breaking propagation", async () => {
    const unauthDevice = await deviceStateGet(new NextRequest("http://localhost:3000/api/device/state"));
    assert.equal(unauthDevice.status, 401);

    const missingAccept = await acceptPost(
      new NextRequest("http://localhost:3000/api/ngo/requests/RQ-NOPE/accept", {
        method: "POST",
        headers: { Cookie: ngo1Cookie },
      }),
      { params: Promise.resolve({ id: "RQ-NOPE" }) }
    );
    assert.equal(missingAccept.status, 404);

    const throwingHandler = withMetrics("/api/test-internal-error", async () => {
      throw new Error("Simulated unexpected failure");
    });
    await assert.rejects(
      () => throwingHandler(new NextRequest("http://localhost:3000/api/test-internal-error"), {}),
      /Simulated unexpected failure/
    );

    const metrics = await fetchMetricsJson(60);
    assert.equal(metrics.summary.clientErrors4xx, 2);
    assert.equal(metrics.summary.serverErrors5xx, 1);
    assert.equal(metrics.summary.failedRequests, 3);
    assert.ok(metrics.summary.errorRatePercent > 0);
  });

  await check("7. /api/observability/metrics is completely excluded from recorded rows", async () => {
    await fetchMetricsJson(60);
    await fetchMetricsJson(60);

    const selfRows = await db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM api_request_metrics WHERE endpoint = '/api/observability/metrics'"
    );
    assert.equal(Number(selfRows?.count ?? 0), 0);
  });

  await check("8. Active device count uses real authenticated devices.last_seen_at within 5m", async () => {
    const staleIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await db.run("UPDATE devices SET last_seen_at = ?", [staleIso]);

    const before = await fetchMetricsJson(60);
    assert.equal(before.summary.activeDevicesCount, 0);

    const devResp = await deviceStateGet(
      new NextRequest("http://localhost:3000/api/device/state", {
        headers: { Authorization: `Bearer ${process.env.DEVICE_TOKEN_NGO1}` },
      })
    );
    assert.equal(devResp.status, 200);

    const after = await fetchMetricsJson(60);
    assert.equal(after.summary.activeDevicesCount, 1);
  });

  await check("9. Core RESQNET workflows persist clean normalized metrics with zero PII/token leakage", async () => {
    const confirmResp = await confirmPost(
      new NextRequest("http://localhost:3000/api/intake/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: citizenCookie },
        body: JSON.stringify({
          incident_type: "flood",
          people_count: 3,
          location_text: "Sector 5 Bridge",
          needs: ["water_rescue"],
          lat: 28.62,
          lng: 77.21,
          raw_text: "3 people stranded near Sector 5 Bridge",
        }),
      })
    );
    assert.equal(confirmResp.status, 200);
    const confirmBody = await confirmResp.json();

    const acceptResp = await acceptPost(
      new NextRequest(`http://localhost:3000/api/ngo/requests/${confirmBody.requestId}/accept`, {
        method: "POST",
        headers: { Cookie: ngo1Cookie },
      }),
      { params: Promise.resolve({ id: confirmBody.requestId }) }
    );
    assert.equal(acceptResp.status, 200);

    const badMlResp = await mlResultPost(
      new NextRequest("http://localhost:3000/api/device/ml/jobs/MLJ-NOTFOUND/result", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.DEVICE_TOKEN_NGO1}`,
        },
        body: JSON.stringify({ status: "bad" }),
      }),
      { params: Promise.resolve({ id: "MLJ-NOTFOUND" }) }
    );
    assert.equal(badMlResp.status, 400);

    const metrics = await fetchMetricsJson(60);
    const serialized = JSON.stringify(metrics);
    assert.equal(serialized.includes(confirmBody.requestId), false);
    assert.equal(serialized.includes(confirmBody.id), false);
    assert.equal(serialized.includes(process.env.DEVICE_TOKEN_NGO1!), false);
    assert.equal(serialized.includes("Sector 5 Bridge"), false);
  });

  await check("10. 7-day retention pruning deletes old telemetry without affecting incidents/requests", async () => {
    const oldTs = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString();
    await recordApiRequestMetric({
      timestamp: oldTs,
      method: "GET",
      endpoint: "/api/legacy-old",
      statusCode: 200,
      durationMs: 12.5,
    });

    const deleted = await pruneExpiredApiMetrics();
    assert.equal(deleted, 1);

    const incCount = await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM incidents");
    assert.ok(Number(incCount?.c ?? 0) >= 1, "Application incident records must remain untouched");
  });

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}

  console.log(`\nCustom SQLite observability suite complete: ${passed}/10 passed.`);
  process.exit(0);
}

run().catch((err) => {
  console.error("Observability test suite failed:", err);
  process.exit(1);
});
