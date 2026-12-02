import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const requestId = req.nextUrl.searchParams.get("requestId");
  if (!requestId) {
    return NextResponse.json({ error: "Missing requestId" }, { status: 400 });
  }

  const db = await getDbClient();
  const request = await db.get("SELECT * FROM requests WHERE id = ?", [requestId]);
  const steps = await db.all("SELECT * FROM agent_steps WHERE request_id = ? ORDER BY ts ASC", [
    requestId,
  ]);

  return NextResponse.json({ request, steps });
}

export const GET = withMetrics("/api/agent/status", handleGET);
