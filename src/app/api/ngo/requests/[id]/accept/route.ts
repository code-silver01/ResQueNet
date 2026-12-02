import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { acceptRequestAtomically } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["ngo"]);
  if ("error" in auth) return auth.error;

  const ngoId = auth.session.ngoId;
  if (!ngoId) {
    return NextResponse.json({ error: "NGO account missing ngo_id" }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "Missing request id" }, { status: 400 });
  }

  const outcome = await acceptRequestAtomically(id, ngoId, auth.session.username);
  if (!outcome.ok) {
    return NextResponse.json(
      { success: false, error: outcome.error, reason: outcome.reason },
      { status: outcome.statusCode }
    );
  }

  return NextResponse.json({
    success: true,
    requestId: outcome.requestId,
    ngoId: outcome.ngoId,
    jobId: outcome.jobId,
    acceptedAt: outcome.acceptedAt,
  });
}

export const POST = withMetrics("/api/ngo/requests/[id]/accept", handlePOST);
