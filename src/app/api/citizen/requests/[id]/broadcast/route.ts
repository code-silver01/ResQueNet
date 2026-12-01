import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { broadcastExistingRequest } from "@/lib/coordination";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(req, ["citizen"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const result = await broadcastExistingRequest(id, auth.session.username);

  if (!result.ok) {
    return NextResponse.json({ success: false, error: result.error }, { status: result.statusCode });
  }

  return NextResponse.json({ success: true, ...result });
}
