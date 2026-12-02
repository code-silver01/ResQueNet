import { NextRequest, NextResponse } from "next/server";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json();
    const requestId = String(body.request_id || "").trim();
    const assignedWorker = String(body.assigned_worker || "").trim();

    if (!requestId || !assignedWorker) {
      return NextResponse.json(
        { success: false, error: "Request ID and Assigned Worker are required" },
        { status: 400 }
      );
    }

    const ref = `NR-${Math.floor(1000 + Math.random() * 9000)}`;
    return NextResponse.json({
      success: true,
      ref,
      message: `NGO Response Logged for ${requestId} by ${assignedWorker}. Reference: ${ref}`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/portals/ngo-response", handlePOST);
