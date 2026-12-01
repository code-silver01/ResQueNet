import React from "react";
import { requirePageRole } from "@/lib/auth";
import DashboardClient from "./DashboardClient";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requirePageRole(["citizen", "district"]);
  return <DashboardClient />;
}
