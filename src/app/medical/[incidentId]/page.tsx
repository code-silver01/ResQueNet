import React from "react";
import { requirePageRole } from "@/lib/auth";
import MedicalClient from "./MedicalClient";

export const dynamic = "force-dynamic";

export default async function MedicalPage({
  params,
}: {
  params: Promise<{ incidentId: string }>;
}) {
  await requirePageRole(["citizen", "ngo"]);
  return <MedicalClient params={params} />;
}
