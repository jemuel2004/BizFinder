import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import type { Role, UserStatus } from "@bizfinder/shared/constants";
import type { SessionUser } from "@bizfinder/shared/types";
import { sql, type Db } from "@/config/database";
import { getSettings } from "@/lib/settings";
import { requestIp, requestState, requestUserAgent } from "@/lib/request";
import { mediaUrl } from "@/lib/media";

/** The cookie's name before sessions moved to the `__Host-` prefix; still read, so nobody is signed out by the change. */
export const LEGACY_SESSION_COOKIE = "bizfinder_session";
const HOST_SESSION_COOKIE = "__Host-bizfinder_session";

/** The site runs on https (APP_URL): cookies are Secure, and carry the `__Host-` prefix. */
export const secureCookies = () => (process.env.APP_URL ?? "").trim().startsWith("https://");

/**
 * `__Host-` cookies must be Secure, sent to the whole site (Path=/) and set by the site itself (no
 * Domain), so no other site or subdomain can plant or overwrite one. They need https.
 */
export const sessionCookieName = () => (secureCookies() ? HOST_SESSION_COOKIE : LEGACY_SESSION_COOKIE);

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The session token the request carries, in either cookie (or as a bearer token, see bearer()). */
function sessionToken(req: Request): string | undefined {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  return cookies[HOST_SESSION_COOKIE] ?? cookies[LEGACY_SESSION_COOKIE];
}

/** Whether the request carries a session cookie (signed in or not): see the origin check. */
export const hasSessionCookie = (req: Request) => sessionToken(req) !== undefined;

/**
 * Starts a session and sets its cookie. Any session the request came with is ended first, so a
 * session id planted in someone's browser before they sign in never becomes a signed-in one.
 */
export async function createSession(res: Response, userId: string, method: "password" | "google" = "password", db: Db = sql) {
  const req = requestState()?.req;
  const previous = req ? sessionToken(req) : undefined;
  if (previous) await db`DELETE FROM sessions WHERE id = ${hashToken(previous)}`;
  const token = randomBytes(32).toString("base64url");
  const days = (await getSettings())["security.sessionDays"];
  const expires = new Date(Date.now() + days * 86_400_000);
  await db`
    INSERT INTO sessions (id, user_id, expires_at, ip, user_agent, method)
    VALUES (${hashToken(token)}, ${userId}, ${expires}, ${requestIp()}, ${requestUserAgent()}, ${method})`;
  await db`UPDATE users SET last_login_at = now() WHERE id = ${userId}`;
  const name = sessionCookieName();
  res.cookie(name, token, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", expires });
  if (name !== LEGACY_SESSION_COOKIE && req?.cookies?.[LEGACY_SESSION_COOKIE]) res.clearCookie(LEGACY_SESSION_COOKIE, { path: "/" });
}

export async function destroySession(req: Request, res: Response) {
  const token = sessionToken(req);
  if (token) await sql`DELETE FROM sessions WHERE id = ${hashToken(token)}`;
  res.clearCookie(LEGACY_SESSION_COOKIE, { path: "/" });
  if (secureCookies()) res.clearCookie(HOST_SESSION_COOKIE, { path: "/", secure: true, httpOnly: true, sameSite: "lax" });
}

/** The stored id of this request's session (the hash of its cookie token), or null. */
export function currentSessionId(): string | null {
  const req = requestState()?.req;
  const token = req ? (sessionToken(req) ?? bearer(req)) : undefined;
  return token ? hashToken(token) : null;
}

/** Ends sign-ins (and changes of the sign-in email) of a user that still wait for the code sent by email. */
export async function cancelPendingCodes(userId: string, db: Db = sql, only?: "login" | "email") {
  await db`
    UPDATE email_codes SET used_at = now(), payload = '{}'
     WHERE user_id = ${userId} AND used_at IS NULL AND (${only ?? null}::text IS NULL OR purpose = ${only ?? null}::text)`;
}

/**
 * Signs a user out everywhere (after a password change or reset, or a suspension), optionally keeping
 * this session. Sign-ins of theirs that wait for an email code end too.
 */
export async function revokeUserSessions(userId: string, keepCurrent = false) {
  const current = keepCurrent ? currentSessionId() : null;
  if (current) await sql`DELETE FROM sessions WHERE user_id = ${userId} AND id <> ${current}`;
  else await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
  await cancelPendingCodes(userId);
}

/** The signed-in staff member for this request, or null. Loaded once per request. */
export function getCurrentUser(): Promise<SessionUser | null> {
  const state = requestState();
  if (!state) return Promise.resolve(null);
  state.user ??= loadUser(state.req);
  return state.user;
}

type Row = {
  id: string; email: string; full_name: string; role: Role; status: UserStatus; category_scope: number[];
  region_scope: string[]; must_change_password: boolean; last_seen_at: Date; avatar_id: string | null; method: "password" | "google";
};

async function loadUser(req: Request): Promise<SessionUser | null> {
  const token = sessionToken(req) ?? bearer(req);
  if (!token) return null;
  const id = hashToken(token);
  const [row] = await sql<Row[]>`
    SELECT u.id, u.email, u.full_name, u.role, u.status, u.category_scope, u.region_scope, u.must_change_password, u.avatar_id, s.last_seen_at, s.method
      FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ${id} AND s.expires_at > now()`;
  if (!row || row.status !== "active") return null;
  if (Date.now() - row.last_seen_at.getTime() > 5 * 60_000) sql`UPDATE sessions SET last_seen_at = now() WHERE id = ${id}`.catch(() => {});
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    categoryScope: row.category_scope ?? [],
    regionScope: row.region_scope ?? [],
    mustChangePassword: row.must_change_password,
    signInMethod: row.method,
    avatarUrl: mediaUrl(row.avatar_id),
    avatarThumbUrl: mediaUrl(row.avatar_id, "thumb"),
  };
}

/** Lets scripts and other services call the API with "Authorization: Bearer <session token>". */
function bearer(req: Request) {
  const h = req.get("authorization");
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : undefined;
}
