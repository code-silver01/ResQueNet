import crypto from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest, NextResponse } from "next/server";
import { getDbClient } from "./db/index";

export type UserRole = "citizen" | "ngo" | "district";

export interface SessionPayload {
  userId: string;
  username: string;
  role: UserRole;
  ngoId: string | null;
  displayName: string;
  exp: number;
}

export const ALL_ROLES: UserRole[] = ["citizen", "ngo", "district"];
export const SESSION_COOKIE_NAME = "resqnet_session";
const SESSION_TTL_SEC = 60 * 60 * 12; // 12 hours

export function getRoleCookieName(role: UserRole): string {
  return `${SESSION_COOKIE_NAME}_${role}`;
}

const globalForAuth = globalThis as unknown as {
  __resqnetFallbackSecret?: string;
};

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (!globalForAuth.__resqnetFallbackSecret) {
    globalForAuth.__resqnetFallbackSecret = crypto.randomBytes(32).toString("hex");
    if (process.env.NODE_ENV === "production") {
      console.warn("[AUTH] SESSION_SECRET not set; using ephemeral per-process secret.");
    }
  }
  return globalForAuth.__resqnetFallbackSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, "hex");
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function signSession(payload: Omit<SessionPayload, "exp">): string {
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (!["citizen", "ngo", "district"].includes(parsed.role)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getRoleHome(role: UserRole): string {
  switch (role) {
    case "citizen":
      return "/citizen";
    case "ngo":
      return "/ngo";
    case "district":
      return "/district";
  }
}

function findSessionFromStore(
  getCookie: (name: string) => string | undefined,
  preferredRoles: UserRole[]
): { matched: SessionPayload | null; anyOther: SessionPayload | null } {
  let matched: SessionPayload | null = null;
  let anyOther: SessionPayload | null = null;

  for (const role of preferredRoles) {
    const parsed = verifySessionToken(getCookie(getRoleCookieName(role)));
    if (parsed && parsed.role === role) {
      matched = parsed;
      break;
    }
  }

  if (!matched) {
    for (const role of ALL_ROLES) {
      if (preferredRoles.includes(role)) continue;
      const parsed = verifySessionToken(getCookie(getRoleCookieName(role)));
      if (parsed) {
        anyOther = parsed;
        break;
      }
    }
  }

  // Fallback to legacy single cookie name if present
  if (!matched && !anyOther) {
    const legacy = verifySessionToken(getCookie(SESSION_COOKIE_NAME));
    if (legacy) {
      if (preferredRoles.includes(legacy.role)) {
        matched = legacy;
      } else {
        anyOther = legacy;
      }
    }
  }

  return { matched, anyOther };
}

export async function getServerSessionForRoles(roles: UserRole[] = ALL_ROLES): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const { matched } = findSessionFromStore((name) => cookieStore.get(name)?.value, roles);
  return matched;
}

export async function requirePageRole(allowed: UserRole[]): Promise<SessionPayload> {
  const cookieStore = await cookies();
  const { matched, anyOther } = findSessionFromStore((name) => cookieStore.get(name)?.value, allowed);

  if (matched) return matched;
  if (anyOther) {
    redirect(`${getRoleHome(anyOther.role)}?forbidden=1`);
  }
  redirect("/login");
}

export async function requireApiRole(
  req: NextRequest,
  allowed: UserRole[]
): Promise<{ session: SessionPayload } | { error: NextResponse }> {
  const { matched, anyOther } = findSessionFromStore((name) => req.cookies.get(name)?.value, allowed);

  if (matched) {
    return { session: matched };
  }
  if (anyOther) {
    return {
      error: NextResponse.json(
        { error: `Forbidden: requires role ${allowed.join(" or ")}` },
        { status: 403 }
      ),
    };
  }
  return { error: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
}

export function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.nextUrl.protocol === "https:";
}

export function enforceHttpsIfConfigured(req: NextRequest): NextResponse | null {
  if (process.env.FORCE_HTTPS === "true" && !isHttpsRequest(req)) {
    return NextResponse.json({ error: "HTTPS required" }, { status: 403 });
  }
  return null;
}

export async function authenticateDevice(req: NextRequest): Promise<
  | { device: { id: string; ngo_id: string } }
  | { error: NextResponse }
> {
  const httpsCheck = enforceHttpsIfConfigured(req);
  if (httpsCheck) return { error: httpsCheck };

  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    return { error: NextResponse.json({ error: "Missing Bearer device token" }, { status: 401 }) };
  }
  const token = auth.slice(7).trim();
  if (!token || token.length < 8) {
    return { error: NextResponse.json({ error: "Invalid device token" }, { status: 401 }) };
  }

  const tokenHash = hashToken(token);
  const db = await getDbClient();
  const row = await db.get<{ id: string; ngo_id: string }>(
    "SELECT id, ngo_id FROM devices WHERE token_hash = ?",
    [tokenHash]
  );

  if (!row) {
    return { error: NextResponse.json({ error: "Unknown device token" }, { status: 401 }) };
  }

  // Record authenticated device activity non-blockingly for all device endpoints
  try {
    await db.run("UPDATE devices SET last_seen_at = ? WHERE id = ?", [
      new Date().toISOString(),
      row.id,
    ]);
  } catch {
    // Telemetry timestamp update must never fail device authentication
  }

  return { device: row };
}

export function authenticateAgent(req: NextRequest): NextResponse | null {
  const httpsCheck = enforceHttpsIfConfigured(req);
  if (httpsCheck) return httpsCheck;

  const expected = process.env.AGENT_TOKEN?.trim();
  if (!expected) {
    return NextResponse.json({ error: "AGENT_TOKEN not configured on server" }, { status: 500 });
  }

  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Missing Bearer agent token" }, { status: 401 });
  }
  const provided = auth.slice(7).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Invalid agent token" }, { status: 403 });
  }
  return null;
}
