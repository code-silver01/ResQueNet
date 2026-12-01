import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, ["district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();

  const escalated = await db.all<Record<string, unknown>>(
    `SELECT * FROM requests WHERE status = 'ESCALATED' ORDER BY escalated_at DESC, created_at DESC LIMIT 30`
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
