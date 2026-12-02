import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { withMetrics } from "@/lib/observability/instrumentation";

async function handlePOST(req: NextRequest) {
  try {
    await seedDatabase();
    const db = await getDbClient();
    const body = await req.json();

    const ref = `SHLT-${Math.floor(1000 + Math.random() * 9000)}`;
    const regId = body.reg_id || `SH-${Math.floor(1000 + Math.random() * 9000)}`;

    const existing = await db.get<Record<string, unknown>>("SELECT * FROM requests WHERE id = ?", [
      regId,
    ]);

    if (existing) {
      await db.run(
        `UPDATE requests
         SET portal_ref = ?, status = 'Submitted', confirmation_text = ?
         WHERE id = ?`,
        [ref, `Registration Reference: ${ref} — Reserved at ${body.shelter_name || "Shelter A"}`, regId]
      );
    } else {
      await db.run(
        `INSERT OR IGNORE INTO requests (id, incident_id, created_at, status, portal_ref, source_url, resource_name, confirmation_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          regId,
          "portal-direct",
          new Date().toISOString(),
          "Submitted",
          ref,
          "/portals/shelters/register",
          body.shelter_name || "City Relief Shelter A",
          `Registration Reference: ${ref}`,
        ]
      );
    }

    return NextResponse.json({ success: true, ref });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/portals/shelters/register", handlePOST);
