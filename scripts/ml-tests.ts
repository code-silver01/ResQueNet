import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

// Use an isolated temporary SQLite file so the workspace DB is never mutated.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "resqnet-pi-ml-test-"));
const tempDbPath = path.join(tmpDir, "test-resqnet.db");
process.env.SQLITE_DB_PATH = tempDbPath;
process.env.DEVICE_TOKEN = "resqnet-pi-box-01-secret-token";
process.env.DEVICE_TOKEN_NGO1 = "resqnet-pi-box-01-secret-token";
process.env.SESSION_SECRET = "resqnet-test-session-secret-0123456789";
process.env.ML_JOB_LEASE_SEC = "1";

const REPO_ROOT = process.cwd();
const PI_ENGINE_PATH = path.join(REPO_ROOT, "pi-device", "ml_engine.py");
const MODELS_DIR = path.join(REPO_ROOT, "ml_models");

interface TestResult {
  name: string;
  passed: boolean;
  detail?: string;
}

function runPiEngine(incident: Record<string, unknown>, existingIncidents: Record<string, unknown>[] = []) {
  const input = JSON.stringify({ incident, existing_incidents: existingIncidents });
  const stdout = execFileSync("python", [PI_ENGINE_PATH], {
    input,
    encoding: "utf-8",
    env: {
      ...process.env,
      ML_MODELS_DIR: MODELS_DIR,
    },
    maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(stdout.trim());
}

async function runAllTests(): Promise<void> {
  // Dynamically import backend modules AFTER setting SQLITE_DB_PATH
  const { getDbClient } = await import("../src/lib/db/index");
  const { seedDatabase } = await import("../src/lib/db/seed");
  const { computePriority } = await import("../src/lib/priority");
  const { acceptRequestAtomically } = await import("../src/lib/coordination");
  const { signSession, getRoleCookieName } = await import("../src/lib/auth");
  const { recoverStaleMlJobs, formatIncidentMlAnalysisRow } = await import("../src/lib/ml/queue");
  const { POST: confirmPost } = await import("../src/app/api/intake/confirm/route");
  const { GET: mlNextGet } = await import("../src/app/api/device/ml/jobs/next/route");
  const { POST: mlResultPost } = await import("../src/app/api/device/ml/jobs/[id]/result/route");
  const { GET: deviceStateGet } = await import("../src/app/api/device/state/route");
  const { POST: deviceAcceptPost } = await import("../src/app/api/device/accept/route");

  const citizenCookie = `${getRoleCookieName("citizen")}=${signSession({
    userId: "u-citizen1",
    username: "citizen1",
    role: "citizen",
    ngoId: null,
    displayName: "Demo Citizen Reporter",
  })}`;

  const results: TestResult[] = [];

  async function runCase(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      results.push({ name, passed: true });
      console.log(`PASS: ${name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.stack || err.message : String(err);
      results.push({ name, passed: false, detail: msg });
      console.error(`FAIL: ${name}\n${msg}`);
    }
  }

  await seedDatabase();
  const db = await getDbClient();

  // Clear seeded demo ML queue items so FIFO ordering in queue tests is deterministic
  await db.run("DELETE FROM ml_analysis_jobs");
  await db.run("DELETE FROM incident_ml_analysis");

  // 1. Reversal audit: no website-side ML inference files or API routes remain
  await runCase("1. Website host has zero ML inference code or routes", () => {
    const removedPaths = [
      "ml_models/predict.py",
      "src/lib/ml/service.ts",
      "src/lib/ml/validation.ts",
      "src/lib/ml/dbHelper.ts",
      "src/app/api/ml/analyze/route.ts",
    ];
    for (const rel of removedPaths) {
      assert.equal(fs.existsSync(path.join(REPO_ROOT, rel)), false, `${rel} should have been removed`);
    }
    const requiredModels = [
      "severity_predictor.pkl",
      "anomaly_detector.pkl",
      "anomaly_features.pkl",
      "duplicate_detector.pkl",
      "duplicate_vectorizer.pkl",
      "duplicate_config.pkl",
    ];
    for (const m of requiredModels) {
      assert.equal(fs.existsSync(path.join(MODELS_DIR, m)), true, `${m} must remain untouched`);
    }
  });

  // 2. Pi engine loads all 6 models cleanly and returns structured JSON
  await runCase("2. Raspberry Pi Python engine self-test passes with all 6 .pkl files", () => {
    const out = execFileSync("python", [PI_ENGINE_PATH, "--self-test"], {
      encoding: "utf-8",
      env: { ...process.env, ML_MODELS_DIR: MODELS_DIR },
    });
    const parsed = JSON.parse(out.trim());
    assert.equal(parsed.status, "completed");
    assert.ok(["Critical", "High", "Medium", "Low"].includes(parsed.severity.predicted_severity));
    assert.equal(typeof parsed.anomaly_isolation_forest.is_statistical_anomaly, "boolean");
    assert.ok(Array.isArray(parsed.validation_warnings));
    assert.equal(parsed.duplicates.has_duplicate, false);
  });

  // 3. Severity model prediction probabilities & confidence
  await runCase("3. Severity prediction produces valid label, confidence, and normalized probabilities", () => {
    const res = runPiEngine({
      incident_type: "fire",
      people_affected: 12,
      injured: 5,
      trapped: 4,
      fire_spreading: 1,
      water_level: 0,
      structural_damage: 1,
      unconscious: 1,
      vehicles_involved: 1,
    });
    const sev = res.severity;
    assert.ok(["Critical", "High", "Medium", "Low"].includes(sev.predicted_severity));
    assert.ok(sev.confidence >= 0 && sev.confidence <= 1);
    const sum = Object.values(sev.probabilities as Record<string, number>).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1.0) < 0.02, `Probabilities should sum near 1, got ${sum}`);
  });

  // 4. Isolation Forest vs deterministic validation separation
  await runCase("4. Isolation Forest outlier stays separate from deterministic validation checks", () => {
    const res = runPiEngine({
      incident_type: "collapse",
      people_affected: 950,
      injured: 400,
      trapped: 250,
      fire_spreading: 1,
      water_level: 4,
      structural_damage: 1,
      unconscious: 1,
      vehicles_involved: 20,
    });
    assert.equal(res.anomaly_isolation_forest.is_statistical_anomaly, true);
    assert.equal(typeof res.anomaly_isolation_forest.anomaly_score, "number");
    // Statistically extreme values above are internally consistent (trapped <= people, injured <= people, water 0-4)
    assert.equal(res.validation_warnings.length, 0);
  });

  // 5. All 8 deterministic validation checks trigger accurately
  await runCase("5. All 8 deterministic validation rules fire accurate structured warnings", () => {
    const negRes = runPiEngine({
      incident_type: "accident",
      people_affected: -2,
      injured: -1,
      trapped: -3,
      water_level: 6,
      vehicles_involved: -4,
      fire_spreading: 0,
      structural_damage: 0,
      unconscious: 0,
    });
    const negCodes = new Set(
      (negRes.validation_warnings as Array<{ code: string }>).map((w) => w.code)
    );
    assert.ok(negCodes.has("NEGATIVE_PEOPLE_COUNT"));
    assert.ok(negCodes.has("NEGATIVE_INJURED_COUNT"));
    assert.ok(negCodes.has("NEGATIVE_TRAPPED_COUNT"));
    assert.ok(negCodes.has("INVALID_WATER_LEVEL"));
    assert.ok(negCodes.has("NEGATIVE_VEHICLE_COUNT"));

    const conflictRes = runPiEngine({
      incident_type: "collapse",
      people_affected: 2,
      injured: 5,
      trapped: 4,
      water_level: -1,
      fire_spreading: 0,
      structural_damage: 1,
      unconscious: 0,
      vehicles_involved: 0,
    });
    const conflictCodes = new Set(
      (conflictRes.validation_warnings as Array<{ code: string }>).map((w) => w.code)
    );
    assert.ok(conflictCodes.has("TRAPPED_EXCEEDS_PEOPLE"));
    assert.ok(conflictCodes.has("INJURED_EXCEEDS_PEOPLE"));
    assert.ok(conflictCodes.has("INVALID_WATER_LEVEL"));

    const unconsciousRes = runPiEngine({
      incident_type: "medical",
      people_affected: 3,
      injured: 0,
      trapped: 0,
      fire_spreading: 0,
      water_level: 0,
      structural_damage: 0,
      unconscious: 1,
      vehicles_involved: 0,
    });
    assert.ok(
      (unconsciousRes.validation_warnings as Array<{ code: string }>).some(
        (w) => w.code === "UNCONSCIOUS_WITH_ZERO_INJURIES"
      )
    );
  });

  // 6. Unknown / missing fields preserved honestly without bogus rules
  await runCase("6. Unavailable fields recorded cleanly and never coerced to trigger fake conflicts", () => {
    const res = runPiEngine({
      incident_type: "flood",
      people_count: 5,
      unconscious: 1,
      // injured, trapped, water_level, fire_spreading, structural_damage, vehicles_involved omitted
    });
    for (const expectedMissing of ["injured", "trapped", "water_level", "fire_spreading", "structural_damage", "vehicles_involved"]) {
      assert.ok(
        res.unavailable_features.includes(expectedMissing),
        `Expected ${expectedMissing} in unavailable_features`
      );
    }
    // Because `injured` was null (not explicitly 0), UNCONSCIOUS_WITH_ZERO_INJURIES must NOT fire falsely
    assert.equal(
      (res.validation_warnings as Array<{ code: string }>).some(
        (w) => w.code === "UNCONSCIOUS_WITH_ZERO_INJURIES"
      ),
      false
    );
  });

  // 7. Duplicate detection against existing incidents
  await runCase("7. Duplicate emergency detection compares existing DB reports accurately", () => {
    const nowIso = new Date().toISOString();
    const res = runPiEngine(
      {
        incident_type: "flood",
        location_text: "Sector 5 Bridge",
        lat: 28.62,
        lng: 77.21,
        injuries_text: "Elderly stranded on first floor balcony",
        hazards: "Rising flood water",
        raw_text: "Rising flood water at Sector 5 Bridge, elderly stranded on balcony",
        people_count: 4,
        created_at: nowIso,
      },
      [
        {
          id: "INC-PRIOR-1",
          incident_type: "flood",
          location_text: "Sector 5 Bridge",
          lat: 28.62,
          lng: 77.21,
          injuries_text: "Elderly stranded on first floor balcony",
          hazards: "Rising flood water",
          raw_text: "Rising flood water at Sector 5 Bridge, elderly stranded on balcony",
          created_at: nowIso,
        },
        {
          id: "INC-UNRELATED-2",
          incident_type: "fire",
          location_text: "Industrial Depot Gate 9",
          lat: 28.75,
          lng: 77.05,
          injuries_text: "Smoke inhalation",
          hazards: "Warehouse fire",
          raw_text: "Warehouse fire at Industrial Depot Gate 9",
          created_at: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
        },
      ]
    );
    assert.equal(res.duplicates.candidates_checked, 2);
    assert.equal(res.duplicates.has_duplicate, true);
    assert.equal(res.duplicates.top_match.incident_id, "INC-PRIOR-1");
  });

  // 8 & 9. Intake confirm creates incident, preserves computePriority, broadcasts to all NGOs, enqueues Pi job
  let createdIncidentId = "";
  await runCase("8. Incident confirm immediately broadcasts to all NGOs & enqueues Pi ML job without inference", async () => {
    const req = new NextRequest("http://localhost:3000/api/intake/confirm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: citizenCookie,
      },
      body: JSON.stringify({
        incident_type: "flood",
        people_count: 4,
        location_text: "Sector 5 Bridge",
        needs: ["water_rescue", "medical"],
        mobility_assistance_count: 1,
        injuries_text: "Fractured leg",
        hazards: "Rising floodwater",
        medical_consent: true,
        lat: 28.62,
        lng: 77.21,
        raw_text: "4 people stuck at Sector 5 Bridge with rising floodwater",
        injured: 1,
        trapped: 2,
        water_level: 3,
      }),
    });

    const resp = await confirmPost(req);
    assert.equal(resp.status, 200);
    const body = await resp.json();
    assert.equal(body.success, true);
    createdIncidentId = body.id;

    const expectedPriority = computePriority({
      incident_type: "flood",
      people_count: 4,
      needs: ["water_rescue", "medical"],
      mobility_assistance_count: 1,
      injuries_text: "Fractured leg",
      hazards: "Rising floodwater",
      raw_text: "4 people stuck at Sector 5 Bridge with rising floodwater",
    });

    const incRow = await db.get<Record<string, unknown>>("SELECT * FROM incidents WHERE id = ?", [
      createdIncidentId,
    ]);
    assert.ok(incRow);
    assert.equal(incRow.priority_score, expectedPriority.score);
    assert.equal(incRow.injured_count, 1);
    assert.equal(incRow.trapped_count, 2);
    assert.equal(incRow.water_level, 3);
    assert.equal(incRow.fire_spreading, null); // Unspecified nullable boolean remains NULL

    const ngoRecipients = await db.all<{ ngo_id: string; view_status: string }>(
      "SELECT ngo_id, view_status FROM request_recipients WHERE request_id = ?",
      [body.requestId]
    );
    assert.ok(ngoRecipients.length >= 2, "Broadcast must immediately reach multiple NGOs");

    const mlAnalysis = await db.get<{ analysis_status: string; severity_prediction: string | null }>(
      "SELECT analysis_status, severity_prediction FROM incident_ml_analysis WHERE incident_id = ?",
      [createdIncidentId]
    );
    assert.ok(mlAnalysis);
    assert.equal(mlAnalysis.analysis_status, "pending");
    assert.equal(mlAnalysis.severity_prediction, null);

    const mlJob = await db.get<{ status: string }>(
      "SELECT status FROM ml_analysis_jobs WHERE incident_id = ?",
      [createdIncidentId]
    );
    assert.ok(mlJob);
    assert.equal(mlJob.status, "pending");
  });

  // 10. Device ML API enforces Bearer token
  await runCase("9. Device ML queue endpoints reject unauthorized requests with 401", async () => {
    const unauthReq = new NextRequest("http://localhost:3000/api/device/ml/jobs/next");
    const resp = await mlNextGet(unauthReq);
    assert.equal(resp.status, 401);

    const badPost = new NextRequest("http://localhost:3000/api/device/ml/jobs/FAKE/result", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer wrong-token" },
      body: JSON.stringify({ status: "completed" }),
    });
    const postResp = await mlResultPost(badPost, { params: Promise.resolve({ id: "FAKE" }) });
    assert.equal(postResp.status, 401);
  });

  // 11. End-to-end Pi polling -> Pi ML execution -> POST result -> DB stores -> dashboard formatted view
  let processedJobId = "";
  await runCase("10. End-to-end Pi job polling, inference, result submission, and dashboard formatting", async () => {
    const authHeaders = {
      Authorization: `Bearer ${process.env.DEVICE_TOKEN}`,
      "Content-Type": "application/json",
    };

    const nextReq = new NextRequest("http://localhost:3000/api/device/ml/jobs/next", {
      headers: authHeaders,
    });
    const nextResp = await mlNextGet(nextReq);
    assert.equal(nextResp.status, 200);
    const nextBody = await nextResp.json();
    assert.ok(nextBody.job, "Pi must receive the queued job");
    assert.equal(nextBody.job.incident_id, createdIncidentId);
    processedJobId = nextBody.job.id;

    // Run real Python Pi engine on the exact payload fetched by the Pi
    const mlOutput = runPiEngine(nextBody.incident, nextBody.existing_incidents || []);

    const submitReq = new NextRequest(`http://localhost:3000/api/device/ml/jobs/${processedJobId}/result`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(mlOutput),
    });
    const submitResp = await mlResultPost(submitReq, { params: Promise.resolve({ id: processedJobId }) });
    assert.equal(submitResp.status, 200);
    const submitJson = await submitResp.json();
    assert.equal(submitJson.success, true);
    assert.equal(submitJson.analysis_status, "completed");

    const storedRow = await db.get<Record<string, unknown>>(
      "SELECT * FROM incident_ml_analysis WHERE incident_id = ?",
      [createdIncidentId]
    );
    assert.ok(storedRow);
    const formatted = formatIncidentMlAnalysisRow(storedRow);
    assert.ok(formatted);
    assert.equal(formatted!.analysis_status, "completed");
    assert.ok(["Critical", "High", "Medium", "Low"].includes(formatted!.severity_prediction!));
    assert.ok(formatted!.unavailable_features.includes("fire_spreading"));
  });

  // 12. Duplicate completion & empty queue checks
  await runCase("11. Duplicate polling returns null and duplicate completion is idempotent", async () => {
    const authHeaders = {
      Authorization: `Bearer ${process.env.DEVICE_TOKEN}`,
      "Content-Type": "application/json",
    };

    const emptyResp = await mlNextGet(
      new NextRequest("http://localhost:3000/api/device/ml/jobs/next", { headers: authHeaders })
    );
    const emptyJson = await emptyResp.json();
    assert.equal(emptyJson.job, null);

    // Re-submitting same job ID should safely return completed without creating duplicate rows
    const dupSubmit = await mlResultPost(
      new NextRequest(`http://localhost:3000/api/device/ml/jobs/${processedJobId}/result`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ status: "failed", error_message: "Should be ignored" }),
      }),
      { params: Promise.resolve({ id: processedJobId }) }
    );
    assert.equal(dupSubmit.status, 200);
    const dupJson = await dupSubmit.json();
    assert.equal(dupJson.analysis_status, "completed");
  });

  // 13 & 14. Pi analyzes EVERY incident regardless of NGO2 acceptance, and Pi offline never blocks emergency workflow
  await runCase("12. Pi offline does not block intake or NGO2 acceptance, and Pi analyzes non-NGO1 incidents", async () => {
    const confirmResp = await confirmPost(
      new NextRequest("http://localhost:3000/api/intake/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: citizenCookie,
        },
        body: JSON.stringify({
          incident_type: "fire",
          people_count: 3,
          location_text: "Sector 9 Market",
          needs: ["medical"],
          lat: 28.61,
          lng: 77.22,
          raw_text: "Fire at Sector 9 Market shop, 3 trapped",
          trapped: 3,
          fire_spreading: 1,
        }),
      })
    );
    const { id: incId, requestId } = await confirmResp.json();

    // Accept immediately by NGO2 BEFORE Pi ever polls!
    const acceptOutcome = await acceptRequestAtomically(requestId, "NGO2", "ngo2");
    assert.equal(acceptOutcome.ok, true);

    const authHeaders = { Authorization: `Bearer ${process.env.DEVICE_TOKEN}` };
    const nextResp = await mlNextGet(
      new NextRequest("http://localhost:3000/api/device/ml/jobs/next", { headers: authHeaders })
    );
    const claimed = await nextResp.json();
    assert.equal(claimed.job.incident_id, incId, "Pi must still analyze NGO2-accepted incident");

    const mlOut = runPiEngine(claimed.incident, claimed.existing_incidents || []);
    const postResp = await mlResultPost(
      new NextRequest(`http://localhost:3000/api/device/ml/jobs/${claimed.job.id}/result`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(mlOut),
      }),
      { params: Promise.resolve({ id: claimed.job.id }) }
    );
    assert.equal(postResp.status, 200);
  });

  // 15. Stale lease recovery on Pi disconnect/restart
  await runCase("13. Stale ML job lease expires safely and is reclaimed without losing jobs", async () => {
    const confirmResp = await confirmPost(
      new NextRequest("http://localhost:3000/api/intake/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: citizenCookie,
        },
        body: JSON.stringify({
          incident_type: "medical",
          people_count: 1,
          location_text: "Central Metro Exit",
          needs: ["medical"],
          lat: 28.63,
          lng: 77.22,
          raw_text: "Medical collapse at Central Metro Exit",
        }),
      })
    );
    const { id: incId } = await confirmResp.json();

    const authHeaders = { Authorization: `Bearer ${process.env.DEVICE_TOKEN}` };
    const firstPoll = await (
      await mlNextGet(new NextRequest("http://localhost:3000/api/device/ml/jobs/next", { headers: authHeaders }))
    ).json();
    assert.equal(firstPoll.job.incident_id, incId);
    assert.equal(firstPoll.job.attempt, 1);

    // Simulate Pi reboot past 1s lease window (ML_JOB_LEASE_SEC=1)
    await db.transaction(async (tx) => {
      await recoverStaleMlJobs(tx, Date.now() + 5_000);
    });

    const jobAfterRecovery = await db.get<{ status: string; attempts: number }>(
      "SELECT status, attempts FROM ml_analysis_jobs WHERE id = ?",
      [firstPoll.job.id]
    );
    assert.ok(jobAfterRecovery);
    assert.equal(jobAfterRecovery.status, "pending");

    const secondPoll = await (
      await mlNextGet(new NextRequest("http://localhost:3000/api/device/ml/jobs/next", { headers: authHeaders }))
    ).json();
    assert.equal(secondPoll.job.id, firstPoll.job.id);
    assert.equal(secondPoll.job.attempt, 2);
  });

  // 16. Existing Raspberry Pi GPIO state & hardware accept API remain unaffected
  await runCase("14. Existing Raspberry Pi GPIO endpoints (/api/device/state & /api/device/accept) remain intact", async () => {
    const authHeaders = {
      Authorization: `Bearer ${process.env.DEVICE_TOKEN}`,
      "Content-Type": "application/json",
    };
    const stateResp = await deviceStateGet(
      new NextRequest("http://localhost:3000/api/device/state", { headers: authHeaders })
    );
    assert.equal(stateResp.status, 200);
    const stateJson = await stateResp.json();
    assert.ok("led" in stateJson && "request" in stateJson);
    assert.ok(stateJson.request?.id, "Active broadcast request should be visible to Pi GPIO box");

    const acceptResp = await deviceAcceptPost(
      new NextRequest("http://localhost:3000/api/device/accept", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ request_id: stateJson.request.id }),
      })
    );
    assert.equal(acceptResp.status, 200);
    const acceptJson = await acceptResp.json();
    assert.equal(acceptJson.success, true);

    // Also verify resqnet_box.py syntax compiles cleanly
    execFileSync("python", ["-m", "py_compile", path.join(REPO_ROOT, "pi-device", "resqnet_box.py")]);
  });

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup
  }
  process.exit(failed.length > 0 ? 1 : 0);
}

runAllTests().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});
