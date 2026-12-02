import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { withMetrics } from "@/lib/observability/instrumentation";

async function handlePOST(req: NextRequest) {
  try {
    await seedDatabase();
    const db = await getDbClient();
    const body = await req.json();

    const ref = `RESC-${Math.floor(1000 + Math.random() * 9000)}`;

    const existing = body.request_id
      ? await db.get<Record<string, unknown>>("SELECT * FROM requests WHERE id = ?", [body.request_id])
      : undefined;

    if (existing) {
      await db.run(
        `UPDATE requests
         SET portal_ref = ?, status = 'Submitted', confirmation_text = ?
         WHERE id = ?`,
        [ref, `Request Reference: ${ref} — Received and logged at official rescue portal.`, body.request_id]
      );

      if (existing.incident_id) {
        await db.run("UPDATE incidents SET status = 'Submitted' WHERE id = ?", [existing.incident_id]);
      }
    } else {
      const reqId = body.request_id || `RQ-${Math.floor(1000 + Math.random() * 9000)}`;
      await db.run(
        `INSERT OR IGNORE INTO requests (id, incident_id, created_at, status, portal_ref, source_url, resource_name, confirmation_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          reqId,
          "portal-direct",
          new Date().toISOString(),
          "Submitted",
          ref,
          "/portals/rescue/request",
          "Rapid Flood Response Unit",
          `Request Reference: ${ref}`,
        ]
      );
    }

    return NextResponse.json({ success: true, ref });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/portals/rescue/request", handlePOST);
