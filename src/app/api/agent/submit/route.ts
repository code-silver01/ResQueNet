import { NextRequest, NextResponse } from "next/server";
import { submitAfterApproval } from "@/lib/agent/loop";
import { requireApiRole } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  try {
    const { requestId } = await req.json();
    if (!requestId) {
      return NextResponse.json({ error: "Missing requestId" }, { status: 400 });
    }

    const emittedSteps: unknown[] = [];
    const emit = (data: Record<string, unknown>) => emittedSteps.push(data);

    const result = await submitAfterApproval(requestId, emit);
    return NextResponse.json({ success: true, result, steps: emittedSteps });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/agent/submit", handlePOST);
