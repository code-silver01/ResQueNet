import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests, getNgoTimeoutSec, getDeviceHoldSec } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const auth = await requireApiRole(req, ["district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  await expireDueRequests();

  const db = await getDbClient();
  const nowMs = Date.now();

  const ngos = await db.all("SELECT * FROM ngos ORDER BY id ASC");
  const devicesRaw = await db.all<{ id: string; ngo_id: string; last_seen_at: string | null }>(
    "SELECT id, ngo_id, last_seen_at FROM devices ORDER BY id ASC"
  );
  const devices = devicesRaw.map((d) => {
    const lastMs = d.last_seen_at ? Date.parse(d.last_seen_at) : 0;
    return {
      ...d,
      online: Boolean(lastMs && nowMs - lastMs <= 5000),
    };
  });

  const requests = await db.all(
    "SELECT * FROM requests ORDER BY created_at DESC LIMIT 20"
  );
  const events = await db.all(
    "SELECT * FROM request_events ORDER BY ts DESC LIMIT 20"
  );
  const jobs = await db.all(
    "SELECT id, request_id, ngo_id, status, approved_at, portal_ref, ts FROM automation_jobs ORDER BY ts DESC LIMIT 20"
  );

  return NextResponse.json({
    server_time: new Date(nowMs).toISOString(),
    config: {
      NGO_RESPONSE_TIMEOUT_SEC: getNgoTimeoutSec(),
      DEVICE_HOLD_SEC: getDeviceHoldSec(),
      db_mode: db.isHosted() ? "Hosted Turso / LibSQL" : "Local SQLite (resqnet.db)",
    },
    ngos,
    devices,
    requests,
    events,
    jobs,
  });
}

export const GET = withMetrics("/api/demo/state", handleGET);
