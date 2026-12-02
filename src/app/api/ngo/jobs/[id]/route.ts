import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { requireApiRole } from "@/lib/auth";
import { expireDueRequests } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["ngo"]);
  if ("error" in auth) return auth.error;

  await expireDueRequests();
  const { id } = await context.params;

  const db = await getDbClient();
  const job = await db.get<Record<string, unknown>>("SELECT * FROM automation_jobs WHERE id = ?", [id]);

  if (!job) {
    return NextResponse.json({ error: "Automation job not found" }, { status: 404 });
  }
  if (job.ngo_id !== auth.session.ngoId) {
    return NextResponse.json({ error: "Forbidden: job belongs to another NGO" }, { status: 403 });
  }

  let parsedLog: unknown[] = [];
  try {
    parsedLog = JSON.parse(String(job.log || "[]"));
  } catch {}

  return NextResponse.json({
    job: {
      ...job,
      log: parsedLog,
    },
  });
}

export const GET = withMetrics("/api/ngo/jobs/[id]", handleGET);
