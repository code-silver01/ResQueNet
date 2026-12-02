import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests, insertRequestEvent } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["district"]);
  if ("error" in auth) return auth.error;

  await expireDueRequests();
  const { id } = await context.params;
  const db = await getDbClient();
  const nowIso = new Date().toISOString();

  const upd = await db.run(
    `UPDATE requests SET acknowledged_at = ?, acknowledged_by = ? WHERE id = ? AND status = 'ESCALATED'`,
    [nowIso, auth.session.username, id]
  );

  if (upd.changes !== 1) {
    return NextResponse.json(
      { error: "Escalated request not found or not in ESCALATED status" },
      { status: 404 }
    );
  }

  await db.transaction(async (tx) => {
    await insertRequestEvent(
      tx,
      id,
      auth.session.username,
      "DISTRICT_ACKNOWLEDGED",
      `District Authority (${auth.session.displayName}) acknowledged escalated request ${id}.`,
      nowIso
    );
  });

  return NextResponse.json({ success: true, acknowledgedAt: nowIso });
}

export const POST = withMetrics("/api/district/requests/[id]/acknowledge", handlePOST);
