import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import type { Role, UserStatus } from "@bizfinder/shared/constants";
import type { SessionUser } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { getSettings } from "@/lib/settings";
import { requestIp, requestState, requestUserAgent } from "@/lib/request";
import { mediaUrl } from "@/lib/media";

export const SESSION_COOKIE = "bizfinder_session";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const secureCookies = () => (process.env.APP_URL ?? "").startsWith("https://");

export async function createSession(res: Response, userId: string, method: "password" | "google" = "password") {
  const token = randomBytes(32).toString("base64url");
  const days = (await getSettings())["security.sessionDays"];
  const expires = new Date(Date.now() + days * 86_400_000);
  await sql`
    INSERT INTO sessions (id, user_id, expires_at, ip, user_agent, method)
    VALUES (${hashToken(token)}, ${userId}, ${expires}, ${requestIp()}, ${requestUserAgent()}, ${method})`;
  await sql`UPDATE users SET last_login_at = now() WHERE id = ${userId}`;
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", expires });
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (token) await sql`DELETE FROM sessions WHERE id = ${hashToken(token)}`;
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

/** The stored id of this request's session (the hash of its cookie token), or null. */
export function currentSessionId(): string | null {
  const req = requestState()?.req;
  const token = (req?.cookies?.[SESSION_COOKIE] as string | undefined) ?? (req ? bearer(req) : undefined);
  return token ? hashToken(token) : null;
}

/** Signs a user out everywhere (after a password reset or suspension), optionally keeping this session. */
export async function revokeUserSessions(userId: string, keepCurrent = false) {
  const token = keepCurrent ? (requestState()?.req.cookies?.[SESSION_COOKIE] as string | undefined) : undefined;
  if (token) await sql`DELETE FROM sessions WHERE user_id = ${userId} AND id <> ${hashToken(token)}`;
  else await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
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
  region_scope: string[]; must_change_password: boolean; last_seen_at: Date; avatar_id: string | null;
};

async function loadUser(req: Request): Promise<SessionUser | null> {
  const token = (req.cookies?.[SESSION_COOKIE] as string | undefined) ?? bearer(req);
  if (!token) return null;
  const id = hashToken(token);
  const [row] = await sql<Row[]>`
    SELECT u.id, u.email, u.full_name, u.role, u.status, u.category_scope, u.region_scope, u.must_change_password, u.avatar_id, s.last_seen_at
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
    avatarUrl: mediaUrl(row.avatar_id),
    avatarThumbUrl: mediaUrl(row.avatar_id, "thumb"),
  };
}

/** Lets scripts and other services call the API with "Authorization: Bearer <session token>". */
function bearer(req: Request) {
  const h = req.get("authorization");
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : undefined;
}

// --- Sign-in throttling --------------------------------------------------------

/**
 * Failed sign-ins in the last 15 minutes: an account pauses after "Failed sign-ins before a pause"
 * (Settings → Accounts & security), one address after five times that across accounts. Also says how
 * many tries the account has left and when a pause ends.
 */
export async function loginThrottle(email: string) {
  const ip = requestIp();
  const max = (await getSettings())["security.maxLoginAttempts"];
  const [row] = await sql<{ by_email: number; by_ip: number; first_email: Date | null; first_ip: Date | null }[]>`
    SELECT count(*) FILTER (WHERE email = ${email})::int AS by_email,
           count(*) FILTER (WHERE ip IS NOT DISTINCT FROM ${ip}::inet)::int AS by_ip,
           min(created_at) FILTER (WHERE email = ${email}) AS first_email,
           min(created_at) FILTER (WHERE ip IS NOT DISTINCT FROM ${ip}::inet) AS first_ip
      FROM login_attempts
     WHERE success = false AND created_at > now() - interval '15 minutes'`;
  const byEmail = row.by_email >= max;
  const blocked = byEmail || row.by_ip >= max * 5;
  // The pause ends when the oldest failure in the window is 15 minutes old.
  const first = byEmail ? row.first_email : row.first_ip;
  const minutes = first ? Math.max(1, Math.ceil((first.getTime() + 15 * 60_000 - Date.now()) / 60_000)) : 15;
  return { blocked, remaining: Math.max(0, max - row.by_email), minutes };
}

export async function isLoginThrottled(email: string) {
  return (await loginThrottle(email)).blocked;
}

export async function recordLoginAttempt(email: string, success: boolean) {
  await sql`INSERT INTO login_attempts (email, ip, success) VALUES (${email}, ${requestIp()}, ${success})`;
  if (success) await sql`DELETE FROM login_attempts WHERE email = ${email} AND success = false`;
}
