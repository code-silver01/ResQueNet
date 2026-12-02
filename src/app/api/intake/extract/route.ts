import { NextRequest, NextResponse } from "next/server";
import { extractIncidentWithGemini } from "@/lib/gemini";
import { requireApiRole } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  try {
    const { text } = await req.json();
    if (!text || text.trim().length < 5) {
      return NextResponse.json({ error: "Please enter a descriptive disaster report." }, { status: 400 });
    }

    const extraction = await extractIncidentWithGemini(text);
    return NextResponse.json({ success: true, incident: extraction });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/intake/extract", handlePOST);
