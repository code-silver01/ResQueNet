import { NextRequest, NextResponse } from "next/server";
import { ALL_ROLES, getRoleCookieName, verifySessionToken, SessionPayload, UserRole } from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

function inferRoleFromPath(pathParam: string): UserRole | null {
  if (pathParam.startsWith("/ngo")) return "ngo";
  if (pathParam.startsWith("/district") || pathParam.startsWith("/demo")) return "district";
  if (
    pathParam.startsWith("/citizen") ||
    pathParam.startsWith("/report") ||
    pathParam.startsWith("/dashboard") ||
    pathParam.startsWith("/agent") ||
    pathParam.startsWith("/medical") ||
    pathParam.startsWith("/find")
  ) {
    return "citizen";
  }
  return null;
}

async function handleGET(req: NextRequest) {
  const pathParam = req.nextUrl.searchParams.get("path") || "";
  const preferredRole = inferRoleFromPath(pathParam);

  const sessions: Partial<Record<UserRole, SessionPayload>> = {};
  for (const role of ALL_ROLES) {
    const parsed = verifySessionToken(req.cookies.get(getRoleCookieName(role))?.value);
    if (parsed) {
      sessions[role] = parsed;
    }
  }

  const activeUser =
    (preferredRole && sessions[preferredRole]) ||
    sessions.citizen ||
    sessions.ngo ||
    sessions.district ||
    null;

  if (!activeUser) {
    return NextResponse.json({ authenticated: false, user: null, activeRoles: [] });
  }

  return NextResponse.json({
    authenticated: true,
    user: activeUser,
    activeRoles: Object.keys(sessions),
  });
}

export const GET = withMetrics("/api/auth/me", handleGET);
