import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();
  const nowMs = Date.now();

  const rows = await db.all<Record<string, unknown>>(
    `SELECT r.*, n.name AS ngo_name, n.worker_name AS ngo_worker_name,
            j.id AS job_id, j.status AS job_status, j.portal_ref AS job_portal_ref
     FROM requests r
     LEFT JOIN ngos n ON n.id = r.accepted_by_ngo_id
     LEFT JOIN automation_jobs j ON j.request_id = r.id
     WHERE r.expires_at IS NOT NULL OR r.status = 'SUBMITTED'
     ORDER BY r.created_at DESC
     LIMIT 30`
  );

  const requests = rows.map((r) => {
    const expMs = r.expires_at ? Date.parse(String(r.expires_at)) : 0;
    const seconds_left =
      r.status === "BROADCAST" && expMs > nowMs ? Math.max(0, Math.ceil((expMs - nowMs) / 1000)) : 0;
    return {
      ...r,
      seconds_left,
    };
  });

  return NextResponse.json({
    server_time: new Date(nowMs).toISOString(),
    requests,
  });
}
