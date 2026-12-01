import { v4 as uuidv4 } from "uuid";
import type { DbClient, DbTx } from "../db/index";
import type {
  DeterministicValidationWarning,
  DuplicateAnalysisResult,
  IncidentMlAnalysisRecord,
  MlAnalysisStatus,
  SeverityLabel,
} from "./types";

const DEFAULT_ML_LEASE_SEC = 30;

function getMlJobLeaseSec(): number {
  const parsed = Number(process.env.ML_JOB_LEASE_SEC);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_ML_LEASE_SEC;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "object") return raw as T;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/**
 * Enqueues a persistent Raspberry Pi ML analysis job for an incident.
 * Runs NO ML inference on the backend. Uses `INSERT OR IGNORE` on UNIQUE `incident_id`
 * for strict duplicate-job protection.
 */
export async function enqueueIncidentMlJob(tx: DbTx, incidentId: string, nowIso?: string): Promise<string> {
  const ts = nowIso || new Date().toISOString();
  const jobId = `MLJ-${uuidv4().slice(0, 8).toUpperCase()}`;

  await tx.run(
    `INSERT OR IGNORE INTO ml_analysis_jobs (
      id, incident_id, status, attempts, max_attempts, created_at, updated_at
    ) VALUES (?, ?, 'pending', 0, 3, ?, ?)`,
    [jobId, incidentId, ts, ts]
  );

  await tx.run(
    `INSERT OR IGNORE INTO incident_ml_analysis (
      incident_id, analysis_status, anomaly_warnings, unavailable_features, updated_at
    ) VALUES (?, 'pending', '[]', '[]', ?)`,
    [incidentId, ts]
  );

  const row = await tx.get<{ id: string }>(
    "SELECT id FROM ml_analysis_jobs WHERE incident_id = ?",
    [incidentId]
  );
  return row?.id || jobId;
}

/**
 * Reclaims stale `processing` jobs if the Raspberry Pi disconnected or restarted mid-job.
 */
export async function recoverStaleMlJobs(tx: DbTx, nowMs = Date.now()): Promise<void> {
  const leaseCutoffIso = new Date(nowMs - getMlJobLeaseSec() * 1000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const staleRows = await tx.all<{
    id: string;
    incident_id: string;
    attempts: number;
    max_attempts: number;
  }>(
    `SELECT id, incident_id, attempts, max_attempts
     FROM ml_analysis_jobs
     WHERE status = 'processing' AND claimed_at IS NOT NULL AND claimed_at <= ?`,
    [leaseCutoffIso]
  );

  for (const row of staleRows) {
    if (Number(row.attempts) >= Number(row.max_attempts)) {
      await tx.run(
        `UPDATE ml_analysis_jobs
         SET status = 'failed', last_error = 'Pi worker lease timed out after max retries', updated_at = ?
         WHERE id = ? AND status = 'processing'`,
        [nowIso, row.id]
      );
      await tx.run(
        `UPDATE incident_ml_analysis
         SET analysis_status = 'failed', error_message = 'Pi worker lease timed out after max retries', updated_at = ?
         WHERE incident_id = ?`,
        [nowIso, row.incident_id]
      );
    } else {
      await tx.run(
        `UPDATE ml_analysis_jobs
         SET status = 'pending', claimed_by_device_id = NULL, claimed_at = NULL,
             last_error = 'Recovered stale lease after Pi disconnect or restart', updated_at = ?
         WHERE id = ? AND status = 'processing'`,
        [nowIso, row.id]
      );
      await tx.run(
        `UPDATE incident_ml_analysis
         SET analysis_status = 'pending', updated_at = ?
         WHERE incident_id = ? AND analysis_status = 'processing'`,
        [nowIso, row.incident_id]
      );
    }
  }
}

/**
 * Atomically claims the oldest pending ML analysis job for the authenticated Pi device
 * and returns the target incident + historical candidate incidents for duplicate detection.
 */
export async function claimNextMlJobForPi(db: DbClient, deviceId: string) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  return db.transaction(async (tx) => {
    await tx.run("UPDATE devices SET last_seen_at = ? WHERE id = ?", [nowIso, deviceId]);
    await recoverStaleMlJobs(tx, nowMs);

    const candidateJob = await tx.get<{ id: string; incident_id: string; attempts: number }>(
      `SELECT id, incident_id, attempts
       FROM ml_analysis_jobs
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT 1`
    );

    if (!candidateJob) {
      return null;
    }

    const upd = await tx.run(
      `UPDATE ml_analysis_jobs
       SET status = 'processing', attempts = attempts + 1, claimed_by_device_id = ?, claimed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`,
      [deviceId, nowIso, nowIso, candidateJob.id]
    );

    if (upd.changes !== 1) {
      return null;
    }

    await tx.run(
      `UPDATE incident_ml_analysis
       SET analysis_status = 'processing', device_id = ?, error_message = NULL, updated_at = ?
       WHERE incident_id = ?`,
      [deviceId, nowIso, candidateJob.incident_id]
    );

    const incident = await tx.get<Record<string, unknown>>(
      `SELECT id, created_at, incident_type, people_count, location_text, lat, lng,
              needs, mobility_assistance_count, injuries_text, hazards, raw_text,
              injured_count, trapped_count, fire_spreading, water_level,
              structural_damage, unconscious, vehicles_involved
       FROM incidents
       WHERE id = ?`,
      [candidateJob.incident_id]
    );

    if (!incident) {
      await tx.run(
        `UPDATE ml_analysis_jobs
         SET status = 'failed', last_error = 'Incident row not found', updated_at = ?
         WHERE id = ?`,
        [nowIso, candidateJob.id]
      );
      return null;
    }

    const existingIncidents = await tx.all<Record<string, unknown>>(
      `SELECT id, created_at, incident_type, location_text, lat, lng, injuries_text, hazards, raw_text
       FROM incidents
       WHERE id != ?
       ORDER BY created_at DESC
       LIMIT 50`,
      [candidateJob.incident_id]
    );

    return {
      job: {
        id: candidateJob.id,
        incident_id: candidateJob.incident_id,
        attempt: Number(candidateJob.attempts) + 1,
        claimed_at: nowIso,
      },
      incident,
      existing_incidents: existingIncidents,
    };
  });
}

