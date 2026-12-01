import React from "react";
import { requirePageRole } from "@/lib/auth";
import DistrictClient from "./DistrictClient";

export const dynamic = "force-dynamic";

export default async function DistrictPage() {
  const session = await requirePageRole(["district"]);
  return <DistrictClient displayName={session.displayName} />;
}
