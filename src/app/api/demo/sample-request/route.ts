import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { createBroadcastRequest } from "@/lib/coordination";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  const auth = await requireApiRole(req, ["district"]);
  if ("error" in auth) return auth.error;

  const created = await createBroadcastRequest({
    incident_type: "flood",
    emergency_type: "water_rescue, medical",
    headcount: 4,
    location_text: "Near Flooded Road Sector 5",
    needs: ["water_rescue", "medical", "mobility_assistance", "shelter"],
    mobility_assistance_count: 1,
    mobility_needs: "1 person requires wheelchair / non-ambulatory evacuation",
    injuries_text: "2 injured (1 elderly non-ambulatory with hypertension, 1 laceration)",
    hazards: "Rising floodwater across roadway, passenger vehicles submerged.",
    medical_consent: true,
    raw_text:
      "Preset demo flood/medical distress: 4 people stranded near Flooded Road Sector 5, 2 injured, 1 requiring wheelchair assistance.",
    citizen_user_id: "u-citizen1",
    actor: `demo:${auth.session.username}`,
  });

  return NextResponse.json({
    success: true,
    ...created,
  });
}

export const POST = withMetrics("/api/demo/sample-request", handlePOST);
