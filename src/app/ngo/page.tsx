import React from "react";
import { requirePageRole } from "@/lib/auth";
import NgoClient from "./NgoClient";

export const dynamic = "force-dynamic";

export default async function NgoPage() {
  const session = await requirePageRole(["ngo"]);
  return <NgoClient ngoId={session.ngoId || "NGO1"} />;
}
