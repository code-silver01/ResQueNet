import { NextResponse } from "next/server";
import { SHELTER_REGISTRY_DATA } from "@/lib/registriesData";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handleGET() {
  return NextResponse.json({
    source: "MUNICIPAL_SHELTER_PUBLIC_REGISTRY",
    disclaimer: "SIMULATED DATA - PUBLIC FIELDS ONLY",
    records: SHELTER_REGISTRY_DATA,
  });
}

export const GET = withMetrics("/api/portals/registry/shelters", handleGET);
