import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { requireApiRole } from "@/lib/auth";
import { insertRequestEvent } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["ngo"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const db = await getDbClient();

  const result = await db.transaction(async (tx) => {
    const job = await tx.get<{
      id: string;
      request_id: string;
      ngo_id: string;
      status: string;
      approved_at: string | null;
      log: string;
    }>("SELECT * FROM automation_jobs WHERE id = ?", [id]);

    if (!job) {
      return { ok: false as const, status: 404, error: "Job not found" };
    }
    if (job.ngo_id !== auth.session.ngoId) {
      return { ok: false as const, status: 403, error: "Forbidden: job belongs to another NGO" };
    }
    if (job.status !== "AWAITING_APPROVAL") {
      return {
        ok: false as const,
        status: 409,
        error: `Job is currently ${job.status}, expected AWAITING_APPROVAL`,
      };
    }

    const nowIso = new Date().toISOString();
    let logs: Array<Record<string, unknown>> = [];
    try {
      logs = JSON.parse(job.log || "[]");
    } catch {}
    logs.push({
      ts: nowIso,
      step: "HUMAN_APPROVED",
      detail: `Supervisor ${auth.session.username} (${job.ngo_id}) approved submission`,
    });

    await tx.run("UPDATE automation_jobs SET approved_at = ?, log = ? WHERE id = ?", [
      nowIso,
      JSON.stringify(logs),
      id,
    ]);

    await insertRequestEvent(
      tx,
      job.request_id,
      auth.session.username,
      "JOB_APPROVED",
      `Human supervisor approved automation job ${id} for final portal submission.`,
      nowIso
    );

    return { ok: true as const, approvedAt: nowIso, requestId: job.request_id };
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ success: true, ...result });
}

export const POST = withMetrics("/api/ngo/jobs/[id]/approve", handlePOST);
