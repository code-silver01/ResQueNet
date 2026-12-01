import React, { Suspense } from "react";
import { requirePageRole } from "@/lib/auth";
import CitizenClient from "./CitizenClient";

export const dynamic = "force-dynamic";

export default async function CitizenPage() {
  const session = await requirePageRole(["citizen"]);
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading Citizen Portal...</div>}>
      <CitizenClient displayName={session.displayName} />
    </Suspense>
  );
}
