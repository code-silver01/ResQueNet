import { v4 as uuidv4 } from "uuid";
import { getDbClient, DbTx } from "./db/index";
import { seedDatabase } from "./db/seed";
import { computePriority } from "./priority";
import { findCoordinates } from "./locations";
import { enqueueIncidentMlJob } from "./ml/queue";

export function getNgoTimeoutSec(): number {
  const parsed = Number(process.env.NGO_RESPONSE_TIMEOUT_SEC);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

export function getDeviceHoldSec(): number {
  const parsed = Number(process.env.DEVICE_HOLD_SEC);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

async function generateUniqueRequestId(tx: DbTx): Promise<string> {
  for (let i = 0; i < 15; i++) {
    const num = Math.floor(1000 + Math.random() * 9000);
    const id = `RQ-${num}`;
    const existing = await tx.get<{ id: string }>("SELECT id FROM requests WHERE id = ?", [id]);
    if (!existing) return id;
  }
  return `RQ-${uuidv4().slice(0, 6).toUpperCase()}`;
}

export async function insertRequestEvent(
  tx: DbTx,
  requestId: string,
  actor: string,
  type: string,
  detail: string,
  ts?: string
): Promise<void> {
  const id = `EVT-${uuidv4().slice(0, 10).toUpperCase()}`;
  await tx.run(
    `INSERT INTO request_events (id, request_id, ts, actor, type, detail)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, requestId, ts || new Date().toISOString(), actor, type, detail]
  );
}

/**
 * Authoritative DB-driven expiration.
 * Atomically transitions any BROADCAST requests with expires_at <= now to ESCALATED.
 */
export async function expireDueRequests(nowMs = Date.now()): Promise<string[]> {
  await seedDatabase();
  const db = await getDbClient();
  const nowIso = new Date(nowMs).toISOString();

  // Fast read check before taking write lock when nothing is due
  const due = await db.all<{ id: string }>(
    `SELECT id FROM requests WHERE status = 'BROADCAST' AND expires_at IS NOT NULL AND expires_at <= ?`,
    [nowIso]
  );
  if (due.length === 0) return [];

  return db.transaction(async (tx) => {
    const escalatedIds: string[] = [];
    const dueRows = await tx.all<{ id: string; incident_id: string | null }>(
      `SELECT id, incident_id FROM requests
       WHERE status = 'BROADCAST' AND expires_at IS NOT NULL AND expires_at <= ?`,
      [nowIso]
    );

    for (const row of dueRows) {
      const upd = await tx.run(
        `UPDATE requests
         SET status = 'ESCALATED', escalated_at = ?
         WHERE id = ? AND status = 'BROADCAST' AND expires_at <= ?`,
        [nowIso, row.id, nowIso]
      );

      if (upd.changes === 1) {
        await tx.run(
          `UPDATE request_recipients
           SET view_status = 'EXPIRED', updated_at = ?
           WHERE request_id = ? AND view_status = 'NEW'`,
          [nowIso, row.id]
        );
        if (row.incident_id) {
          await tx.run("UPDATE incidents SET status = 'Escalated' WHERE id = ?", [row.incident_id]);
        }
        await insertRequestEvent(
          tx,
          row.id,
          "system",
          "REQUEST_ESCALATED",
          "NGO response window elapsed without acceptance; escalated to District Authority.",
          nowIso
        );
        escalatedIds.push(row.id);
      }
    }

    return escalatedIds;
  });
}

export interface BroadcastRequestInput {
  incidentId?: string;
  incident_type: string;
  emergency_type?: string;
  headcount: number;
  location_text: string;
  lat?: number;
  lng?: number;
  needs?: string[];
  mobility_assistance_count?: number;
  mobility_needs?: string;
  injuries_text?: string;
  hazards?: string;
  medical_consent?: boolean;
  raw_text?: string;
  citizen_user_id?: string | null;
  actor?: string;
}

export async function createSubmittedRequest(input: BroadcastRequestInput) {
  await seedDatabase();
  const db = await getDbClient();
  const timeoutSec = getNgoTimeoutSec();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const mapped = findCoordinates(input.location_text || "flooded road");
  const lat = input.lat ?? mapped?.lat ?? 28.62;
  const lng = input.lng ?? mapped?.lng ?? 77.21;
  const needs = input.needs && input.needs.length > 0 ? input.needs : ["water_rescue", "medical"];
  const mobilityCount = Number(input.mobility_assistance_count ?? 0);
  const mobilityText =
    input.mobility_needs ||
    (mobilityCount > 0 ? `${mobilityCount} person(s) require wheelchair / mobility assistance` : "None");
  const emergencyType =
    input.emergency_type || needs.join(", ") || input.incident_type || "rescue";

  const priority = computePriority({
    incident_type: input.incident_type,
    people_count: input.headcount,
    needs,
    mobility_assistance_count: mobilityCount,
    injuries_text: input.injuries_text || "",
    hazards: input.hazards || "",
    raw_text: input.raw_text || "",
  });

  const generatedIncidentId = input.incidentId || `INC-${uuidv4().slice(0, 8).toUpperCase()}`;

  return db.transaction(async (tx) => {
    const incidentId = generatedIncidentId;
    if (!input.incidentId) {
      await tx.run(
        `INSERT INTO incidents (
          id, created_at, incident_type, people_count, location_text, lat, lng,
          needs, mobility_assistance_count, injuries_text, hazards, priority_score,
          priority_breakdown, status, medical_consent, raw_text
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          incidentId,
          nowIso,
          input.incident_type,
          input.headcount,
          input.location_text,
          lat,
          lng,
          JSON.stringify(needs),
          mobilityCount,
          input.injuries_text || "",
          input.hazards || "",
          priority.score,
          JSON.stringify(priority.breakdown),
          "Reported",
          input.medical_consent ? 1 : 0,
          input.raw_text || "",
        ]
      );
      await enqueueIncidentMlJob(tx, incidentId, nowIso);
    }

    const requestId = await generateUniqueRequestId(tx);

    await tx.run(
      `INSERT INTO requests (
        id, incident_id, created_at, status, expires_at,
        incident_type, emergency_type, headcount, injuries, mobility_needs,
        location_text, medical_consent, citizen_user_id
      ) VALUES (?, ?, ?, 'SUBMITTED', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        requestId,
        incidentId,
        nowIso,
        input.incident_type,
        emergencyType,
        input.headcount,
        input.injuries_text || "None reported",
        mobilityText,
        input.location_text,
        input.medical_consent ? 1 : 0,
        input.citizen_user_id || null,
      ]
    );

    await insertRequestEvent(
      tx,
      requestId,
      input.actor || "citizen",
      "REQUEST_GENERATED",
      `Generated Request ID ${requestId} (awaiting citizen broadcast start).`,
      nowIso
    );

    return {
      requestId,
      incidentId,
      status: "SUBMITTED" as const,
      expiresAt: null,
      timeoutSec,
      priorityScore: priority.score,
      priorityBreakdown: priority.breakdown,
    };
  });
}

export async function broadcastExistingRequest(requestId: string, actor = "citizen") {
  await seedDatabase();
  const db = await getDbClient();
  const timeoutSec = getNgoTimeoutSec();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + timeoutSec * 1000).toISOString();

  return db.transaction(async (tx) => {
    const req = await tx.get<{ id: string; status: string }>(
      "SELECT id, status FROM requests WHERE id = ?",
      [requestId]
    );
    if (!req) {
      return { ok: false as const, statusCode: 404, error: `Request ${requestId} not found` };
    }
    const upperStatus = String(req.status || "").toUpperCase();
    if (
      upperStatus !== "SUBMITTED" &&
      upperStatus !== "AWAITING APPROVAL" &&
      upperStatus !== "AGENT RUNNING"
    ) {
      return {
        ok: false as const,
        statusCode: 409,
        error: `Request ${requestId} is already ${req.status}`,
      };
    }

    await tx.run(
      `UPDATE requests SET status = 'BROADCAST', expires_at = ? WHERE id = ?`,
      [expiresIso, requestId]
    );

    const ngos = await tx.all<{ id: string }>("SELECT id FROM ngos ORDER BY id ASC");
    for (const ngo of ngos) {
      await tx.run(
        `INSERT OR IGNORE INTO request_recipients (request_id, ngo_id, view_status, updated_at)
         VALUES (?, ?, 'NEW', ?)`,
        [requestId, ngo.id, nowIso]
      );
    }

    await insertRequestEvent(
      tx,
      requestId,
      actor,
      "REQUEST_BROADCAST",
      `Broadcast ${requestId} to ${ngos.length} NGOs (${timeoutSec}s timer started at ${nowIso}, expires ${expiresIso}).`,
      nowIso
    );

    return {
      ok: true as const,
      statusCode: 200,
      requestId,
      status: "BROADCAST" as const,
      expiresAt: expiresIso,
      timeoutSec,
    };
  });
}

export async function createBroadcastRequest(input: BroadcastRequestInput) {
  const created = await createSubmittedRequest(input);
  const b = await broadcastExistingRequest(created.requestId, input.actor || "citizen");
  return {
    ...created,
    status: "BROADCAST" as const,
    expiresAt: b.ok ? b.expiresAt : new Date(Date.now() + getNgoTimeoutSec() * 1000).toISOString(),
  };
}

export type AcceptOutcome =
  | { ok: true; statusCode: 200; requestId: string; ngoId: string; jobId: string; acceptedAt: string }
  | { ok: false; statusCode: 404 | 409; error: string; reason: "not_found" | "already_claimed" | "expired" };

/**
 * Atomic first-valid-acceptance wins rule.
 * Shared verbatim between Web NGO Accept and Hardware Device Accept.
 */
export async function acceptRequestAtomically(
  requestId: string,
  ngoId: string,
  actor: string
): Promise<AcceptOutcome> {
  await expireDueRequests();
  const db = await getDbClient();

  return db.transaction(async (tx) => {
    const nowIso = new Date().toISOString();

    const upd = await tx.run(
      `UPDATE requests
       SET status = 'ACCEPTED', accepted_by_ngo_id = ?, accepted_at = ?
       WHERE id = ? AND status = 'BROADCAST' AND expires_at > ?`,
      [ngoId, nowIso, requestId, nowIso]
    );

    if (upd.changes !== 1) {
      const existing = await tx.get<{
        id: string;
        status: string;
        accepted_by_ngo_id: string | null;
        expires_at: string | null;
      }>("SELECT id, status, accepted_by_ngo_id, expires_at FROM requests WHERE id = ?", [requestId]);

      if (!existing) {
        return { ok: false, statusCode: 404, error: `Request ${requestId} not found`, reason: "not_found" };
      }

      if (existing.status === "ACCEPTED") {
        return {
          ok: false,
          statusCode: 409,
          error: `Already claimed by ${existing.accepted_by_ngo_id || "another NGO"}`,
          reason: "already_claimed",
        };
      }

      return {
        ok: false,
        statusCode: 409,
        error: "Request has expired and escalated to District Authority",
        reason: "expired",
      };
    }

    await tx.run(
      `UPDATE request_recipients SET view_status = 'ACCEPTED', updated_at = ?
       WHERE request_id = ? AND ngo_id = ?`,
      [nowIso, requestId, ngoId]
    );

    await tx.run(
      `UPDATE request_recipients SET view_status = 'CLAIMED_BY_OTHER', updated_at = ?
       WHERE request_id = ? AND ngo_id != ?`,
      [nowIso, requestId, ngoId]
    );

    const jobId = `JOB-${uuidv4().slice(0, 8).toUpperCase()}`;
    const initialLog = JSON.stringify([
      { ts: nowIso, step: "JOB_CREATED", detail: `Queued for ${ngoId} response portal automation` },
    ]);

    await tx.run(
      `INSERT INTO automation_jobs (id, request_id, ngo_id, status, log, ts)
       VALUES (?, ?, ?, 'PENDING', ?, ?)`,
      [jobId, requestId, ngoId, initialLog, nowIso]
    );

    const reqRow = await tx.get<{ incident_id: string | null }>(
      "SELECT incident_id FROM requests WHERE id = ?",
      [requestId]
    );
    if (reqRow?.incident_id) {
      await tx.run("UPDATE incidents SET status = 'Matched' WHERE id = ?", [reqRow.incident_id]);
    }

    await insertRequestEvent(
      tx,
      requestId,
      actor,
      "REQUEST_ACCEPTED",
      `Accepted atomically by ${ngoId} (${actor}). Queued automation job ${jobId}.`,
      nowIso
    );

    return {
      ok: true,
      statusCode: 200,
      requestId,
      ngoId,
      jobId,
      acceptedAt: nowIso,
    };
  });
}

export interface DeviceStateResponse {
  ngo_id: string;
  server_time: string;
  led: "RED" | "GREEN" | "AMBER" | "OFF";
  buzzer: boolean;
  request: { id: string; summary: string } | null;
  packet_fields: {
    request_id: string;
    incident: string;
    emergency: string;
    headcount: number;
    injuries: string;
    mobility: string;
    status: string;
  } | null;
}

export async function getDeviceStateForNgo(
  deviceId: string,
  ngoId: string
): Promise<DeviceStateResponse> {
  await expireDueRequests();
  const db = await getDbClient();

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const holdCutoffIso = new Date(nowMs - getDeviceHoldSec() * 1000).toISOString();

  await db.run("UPDATE devices SET last_seen_at = ? WHERE id = ?", [nowIso, deviceId]);

  // 1. Active unaccepted BROADCAST for this NGO -> RED + buzzer
  const activeBroadcast = await db.get<{
    id: string;
    incident_type: string;
    emergency_type: string;
    headcount: number;
    location_text: string;
  }>(
    `SELECT r.id, r.incident_type, r.emergency_type, r.headcount, r.location_text
     FROM requests r
     INNER JOIN request_recipients rr ON rr.request_id = r.id
     WHERE r.status = 'BROADCAST'
       AND r.expires_at > ?
       AND rr.ngo_id = ?
       AND rr.view_status = 'NEW'
     ORDER BY r.created_at DESC
     LIMIT 1`,
    [nowIso, ngoId]
  );

  if (activeBroadcast) {
    return {
      ngo_id: ngoId,
      server_time: nowIso,
      led: "RED",
      buzzer: true,
      request: {
        id: activeBroadcast.id,
        summary: `${activeBroadcast.incident_type || "disaster"} (${activeBroadcast.headcount || 1} ppl) @ ${activeBroadcast.location_text || "Field"}`,
      },
      packet_fields: null,
    };
  }

  // 2. Accepted by THIS NGO within DEVICE_HOLD_SEC -> GREEN
  const recentAccepted = await db.get<{
    id: string;
    incident_type: string;
    headcount: number;
    location_text: string;
  }>(
    `SELECT id, incident_type, headcount, location_text
     FROM requests
     WHERE status = 'ACCEPTED'
       AND accepted_by_ngo_id = ?
       AND accepted_at IS NOT NULL
       AND accepted_at >= ?
     ORDER BY accepted_at DESC
     LIMIT 1`,
    [ngoId, holdCutoffIso]
  );

  if (recentAccepted) {
    return {
      ngo_id: ngoId,
      server_time: nowIso,
      led: "GREEN",
      buzzer: false,
      request: {
        id: recentAccepted.id,
        summary: `ACCEPTED by ${ngoId}: ${recentAccepted.incident_type || "disaster"} (${recentAccepted.headcount || 1} ppl)`,
      },
      packet_fields: null,
    };
  }

  // 3. Escalated within DEVICE_HOLD_SEC -> AMBER + exact 7-field packet_fields
  const recentEscalated = await db.get<{
    id: string;
    incident_type: string;
    emergency_type: string;
    headcount: number;
    injuries: string;
    mobility_needs: string;
    location_text: string;
    status: string;
  }>(
    `SELECT id, incident_type, emergency_type, headcount, injuries, mobility_needs, location_text, status
     FROM requests
     WHERE status = 'ESCALATED'
       AND escalated_at IS NOT NULL
       AND escalated_at >= ?
     ORDER BY escalated_at DESC
     LIMIT 1`,
    [holdCutoffIso]
  );

  if (recentEscalated) {
    return {
      ngo_id: ngoId,
      server_time: nowIso,
      led: "AMBER",
      buzzer: false,
      request: {
        id: recentEscalated.id,
        summary: `ESCALATED: ${recentEscalated.incident_type || "disaster"} (${recentEscalated.headcount || 1} ppl) @ ${recentEscalated.location_text || "Field"}`,
      },
      packet_fields: {
        request_id: recentEscalated.id,
        incident: recentEscalated.incident_type || "flood",
        emergency: recentEscalated.emergency_type || "rescue",
        headcount: Number(recentEscalated.headcount ?? 1),
        injuries: recentEscalated.injuries || "None reported",
        mobility: recentEscalated.mobility_needs || "None",
        status: recentEscalated.status || "ESCALATED",
      },
    };
  }

  return {
    ngo_id: ngoId,
    server_time: nowIso,
    led: "OFF",
    buzzer: false,
    request: null,
    packet_fields: null,
  };
}
