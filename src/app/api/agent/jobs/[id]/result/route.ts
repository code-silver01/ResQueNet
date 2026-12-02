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

  const finalStatus = String(body.status || "").trim();
  if (!["SUBMITTED", "FAILED"].includes(finalStatus)) {
    return NextResponse.json(
      { error: "Result status must be SUBMITTED or FAILED" },
      { status: 400 }
    );
  }

  const db = await getDbClient();
  const outcome = await db.transaction(async (tx) => {
    const job = await tx.get<{
      id: string;
      request_id: string;
      ngo_id: string;
      approved_at: string | null;
      log: string;
      screenshot_url: string | null;
    }>("SELECT * FROM automation_jobs WHERE id = ?", [id]);

    if (!job) {
      return { ok: false as const, status: 404, error: "Job not found" };
    }

    // Defense-in-depth: never mark SUBMITTED without human approval
    if (finalStatus === "SUBMITTED" && !job.approved_at) {
      return {
        ok: false as const,
        status: 403,
        error: "Approval gate violation: job cannot be marked SUBMITTED without human approved_at",
      };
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
        logs.push({ ts: nowIso, step: finalStatus, detail: String(body.log) });
      }
    }

    const portalRef = body.portal_ref ? String(body.portal_ref) : null;
    const screenshot =
      typeof body.screenshot === "string" && body.screenshot.length > 0
        ? body.screenshot
        : job.screenshot_url;

    await tx.run(
      `UPDATE automation_jobs
       SET status = ?, portal_ref = ?, log = ?, screenshot_url = ?, ts = ?
       WHERE id = ?`,
      [finalStatus, portalRef, JSON.stringify(logs), screenshot, nowIso, id]
    );

    if (finalStatus === "SUBMITTED" && portalRef) {
      await tx.run(
        `UPDATE requests
         SET portal_ref = ?, confirmation_text = ?, filled_form_screenshot = ?
         WHERE id = ?`,
        [
          portalRef,
          `NGO Response Submitted by ${job.ngo_id}. Portal Reference: ${portalRef}`,
          screenshot,
          job.request_id,
        ]
      );
      await insertRequestEvent(
        tx,
        job.request_id,
        "playwright-worker",
        "PORTAL_SUBMITTED",
        `Portal form submitted by ${job.ngo_id} after approval. Reference: ${portalRef}.`,
        nowIso
      );
    } else {
      await insertRequestEvent(
        tx,
        job.request_id,
        "playwright-worker",
        "PORTAL_FAILED",
        `Portal automation failed for ${job.ngo_id}: ${String(body.error || "No confirmation returned")}.`,
        nowIso
      );
    }

    return { ok: true as const, status: finalStatus, portalRef };
  });

  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }

  return NextResponse.json({ success: true, ...outcome });
}

export const POST = withMetrics("/api/agent/jobs/[id]/result", handlePOST);
