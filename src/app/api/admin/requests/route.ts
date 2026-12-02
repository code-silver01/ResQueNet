import { NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET() {
  await seedDatabase();
  const db = await getDbClient();
  const requests = await db.all(`
    SELECT r.*, i.incident_type, i.people_count, i.location_text, i.priority_score
    FROM requests r
    LEFT JOIN incidents i ON r.incident_id = i.id
    ORDER BY r.created_at DESC
  `);

  return NextResponse.json({ requests });
}

export const GET = withMetrics("/api/admin/requests", handleGET);
