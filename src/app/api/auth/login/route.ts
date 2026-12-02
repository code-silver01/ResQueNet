import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "@/lib/db/index";
import { seedDatabase } from "@/lib/db/seed";
import {
  verifyPassword,
  signSession,
  getRoleHome,
  getRoleCookieName,
  isHttpsRequest,
  UserRole,
} from "@/lib/auth";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  try {
    await seedDatabase();
    const body = await req.json();
    const role = String(body.role || "").trim() as UserRole;
    const username = String(body.username || "").trim();
    const password = String(body.password || "");

    if (!["citizen", "ngo", "district"].includes(role)) {
      return NextResponse.json({ error: "Invalid role selected" }, { status: 400 });
    }
    if (!username || !password) {
      return NextResponse.json({ error: "Username and password are required" }, { status: 400 });
    }

    const db = await getDbClient();
    const user = await db.get<{
      id: string;
      username: string;
      password_hash: string;
      role: UserRole;
      ngo_id: string | null;
      display_name: string;
    }>("SELECT id, username, password_hash, role, ngo_id, display_name FROM users WHERE username = ?", [
      username,
    ]);

    if (!user || user.role !== role || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json({ error: "Invalid credentials for selected role" }, { status: 401 });
    }

    const token = signSession({
      userId: user.id,
      username: user.username,
      role: user.role,
      ngoId: user.ngo_id,
      displayName: user.display_name,
    });

    const redirectTo = getRoleHome(user.role);
    const res = NextResponse.json({
      success: true,
      redirectTo,
      user: {
        userId: user.id,
        username: user.username,
        role: user.role,
        ngoId: user.ngo_id,
        displayName: user.display_name,
      },
    });

    // Role-scoped httpOnly cookie allows Citizen, NGO & District tabs simultaneously
    res.cookies.set(getRoleCookieName(user.role), token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 12,
      secure: isHttpsRequest(req),
    });

    return res;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export const POST = withMetrics("/api/auth/login", handlePOST);
