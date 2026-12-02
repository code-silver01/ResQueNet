import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { authenticateAgent } from "@/lib/auth";
import { insertRequestEvent } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authErr = authenticateAgent(req);
  if (authErr) return authErr;

  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const db = await getDbClient();
  const result = await db.transaction(async (tx) => {
    const job = await tx.get<{
      id: string;
      request_id: string;
      ngo_id: string;
      status: string;
      approved_at: string | null;
      log: string;
      screenshot_url: string | null;
    }>("SELECT * FROM automation_jobs WHERE id = ?", [id]);

    if (!job) {
      return { ok: false as const, status: 404, error: "Job not found" };
    }

    const nowIso = new Date().toISOString();
    let logs: Array<Record<string, unknown>> = [];
    try {
      logs = JSON.parse(job.log || "[]");
    } catch {}

    if (body.log) {
      if (Array.isArray(body.log)) {
        for (const item of body.log) logs.push(item as Record<string, unknown>);
      } else if (typeof body.log === "object") {
        logs.push(body.log as Record<string, unknown>);
      } else {
        logs.push({ ts: nowIso, step: "PROGRESS", detail: String(body.log) });
      }
    }

    const allowedNext = ["RUNNING", "AWAITING_APPROVAL"];
    const nextStatus =
      body.status && allowedNext.includes(String(body.status)) ? String(body.status) : job.status;

    const nextScreenshot =
      typeof body.screenshot === "string" && body.screenshot.length > 0
        ? body.screenshot
        : job.screenshot_url;

    await tx.run(
      `UPDATE automation_jobs
       SET status = ?, log = ?, screenshot_url = ?, ts = ?
       WHERE id = ?`,
      [nextStatus, JSON.stringify(logs), nextScreenshot, nowIso, id]
    );

    if (nextStatus === "AWAITING_APPROVAL" && job.status !== "AWAITING_APPROVAL") {
      await insertRequestEvent(
        tx,
        job.request_id,
        "playwright-worker",
        "JOB_AWAITING_APPROVAL",
        `${job.ngo_id} response form populated in browser; halted pending supervisor approval.`,
        nowIso
      );
    }

    return {
      ok: true as const,
      job: {
        id: job.id,
        status: nextStatus,
        approved: Boolean(job.approved_at),
        approved_at: job.approved_at,
      },
    };
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ success: true, ...result });
}

export const POST = withMetrics("/api/agent/jobs/[id]/progress", handlePOST);
