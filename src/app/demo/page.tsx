import React from "react";
import { requirePageRole } from "@/lib/auth";
import DemoClient from "./DemoClient";

export const dynamic = "force-dynamic";

export default async function DemoPage() {
  await requirePageRole(["district"]);
  return <DemoClient />;
}
