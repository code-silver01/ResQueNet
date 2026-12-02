import { NextResponse } from "next/server";
import { HOSPITAL_REGISTRY_DATA } from "@/lib/registriesData";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET() {
  return NextResponse.json({
    source: "HOSPITAL_PATIENT_LOCATOR_REGISTRY",
    disclaimer: "SIMULATED DATA - NO SENSITIVE MEDICAL FIELDS",
    records: HOSPITAL_REGISTRY_DATA,
  });
}

export const GET = withMetrics("/api/portals/registry/hospitals", handleGET);
