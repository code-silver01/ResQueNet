import { NextRequest, NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/auth";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { claimNextMlJobForPi } from "@/lib/ml/queue";
import { checkRateLimit } from "@/lib/rateLimit";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  await seedDatabase();
  const auth = await authenticateDevice(req);
  if ("error" in auth) return auth.error;

  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`device-ml-next:${auth.device.id}:${ip}`, 90, 10_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const db = await getDbClient();
  const claimed = await claimNextMlJobForPi(db, auth.device.id);

  if (!claimed) {
    return NextResponse.json({
      server_time: new Date().toISOString(),
      job: null,
    });
  }

  return NextResponse.json({
    server_time: new Date().toISOString(),
    ...claimed,
  });
}

export const GET = withMetrics("/api/device/ml/jobs/next", handleGET);
