import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { generateHandoverHTML, MedicalProfileData } from "@/lib/handover";
import { requireApiRole } from "@/lib/auth";
import { v4 as uuidv4 } from "uuid";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen", "ngo"]);
  if ("error" in auth) return auth.error;

  try {
    await seedDatabase();
    const db = await getDbClient();
    const { incidentId, profileId } = await req.json();

    if (!incidentId) {
      return NextResponse.json({ error: "Missing incidentId" }, { status: 400 });
    }

    const incident = await db.get<any>("SELECT * FROM incidents WHERE id = ?", [
      incidentId,
    ]);
    if (!incident) {
      return NextResponse.json({ error: "Incident not found" }, { status: 404 });
    }

    let profile = (
      profileId
        ? await db.get<MedicalProfileData>("SELECT * FROM medical_profiles WHERE id = ?", [profileId])
        : await db.get<MedicalProfileData>("SELECT * FROM medical_profiles LIMIT 1")
    );

    if (!profile) {
      profile = {
        name: "Demo Patient (Elderly Family Member)",
        dob: "1950-05-12",
        blood_type: "B+",
        allergies: "Penicillin, Sulfa drugs",
        conditions: "Type 2 Diabetes, Non-ambulatory Osteoarthritis, Hypertension",
        medications: "Insulin Glargine 20u qPM, Metformin 500mg, Lisinopril 10mg",
        emergency_contact_name: "Suresh Sharma (Son)",
        emergency_contact_phone: "+91-98765-43210",
      };
    }

    const html = generateHandoverHTML(profile, incident);
    const handoverId = `HO-${uuidv4().substring(0, 8).toUpperCase()}`;

    await db.run(
      `INSERT INTO handovers (id, incident_id, profile_id, created_at, content_html)
       VALUES (?, ?, ?, ?, ?)`,
      [handoverId, incidentId, profileId || "mp1", new Date().toISOString(), html]
    );

    await db.run("UPDATE incidents SET medical_consent = 1 WHERE id = ?", [incidentId]);

    return NextResponse.json({ success: true, handoverId, html });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/medical/handover", handlePOST);
