import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";
import { formatIncidentMlAnalysisRow } from "@/lib/ml/queue";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const auth = await requireApiRole(req, ["district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();

  const escalated = await db.all<Record<string, unknown>>(
    `SELECT r.*, inc.priority_score AS priority_score,
            ma.severity_prediction, ma.severity_confidence, ma.severity_probabilities,
            ma.anomaly_detected, ma.anomaly_score, ma.anomaly_warnings, ma.anomaly_explanation,
            ma.duplicate_candidates, ma.unavailable_features, ma.analysis_status,
            ma.device_id AS ml_device_id, ma.error_message AS ml_error_message,
            ma.analyzed_at AS ml_analyzed_at, ma.updated_at AS ml_updated_at
     FROM requests r
     LEFT JOIN incidents inc ON inc.id = r.incident_id
     LEFT JOIN incident_ml_analysis ma ON ma.incident_id = r.incident_id
     WHERE r.status = 'ESCALATED'
     ORDER BY r.escalated_at DESC, r.created_at DESC
     LIMIT 30`
  );

  const enriched = await Promise.all(
    escalated.map(async (r) => {
      const recipients = await db.all(
        `SELECT rr.*, n.name AS ngo_name, n.worker_name, n.region
         FROM request_recipients rr
         LEFT JOIN ngos n ON n.id = rr.ngo_id
         WHERE rr.request_id = ?
         ORDER BY rr.ngo_id ASC`,
        [r.id]
      );
      const events = await db.all(
        "SELECT * FROM request_events WHERE request_id = ? ORDER BY ts ASC",
        [r.id]
      );
      return {
        ...r,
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
        recipients,
        events,
      };
    })
  );

  return NextResponse.json({
    server_time: new Date().toISOString(),
    requests: enriched,
  });
}

export const GET = withMetrics("/api/district/requests", handleGET);
