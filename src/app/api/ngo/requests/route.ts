import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";
import { formatIncidentMlAnalysisRow } from "@/lib/ml/queue";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const auth = await requireApiRole(req, ["ngo"]);
  if ("error" in auth) return auth.error;

  const ngoId = auth.session.ngoId;
  if (!ngoId) {
    return NextResponse.json({ error: "NGO account missing ngo_id" }, { status: 403 });
  }

  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();
  const nowMs = Date.now();

  const ngo = await db.get("SELECT * FROM ngos WHERE id = ?", [ngoId]);
  const device = await db.get<{ id: string; last_seen_at: string | null }>(
    "SELECT id, last_seen_at FROM devices WHERE ngo_id = ?",
    [ngoId]
  );

  const deviceLastSeenMs = device?.last_seen_at ? Date.parse(device.last_seen_at) : 0;
  const device_online = Boolean(deviceLastSeenMs && nowMs - deviceLastSeenMs <= 5000);

  const rows = await db.all<Record<string, unknown>>(
    `SELECT r.*, rr.view_status, rr.updated_at AS recipient_updated_at,
            n_acc.name AS accepted_ngo_name, n_acc.worker_name AS accepted_worker_name,
            inc.priority_score AS priority_score,
            ma.severity_prediction, ma.severity_confidence, ma.severity_probabilities,
            ma.anomaly_detected, ma.anomaly_score, ma.anomaly_warnings, ma.anomaly_explanation,
            ma.duplicate_candidates, ma.unavailable_features, ma.analysis_status,
            ma.device_id AS ml_device_id, ma.error_message AS ml_error_message,
            ma.analyzed_at AS ml_analyzed_at, ma.updated_at AS ml_updated_at
     FROM requests r
     INNER JOIN request_recipients rr ON rr.request_id = r.id
     LEFT JOIN ngos n_acc ON n_acc.id = r.accepted_by_ngo_id
     LEFT JOIN incidents inc ON inc.id = r.incident_id
     LEFT JOIN incident_ml_analysis ma ON ma.incident_id = r.incident_id
     WHERE rr.ngo_id = ?
     ORDER BY r.created_at DESC
     LIMIT 30`,
    [ngoId]
  );

  const jobs = await db.all<Record<string, unknown>>(
    "SELECT * FROM automation_jobs WHERE ngo_id = ? ORDER BY ts DESC LIMIT 30",
    [ngoId]
  );

  let medicalProfile: Record<string, unknown> | undefined;
  const hasConsented = rows.some((r) => Number(r.medical_consent) === 1);
  if (hasConsented) {
    medicalProfile = await db.get("SELECT * FROM medical_profiles WHERE id = 'mp1'");
  }

  const jobByRequest = new Map<string, Record<string, unknown>>();
  for (const job of jobs) {
    jobByRequest.set(String(job.request_id), {
      ...job,
      log: safeParseJson(String(job.log || "[]"), []),
    });
  }

  const requests = rows.map((r) => {
    const expMs = r.expires_at ? Date.parse(String(r.expires_at)) : 0;
    const seconds_left =
      r.status === "BROADCAST" && expMs > nowMs ? Math.max(0, Math.ceil((expMs - nowMs) / 1000)) : 0;

    return {
      ...r,
      seconds_left,
      ml_analysis: r.analysis_status
        ? formatIncidentMlAnalysisRow({
            incident_id: r.incident_id,
            severity_prediction: r.severity_prediction,
            severity_confidence: r.severity_confidence,
            severity_probabilities: r.severity_probabilities,
            anomaly_detected: r.anomaly_detected,
            anomaly_score: r.anomaly_score,
            anomaly_warnings: r.anomaly_warnings,
            anomaly_explanation: r.anomaly_explanation,
            duplicate_candidates: r.duplicate_candidates,
            unavailable_features: r.unavailable_features,
            analysis_status: r.analysis_status,
            device_id: r.ml_device_id,
            error_message: r.ml_error_message,
            analyzed_at: r.ml_analyzed_at,
            updated_at: r.ml_updated_at,
          })
        : null,
      consented_medical_profile: Number(r.medical_consent) === 1 ? medicalProfile || null : null,
      job: jobByRequest.get(String(r.id)) || null,
    };
  });

  return NextResponse.json({
    server_time: new Date(nowMs).toISOString(),
    ngo,
    device: device
      ? { id: device.id, online: device_online, last_seen_at: device.last_seen_at }
      : null,
    requests,
  });
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const GET = withMetrics("/api/ngo/requests", handleGET);
