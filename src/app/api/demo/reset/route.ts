import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  const auth = await requireApiRole(req, ["district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  const db = await getDbClient();

  await db.transaction(async (tx) => {
    await tx.run("DELETE FROM automation_jobs");
    await tx.run("DELETE FROM request_events");
    await tx.run("DELETE FROM request_recipients");
    await tx.run("DELETE FROM agent_steps");
    await tx.run("DELETE FROM handovers");
    await tx.run("DELETE FROM requests");
    await tx.run("DELETE FROM incidents");
    await tx.run("DELETE FROM missing_reports");
  });

  return NextResponse.json({
    success: true,
    message: "All requests, jobs, events, incidents, and device holds cleared.",
  });
}

export const POST = withMetrics("/api/demo/reset", handlePOST);
