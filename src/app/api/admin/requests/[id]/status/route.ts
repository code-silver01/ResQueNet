import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const { status } = body;

    const db = await getDbClient();
    await db.run("UPDATE requests SET status = ? WHERE id = ?", [status, id]);

    const reqItem = await db.get<{ incident_id?: string }>(
      "SELECT incident_id FROM requests WHERE id = ?",
      [id]
    );
    if (reqItem?.incident_id && reqItem.incident_id !== "portal-direct") {
      await db.run("UPDATE incidents SET status = ? WHERE id = ?", [status, reqItem.incident_id]);
    }

    return NextResponse.json({ success: true, status });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/admin/requests/[id]/status", handlePOST);
