import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { requireApiRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, ["citizen", "ngo", "district"]);
  if ("error" in auth) return auth.error;

  await seedDatabase();
  const db = await getDbClient();
  const reports = await db.all("SELECT * FROM missing_reports ORDER BY created_at DESC");
  return NextResponse.json({ reports });
}
