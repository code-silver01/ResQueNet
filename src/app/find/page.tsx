import React from "react";
import { requirePageRole } from "@/lib/auth";
import FindClient from "./FindClient";

export const dynamic = "force-dynamic";

export default async function FindPage() {
  await requirePageRole(["citizen", "ngo", "district"]);
  return <FindClient />;
}
