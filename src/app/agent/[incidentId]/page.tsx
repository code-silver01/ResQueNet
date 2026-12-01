import React from "react";
import { requirePageRole } from "@/lib/auth";
import AgentClient from "./AgentClient";

export const dynamic = "force-dynamic";

export default async function AgentPage({
  params,
}: {
  params: Promise<{ incidentId: string }>;
}) {
  await requirePageRole(["citizen"]);
  return <AgentClient params={params} />;
}
