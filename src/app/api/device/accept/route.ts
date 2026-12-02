import { NextRequest, NextResponse } from "next/server";
import { seedDatabase } from "@/lib/db/seed";
import { authenticateDevice } from "@/lib/auth";
import { acceptRequestAtomically } from "@/lib/coordination";
import { checkRateLimit } from "@/lib/rateLimit";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  await seedDatabase();
  const auth = await authenticateDevice(req);
  if ("error" in auth) return auth.error;

  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`device-accept:${auth.device.id}:${ip}`, 30, 10_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const requestId = String(body.request_id || "").trim();
  if (!requestId || requestId.length > 32) {
    return NextResponse.json({ error: "Valid request_id is required" }, { status: 400 });
  }

  const outcome = await acceptRequestAtomically(
    requestId,
    auth.device.ngo_id,
    `device:${auth.device.id}`
  );

  if (!outcome.ok) {
    return NextResponse.json(
      { success: false, error: outcome.error, reason: outcome.reason },
      { status: outcome.statusCode }
    );
  }

  return NextResponse.json({
    success: true,
    request_id: outcome.requestId,
    ngo_id: outcome.ngoId,
    job_id: outcome.jobId,
    accepted_at: outcome.acceptedAt,
  });
}

export const POST = withMetrics("/api/device/accept", handlePOST);
