import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";
import { formatIncidentMlAnalysisRow } from "@/lib/ml/queue";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();
  const request = await db.get<Record<string, unknown>>(
    `SELECT r.*, n.name AS ngo_name, n.worker_name AS ngo_worker_name,
            inc.priority_score AS priority_score,
            ma.severity_prediction, ma.severity_confidence, ma.severity_probabilities,
            ma.anomaly_detected, ma.anomaly_score, ma.anomaly_warnings, ma.anomaly_explanation,
            ma.duplicate_candidates, ma.unavailable_features, ma.analysis_status,
            ma.device_id AS ml_device_id, ma.error_message AS ml_error_message,
            ma.analyzed_at AS ml_analyzed_at, ma.updated_at AS ml_updated_at
     FROM requests r
     LEFT JOIN ngos n ON n.id = r.accepted_by_ngo_id
     LEFT JOIN incidents inc ON inc.id = r.incident_id
     LEFT JOIN incident_ml_analysis ma ON ma.incident_id = r.incident_id
     WHERE r.id = ?`,
    [id]
  );

  if (!request) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }

  const nowMs = Date.now();
  const expMs = request.expires_at ? Date.parse(String(request.expires_at)) : 0;
  const seconds_left =
    request.status === "BROADCAST" && expMs > nowMs
      ? Math.max(0, Math.ceil((expMs - nowMs) / 1000))
      : 0;

  const events = await db.all(
    "SELECT * FROM request_events WHERE request_id = ? ORDER BY ts ASC",
    [id]
  );
  const job = await db.get("SELECT * FROM automation_jobs WHERE request_id = ?", [id]);
  const recipients = await db.all(
    `SELECT rr.*, n.name AS ngo_name, n.worker_name
     FROM request_recipients rr
     LEFT JOIN ngos n ON n.id = rr.ngo_id
     WHERE rr.request_id = ?
     ORDER BY rr.ngo_id ASC`,
    [id]
  );

  return NextResponse.json({
    server_time: new Date(nowMs).toISOString(),
    request: {
      ...request,
      seconds_left,
      ml_analysis: request.analysis_status
        ? formatIncidentMlAnalysisRow({
            incident_id: request.incident_id,
            severity_prediction: request.severity_prediction,
            severity_confidence: request.severity_confidence,
            severity_probabilities: request.severity_probabilities,
            anomaly_detected: request.anomaly_detected,
            anomaly_score: request.anomaly_score,
            anomaly_warnings: request.anomaly_warnings,
            anomaly_explanation: request.anomaly_explanation,
            duplicate_candidates: request.duplicate_candidates,
            unavailable_features: request.unavailable_features,
            analysis_status: request.analysis_status,
            device_id: request.ml_device_id,
            error_message: request.ml_error_message,
            analyzed_at: request.ml_analyzed_at,
            updated_at: request.ml_updated_at,
          })
        : null,
    },
    events,
    job: job || null,
    recipients,
  });
}

export const GET = withMetrics("/api/citizen/requests/[id]", handleGET);
