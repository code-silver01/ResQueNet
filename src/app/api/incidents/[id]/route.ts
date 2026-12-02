import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { requireApiRole } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["citizen", "ngo", "district"]);
  if ("error" in auth) return auth.error;

  try {
    const { id } = await context.params;
    const db = await getDbClient();
    const incident = await db.get("SELECT * FROM incidents WHERE id = ?", [id]);
    if (!incident) {
      return NextResponse.json({ error: "Incident not found" }, { status: 404 });
    }

    const requests = await db.all(
      "SELECT * FROM requests WHERE incident_id = ? ORDER BY created_at DESC",
      [id]
    );
    const steps = await db.all("SELECT * FROM agent_steps WHERE incident_id = ? ORDER BY ts ASC", [
      id,
    ]);

    return NextResponse.json({ incident, requests, steps });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export const GET = withMetrics("/api/incidents/[id]", handleGET);
