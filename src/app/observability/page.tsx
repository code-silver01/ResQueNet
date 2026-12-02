import React from "react";
import { requirePageRole } from "@/lib/auth";
import ObservabilityClient from "./ObservabilityClient";

export const dynamic = "force-dynamic";

export default async function ObservabilityPage() {
  await requirePageRole(["district", "ngo", "citizen"]);
  return <ObservabilityClient />;
}
