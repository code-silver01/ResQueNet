import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen", "district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  const db = await getDbClient();

  const incidents = await db.all("SELECT * FROM incidents ORDER BY created_at DESC");
  const requests = await db.all("SELECT * FROM requests ORDER BY created_at DESC");
  const steps = await db.all("SELECT * FROM agent_steps ORDER BY ts ASC");
  const resources = await db.all("SELECT * FROM resources");

  return NextResponse.json({
    incidents,
    requests,
    steps,
    resources,
  });
}
