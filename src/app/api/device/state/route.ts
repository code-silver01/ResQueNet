import { NextRequest, NextResponse } from "next/server";
import { seedDatabase } from "@/lib/db/seed";
import { authenticateDevice } from "@/lib/auth";
import { getDeviceStateForNgo } from "@/lib/coordination";
import { checkRateLimit } from "@/lib/rateLimit";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  await seedDatabase();
  const auth = await authenticateDevice(req);
  if ("error" in auth) return auth.error;

  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`device:${auth.device.id}:${ip}`, 90, 10_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const state = await getDeviceStateForNgo(auth.device.id, auth.device.ngo_id);
  return NextResponse.json(state);
}

export const GET = withMetrics("/api/device/state", handleGET);