export interface PiMlSubmissionPayload {
  status: "completed" | "failed";
  error_message?: string | null;
  unavailable_features?: string[];
  severity?: {
    predicted_severity?: string | null;
    confidence?: number | null;
    probabilities?: Record<string, number> | null;
    assessment?: string | null;
  } | null;
  anomaly_isolation_forest?: {
    is_statistical_anomaly?: boolean | null;
    anomaly_score?: number | null;
    explanation?: string | null;
  } | null;
  validation_warnings?: DeterministicValidationWarning[];
  duplicates?: DuplicateAnalysisResult | null;
  analyzed_at?: string;
}

/**
 * Persists ML inference results submitted back from the Raspberry Pi 4.
 * Rejects duplicate completions cleanly once a job is already `completed`.
 */
export async function storePiMlResult(
  db: DbClient,
  jobId: string,
  deviceId: string,
  payload: PiMlSubmissionPayload
): Promise<
  | { ok: true; incidentId: string; status: MlAnalysisStatus }
  | { ok: false; statusCode: number; error: string }
> {
  const nowIso = new Date().toISOString();

  return db.transaction(async (tx) => {
    await tx.run("UPDATE devices SET last_seen_at = ? WHERE id = ?", [nowIso, deviceId]);

    const job = await tx.get<{
      id: string;
      incident_id: string;
      status: string;
      attempts: number;
      max_attempts: number;
    }>("SELECT id, incident_id, status, attempts, max_attempts FROM ml_analysis_jobs WHERE id = ?", [
      jobId,
    ]);

    if (!job) {
      return { ok: false, statusCode: 404, error: `ML job ${jobId} not found` };
    }

    if (job.status === "completed") {
      return { ok: true, incidentId: job.incident_id, status: "completed" };
    }

    if (payload.status === "failed") {
      const canRetry = Number(job.attempts) < Number(job.max_attempts);
      const nextJobStatus: MlAnalysisStatus = canRetry ? "pending" : "failed";
      const errMsg = String(payload.error_message || "Pi ML inference failed").slice(0, 500);

      await tx.run(
        `UPDATE ml_analysis_jobs
         SET status = ?, last_error = ?, updated_at = ?
         WHERE id = ?`,
        [nextJobStatus, errMsg, nowIso, jobId]
      );

      await tx.run(
        `UPDATE incident_ml_analysis
         SET analysis_status = ?, device_id = ?, error_message = ?, updated_at = ?
         WHERE incident_id = ?`,
        [nextJobStatus, deviceId, errMsg, nowIso, job.incident_id]
      );

      return { ok: true, incidentId: job.incident_id, status: nextJobStatus };
    }

    const analyzedAt = payload.analyzed_at || nowIso;
    const sevPred = payload.severity?.predicted_severity || null;
    const sevConf =
      typeof payload.severity?.confidence === "number" ? payload.severity.confidence : null;
    const sevProbs = payload.severity?.probabilities
      ? JSON.stringify(payload.severity.probabilities)
      : null;

    const anomFlag =
      payload.anomaly_isolation_forest?.is_statistical_anomaly === null ||
      payload.anomaly_isolation_forest?.is_statistical_anomaly === undefined
        ? null
        : payload.anomaly_isolation_forest.is_statistical_anomaly
        ? 1
        : 0;
    const anomScore =
      typeof payload.anomaly_isolation_forest?.anomaly_score === "number"
        ? payload.anomaly_isolation_forest.anomaly_score
        : null;
    const anomExplain = payload.anomaly_isolation_forest?.explanation || null;

    const warningsJson = JSON.stringify(
      Array.isArray(payload.validation_warnings) ? payload.validation_warnings : []
    );
    const dupJson = payload.duplicates ? JSON.stringify(payload.duplicates) : null;
    const unavailableJson = JSON.stringify(
      Array.isArray(payload.unavailable_features) ? payload.unavailable_features : []
    );

    await tx.run(
      `UPDATE ml_analysis_jobs
       SET status = 'completed', completed_at = ?, last_error = NULL, updated_at = ?
       WHERE id = ?`,
      [analyzedAt, nowIso, jobId]
    );

    await tx.run(
      `INSERT INTO incident_ml_analysis (
        incident_id, severity_prediction, severity_confidence, severity_probabilities,
        anomaly_detected, anomaly_score, anomaly_warnings, anomaly_explanation,
        duplicate_candidates, unavailable_features, analysis_status, device_id,
        error_message, analyzed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, NULL, ?, ?)
      ON CONFLICT(incident_id) DO UPDATE SET
        severity_prediction = excluded.severity_prediction,
        severity_confidence = excluded.severity_confidence,
        severity_probabilities = excluded.severity_probabilities,
        anomaly_detected = excluded.anomaly_detected,
        anomaly_score = excluded.anomaly_score,
        anomaly_warnings = excluded.anomaly_warnings,
        anomaly_explanation = excluded.anomaly_explanation,
        duplicate_candidates = excluded.duplicate_candidates,
        unavailable_features = excluded.unavailable_features,
        analysis_status = 'completed',
        device_id = excluded.device_id,
        error_message = NULL,
        analyzed_at = excluded.analyzed_at,
        updated_at = excluded.updated_at`,
      [
        job.incident_id,
        sevPred,
        sevConf,
        sevProbs,
        anomFlag,
        anomScore,
        warningsJson,
        anomExplain,
        dupJson,
        unavailableJson,
        deviceId,
        analyzedAt,
        nowIso,
      ]
    );

    return { ok: true, incidentId: job.incident_id, status: "completed" };
  });
}

