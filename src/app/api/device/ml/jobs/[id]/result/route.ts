import { NextRequest, NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/auth";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { PiMlSubmissionPayload, storePiMlResult } from "@/lib/ml/queue";
import { checkRateLimit } from "@/lib/rateLimit";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await seedDatabase();
  const auth = await authenticateDevice(req);
  if ("error" in auth) return auth.error;

  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`device-ml-result:${auth.device.id}:${ip}`, 60, 10_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "Invalid ML job id" }, { status: 400 });
  }

  let body: PiMlSubmissionPayload;
  try {
    body = (await req.json()) as PiMlSubmissionPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (body.status !== "completed" && body.status !== "failed") {
    return NextResponse.json(
      { error: "status must be 'completed' or 'failed'" },
      { status: 400 }
    );
  }

  const db = await getDbClient();
  const outcome = await storePiMlResult(db, id, auth.device.id, body);
  if (!outcome.ok) {
    return NextResponse.json({ success: false, error: outcome.error }, { status: outcome.statusCode });
  }

  return NextResponse.json({
    success: true,
    job_id: id,
    incident_id: outcome.incidentId,
    analysis_status: outcome.status,
  });
}

export const POST = withMetrics("/api/device/ml/jobs/[id]/result", handlePOST);
