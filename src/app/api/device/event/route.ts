import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { authenticateDevice } from "@/lib/auth";
import { insertRequestEvent } from "@/lib/coordination";
import { checkRateLimit } from "@/lib/rateLimit";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  await seedDatabase();
  const auth = await authenticateDevice(req);
  if ("error" in auth) return auth.error;

  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`device-evt:${auth.device.id}:${ip}`, 30, 10_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const type = String(body.type || "").trim();
  if (!["packet_formed", "radio_probe"].includes(type)) {
    return NextResponse.json(
      { error: "Invalid event type; expected packet_formed or radio_probe" },
      { status: 400 }
    );
  }

  const requestId = String(body.request_id || "DEVICE").trim();
  const detail = String(body.detail || "").slice(0, 1000);

  const db = await getDbClient();
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await insertRequestEvent(
      tx,
      requestId,
      `device:${auth.device.id}`,
      type,
      detail || `${type} reported by ${auth.device.ngo_id} hardware box`,
      nowIso
    );
  });

  return NextResponse.json({ success: true, ts: nowIso });
}

export const POST = withMetrics("/api/device/event", handlePOST);