export function formatIncidentMlAnalysisRow(
  row: Record<string, unknown> | undefined | null
): IncidentMlAnalysisRecord | null {
  if (!row || !row.incident_id) return null;

  return {
    incident_id: String(row.incident_id),
    analysis_status: (String(row.analysis_status || "pending") as MlAnalysisStatus),
    severity_prediction: row.severity_prediction ? (String(row.severity_prediction) as SeverityLabel) : null,
    severity_confidence:
      row.severity_confidence !== null && row.severity_confidence !== undefined
        ? Number(row.severity_confidence)
        : null,
    severity_probabilities: safeParseJson<Record<string, number> | null>(
      row.severity_probabilities,
      null
    ),
    anomaly_detected:
      row.anomaly_detected === null || row.anomaly_detected === undefined
        ? null
        : Number(row.anomaly_detected) === 1,
    anomaly_score:
      row.anomaly_score !== null && row.anomaly_score !== undefined
        ? Number(row.anomaly_score)
        : null,
    anomaly_explanation: row.anomaly_explanation ? String(row.anomaly_explanation) : null,
    anomaly_warnings: safeParseJson<DeterministicValidationWarning[]>(row.anomaly_warnings, []),
    duplicate_candidates: safeParseJson<DuplicateAnalysisResult | null>(
      row.duplicate_candidates,
      null
    ),
    unavailable_features: safeParseJson<string[]>(row.unavailable_features, []),
    device_id: row.device_id ? String(row.device_id) : null,
    error_message: row.error_message ? String(row.error_message) : null,
    analyzed_at: row.analyzed_at ? String(row.analyzed_at) : null,
    updated_at: String(row.updated_at || ""),
  };
}
