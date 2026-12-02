import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { formatIncidentMlAnalysisRow } from "@/lib/ml/queue";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen", "district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  const db = await getDbClient();

  const rawIncidents = await db.all<Record<string, unknown>>(
    `SELECT i.*,
            ma.severity_prediction, ma.severity_confidence, ma.severity_probabilities,
            ma.anomaly_detected, ma.anomaly_score, ma.anomaly_warnings, ma.anomaly_explanation,
            ma.duplicate_candidates, ma.unavailable_features, ma.analysis_status,
            ma.device_id AS ml_device_id, ma.error_message AS ml_error_message,
            ma.analyzed_at AS ml_analyzed_at, ma.updated_at AS ml_updated_at
     FROM incidents i
     LEFT JOIN incident_ml_analysis ma ON ma.incident_id = i.id
     ORDER BY i.created_at DESC`
  );

  const incidents = rawIncidents.map((row) => ({
    ...row,
    ml_analysis: row.analysis_status
      ? formatIncidentMlAnalysisRow({
          incident_id: row.id,
          severity_prediction: row.severity_prediction,
          severity_confidence: row.severity_confidence,
          severity_probabilities: row.severity_probabilities,
          anomaly_detected: row.anomaly_detected,
          anomaly_score: row.anomaly_score,
          anomaly_warnings: row.anomaly_warnings,
          anomaly_explanation: row.anomaly_explanation,
          duplicate_candidates: row.duplicate_candidates,
          unavailable_features: row.unavailable_features,
          analysis_status: row.analysis_status,
          device_id: row.ml_device_id,
          error_message: row.ml_error_message,
          analyzed_at: row.ml_analyzed_at,
          updated_at: row.ml_updated_at,
        })
      : null,
  }));

  const requests = await db.all("SELECT * FROM requests ORDER BY created_at DESC");
  const steps = await db.all("SELECT * FROM agent_steps ORDER BY ts ASC");
  const resources = await db.all("SELECT * FROM resources");

  return NextResponse.json({
    incidents,
    requests,
    steps,
    resources,
  });
}

export const GET = withMetrics("/api/dashboard/data", handleGET);
