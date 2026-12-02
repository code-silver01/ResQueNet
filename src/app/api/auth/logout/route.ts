import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLES,
  SESSION_COOKIE_NAME,
  getRoleCookieName,
  isHttpsRequest,
  UserRole,
} from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  let targetRole: UserRole | null = null;
  try {
    const raw = await req.text();
    if (raw.trim()) {
      const body = JSON.parse(raw);
      if (body.role && ALL_ROLES.includes(body.role)) {
        targetRole = body.role;
      }
    }
  } catch {}

  const res = NextResponse.json({ success: true });
  const cookieOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
    secure: isHttpsRequest(req),
  };

  if (targetRole) {
    res.cookies.set(getRoleCookieName(targetRole), "", cookieOpts);
  } else {
    for (const r of ALL_ROLES) {
      res.cookies.set(getRoleCookieName(r), "", cookieOpts);
    }
    res.cookies.set(SESSION_COOKIE_NAME, "", cookieOpts);
  }
  return res;
}

export const POST = withMetrics("/api/auth/logout", handlePOST);
