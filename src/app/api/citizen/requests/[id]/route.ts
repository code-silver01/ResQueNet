import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();
  const request = await db.get<Record<string, unknown>>(
    `SELECT r.*, n.name AS ngo_name, n.worker_name AS ngo_worker_name
     FROM requests r
     LEFT JOIN ngos n ON n.id = r.accepted_by_ngo_id
     WHERE r.id = ?`,
    [id]
  );

  if (!request) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }

  const nowMs = Date.now();
  const expMs = request.expires_at ? Date.parse(String(request.expires_at)) : 0;
  const seconds_left =
    request.status === "BROADCAST" && expMs > nowMs
      ? Math.max(0, Math.ceil((expMs - nowMs) / 1000))
      : 0;

  const events = await db.all(
    "SELECT * FROM request_events WHERE request_id = ? ORDER BY ts ASC",
    [id]
  );
  const job = await db.get("SELECT * FROM automation_jobs WHERE request_id = ?", [id]);
  const recipients = await db.all(
    `SELECT rr.*, n.name AS ngo_name, n.worker_name
     FROM request_recipients rr
     LEFT JOIN ngos n ON n.id = rr.ngo_id
     WHERE rr.request_id = ?
     ORDER BY rr.ngo_id ASC`,
    [id]
  );

  return NextResponse.json({
    server_time: new Date(nowMs).toISOString(),
    request: { ...request, seconds_left },
    events,
    job: job || null,
    recipients,
  });
}
