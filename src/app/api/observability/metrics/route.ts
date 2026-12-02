import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { seedDatabase } from "@/lib/db/seed";
import { getObservabilityMetrics } from "@/lib/observability/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Returns aggregated real-time operational metrics derived strictly from SQLite
 * (`api_request_metrics` and `devices.last_seen_at`).
 * Deliberately NOT wrapped with `withMetrics` so polling never self-instruments.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, ["district", "ngo", "citizen"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();

  const windowParam = req.nextUrl.searchParams.get("window");
  const parsedWindow = windowParam ? parseInt(windowParam, 10) : 60;
  const windowMinutes = Number.isFinite(parsedWindow) && parsedWindow > 0 ? parsedWindow : 60;

  const metrics = await getObservabilityMetrics(windowMinutes);

  return NextResponse.json(metrics, {
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
