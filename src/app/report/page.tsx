import React from "react";
import { requirePageRole } from "@/lib/auth";
import ReportClient from "./ReportClient";

export const dynamic = "force-dynamic";

export default async function ReportPage() {
  await requirePageRole(["citizen"]);
  return <ReportClient />;
}
