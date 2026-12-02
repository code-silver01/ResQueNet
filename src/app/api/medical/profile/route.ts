import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen", "ngo"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  const db = await getDbClient();
  let profile = await db.get("SELECT * FROM medical_profiles WHERE id = 'mp1'");
  if (!profile) {
    profile = await db.get("SELECT * FROM medical_profiles LIMIT 1");
  }
  return NextResponse.json({ profile });
}

async function handlePOST(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  try {
    await seedDatabase();
    const db = await getDbClient();
    const body = await req.json();

    const id = body.id || "mp1";
    await db.run(
      `INSERT OR REPLACE INTO medical_profiles (
        id, name, dob, blood_type, allergies, conditions, medications,
        emergency_contact_name, emergency_contact_phone, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        body.name || "Demo Patient",
        body.dob || "1950-05-12",
        body.blood_type || "B+",
        body.allergies || "",
        body.conditions || "",
        body.medications || "",
        body.emergency_contact_name || "",
        body.emergency_contact_phone || "",
        new Date().toISOString(),
      ]
    );

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const GET = withMetrics("/api/medical/profile", handleGET);
export const POST = withMetrics("/api/medical/profile", handlePOST);
