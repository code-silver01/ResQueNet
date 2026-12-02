import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { authenticateAgent } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  const authErr = authenticateAgent(req);
  if (authErr) return authErr;

  await seedDatabase();
  const db = await getDbClient();

  let body: Record<string, unknown> = {};
  try {
    const raw = await req.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Optional status check for an already-claimed job waiting on approval
  if (body.jobId) {
    const job = await db.get<Record<string, unknown>>(
      "SELECT id, request_id, ngo_id, status, approved_at, portal_ref FROM automation_jobs WHERE id = ?",
      [String(body.jobId)]
    );
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    return NextResponse.json({
      claimed: false,
      job: {
        ...job,
        approved: Boolean(job.approved_at),
      },
    });
  }

  const claimed = await db.transaction(async (tx) => {
    const pending = await tx.get<{ id: string; request_id: string; ngo_id: string; log: string }>(
      "SELECT id, request_id, ngo_id, log FROM automation_jobs WHERE status = 'PENDING' ORDER BY ts ASC LIMIT 1"
    );
    if (!pending) return null;

    const nowIso = new Date().toISOString();
    const upd = await tx.run(
      "UPDATE automation_jobs SET status = 'RUNNING' WHERE id = ? AND status = 'PENDING'",
      [pending.id]
    );
    if (upd.changes !== 1) return null;

    let logs: Array<Record<string, unknown>> = [];
    try {
      logs = JSON.parse(pending.log || "[]");
    } catch {}
    logs.push({
      ts: nowIso,
      step: "JOB_CLAIMED",
      detail: "Standalone Playwright worker claimed job and started Chromium",
    });

    await tx.run("UPDATE automation_jobs SET log = ? WHERE id = ?", [
      JSON.stringify(logs),
      pending.id,
    ]);

    const request = await tx.get<Record<string, unknown>>("SELECT * FROM requests WHERE id = ?", [
      pending.request_id,
    ]);
    const incident = request?.incident_id
      ? (await tx.get<Record<string, unknown>>("SELECT * FROM incidents WHERE id = ?", [
          request.incident_id,
        ])) || null
      : null;
    const resources = await tx.all<Record<string, unknown>>("SELECT * FROM resources");
    const ngo = await tx.get<Record<string, unknown>>("SELECT * FROM ngos WHERE id = ?", [
      pending.ngo_id,
    ]);
    let medicalProfile: Record<string, unknown> | null = null;
    if (request && Number(request.medical_consent) === 1) {
      medicalProfile =
        (await tx.get<Record<string, unknown>>("SELECT * FROM medical_profiles WHERE id = 'mp1'")) ||
        null;
    }

    return {
      job: { id: pending.id, request_id: pending.request_id, ngo_id: pending.ngo_id, status: "RUNNING" },
      request,
      incident,
      resources,
      ngo,
      medicalProfile,
    };
  });

  if (!claimed) {
    return NextResponse.json({ claimed: false, job: null });
  }

  return NextResponse.json({ claimed: true, ...claimed });
}

export const POST = withMetrics("/api/agent/jobs/claim", handlePOST);
