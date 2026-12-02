import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { computePriority } from "@/lib/priority";
import { findCoordinates } from "@/lib/locations";
import { requireApiRole } from "@/lib/auth";
import { createBroadcastRequest, createSubmittedRequest } from "@/lib/coordination";
import { enqueueIncidentMlJob } from "@/lib/ml/queue";
import { v4 as uuidv4 } from "uuid";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

function parseNullableNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === "") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function parseNullableBoolInt(val: unknown): number | null {
  if (val === undefined || val === null || val === "") return null;
  if (typeof val === "boolean") return val ? 1 : 0;
  const num = Number(val);
  return Number.isFinite(num) ? (num > 0 ? 1 : 0) : null;
}

async function handlePOST(req: NextRequest) {
  try {
    const auth = await requireApiRole(req, ["citizen"]);
    if ("error" in auth) return auth.error;

    await seedDatabase();
    const db = await getDbClient();
    const body = await req.json();

    const id = `INC-${uuidv4().substring(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    const locationText = body.location_text || "Near Flooded Road Sector 5";
    const mapped = findCoordinates(locationText);
    const lat = body.lat || mapped?.lat || 28.62;
    const lng = body.lng || mapped?.lng || 77.21;

    const needs = Array.isArray(body.needs) && body.needs.length > 0 ? body.needs : ["water_rescue"];
    const mobilityCount = Number(body.mobility_assistance_count || 0);
    const peopleCount =
      body.people_count !== undefined && body.people_count !== null && body.people_count !== ""
        ? Number(body.people_count)
        : 1;

    // Optional structured ML fields preserved strictly as null when not supplied (never invented as 0)
    const injuredCount = parseNullableNumber(body.injured_count ?? body.injured);
    const trappedCount = parseNullableNumber(body.trapped_count ?? body.trapped);
    const fireSpreading = parseNullableBoolInt(body.fire_spreading);
    const waterLevel = parseNullableNumber(body.water_level);
    const structuralDamage = parseNullableBoolInt(body.structural_damage);
    const unconscious = parseNullableBoolInt(body.unconscious);
    const vehiclesInvolved = parseNullableNumber(body.vehicles_involved);

    const incidentData = {
      incident_type: body.incident_type || "flood",
      people_count: peopleCount,
      location_text: locationText,
      needs,
      mobility_assistance_count: mobilityCount,
      injuries_text: body.injuries_text || "",
      hazards: body.hazards || "",
      raw_text: body.raw_text || "",
    };

    const priority = computePriority(incidentData);

    // Store incident + enqueue Pi ML analysis job atomically (no website inference executed)
    const mlJobId = await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO incidents (
          id, created_at, incident_type, people_count, location_text, lat, lng,
          needs, mobility_assistance_count, injuries_text, hazards, priority_score,
          priority_breakdown, status, medical_consent, raw_text,
          injured_count, trapped_count, fire_spreading, water_level,
          structural_damage, unconscious, vehicles_involved
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          now,
          incidentData.incident_type,
          incidentData.people_count,
          incidentData.location_text,
          lat,
          lng,
          JSON.stringify(incidentData.needs),
          incidentData.mobility_assistance_count,
          incidentData.injuries_text,
          incidentData.hazards,
          priority.score,
          JSON.stringify(priority.breakdown),
          "Reported",
          body.medical_consent ? 1 : 0,
          incidentData.raw_text,
          injuredCount,
          trappedCount,
          fireSpreading,
          waterLevel,
          structuralDamage,
          unconscious,
          vehiclesInvolved,
        ]
      );

      return enqueueIncidentMlJob(tx, id, now);
    });

    const payload = {
      incidentId: id,
      incident_type: incidentData.incident_type,
      emergency_type: needs.join(", "),
      headcount: peopleCount,
      location_text: locationText,
      lat,
      lng,
      needs,
      mobility_assistance_count: mobilityCount,
      injuries_text: incidentData.injuries_text,
      hazards: incidentData.hazards,
      medical_consent: Boolean(body.medical_consent),
      raw_text: incidentData.raw_text,
      citizen_user_id: auth.session.userId,
      actor: auth.session.username,
    };

    if (body.skipRequestCreate) {
      return NextResponse.json({
        success: true,
        id,
        mlJobId,
        mlStatus: "pending",
        priorityScore: priority.score,
        priorityBreakdown: priority.breakdown,
      });
    }

    const created = body.deferBroadcast
      ? await createSubmittedRequest(payload)
      : await createBroadcastRequest(payload);

    return NextResponse.json({
      success: true,
      id,
      mlJobId,
      mlStatus: "pending",
      requestId: created.requestId,
      status: created.status,
      expiresAt: created.expiresAt,
      priorityScore: priority.score,
      priorityBreakdown: priority.breakdown,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/intake/confirm", handlePOST);
