import { Router, type NextFunction, type Request, type Response } from "express";
import { describeUserAgent } from "@bizfinder/shared/format";
import type { AccountOverview, EmailCodeStep, SessionUser } from "@bizfinder/shared/types";
import { emailChangeSchema } from "@bizfinder/shared/validation";
import { sql } from "@/config/database";
import { getCurrentUser, requireUser } from "@/lib/auth";
import {
  appOrigin, beginGoogle, finishGoogle, GoogleFlowError, googleConfig, googleReady, safeNext, sameState, STATE_COOKIE, takeState, type GoogleMode,
} from "@/lib/auth/google";
import { verifyPassword } from "@/lib/auth/password";
import { startCode } from "@/lib/auth/email-codes";
import { clearFailures } from "@/lib/auth/login-guard";
import { cancelPendingCodes, createSession, currentSessionId } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { emailState } from "@/lib/mail/email-settings";
import { canReceiveMail, codesOn, sendAlert } from "@/lib/mail/mailer";
import { loginAlertMail } from "@/lib/mail/security-mail";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/middleware";
import { HttpError, handle, notFound, parseBody, queryRecord } from "@/utils/http";

/**
 * Settings → My account: every staff member manages their own email, password, Google sign-in and
 * signed-in devices, and sees the recent activity on their account.
 */
export const accountRouter = Router();
export const ACCOUNT_PAGE = "/admin/settings/account";

/** Sessions are identified to the browser by the start of their stored hash, never by the token. */
const SESSION_ID = /^[0-9a-f]{16}$/;

accountRouter.get("/me/account", handle(async (_req, res): Promise<AccountOverview> => {
  res.setHeader("Cache-Control", "private, no-store");
  const user = await requireUser();
  const current = currentSessionId() ?? "";
  const [[u], sessions, activity, google, settings, email] = await Promise.all([
    sql<{ created_at: Date; last_login_at: Date | null; password_changed_at: Date | null; google_email: string | null; google_linked_at: Date | null }[]>`
      SELECT created_at, last_login_at, password_changed_at, google_email, google_linked_at FROM users WHERE id = ${user.id}`,
    sql<{ id: string; method: "password" | "google"; ip: string | null; user_agent: string | null; created_at: Date; last_seen_at: Date; expires_at: Date }[]>`
      SELECT id, method, host(ip) AS ip, user_agent, created_at, last_seen_at, expires_at
        FROM sessions WHERE user_id = ${user.id} AND expires_at > now()
       ORDER BY (id = ${current}) DESC, last_seen_at DESC LIMIT 50`,
    sql<{ id: string; action: string; summary: string | null; ip: string | null; user_agent: string | null; created_at: Date }[]>`
      SELECT id, action, summary, host(ip) AS ip, user_agent, created_at
        FROM audit_logs WHERE entity_type = 'user' AND entity_id = ${user.id}
       ORDER BY created_at DESC LIMIT 15`,
    googleConfig(),
    getSettings(),
    emailState(),
  ]);
  return {
    user,
    createdAt: u.created_at.toISOString(),
    lastLoginAt: u.last_login_at?.toISOString() ?? null,
    passwordChangedAt: u.password_changed_at?.toISOString() ?? null,
    passwordMinLength: settings["security.passwordMinLength"],
    twoStep: { enabled: email.codes, alerts: email.alerts, emailReachable: canReceiveMail(user.email) },
    google: { available: googleReady(google), email: u.google_email, linkedAt: u.google_linked_at?.toISOString() ?? null },
    sessions: sessions.map((s) => ({
      id: s.id.slice(0, 16), current: s.id === current, method: s.method, ip: s.ip, userAgent: s.user_agent,
      createdAt: s.created_at.toISOString(), lastSeenAt: s.last_seen_at.toISOString(), expiresAt: s.expires_at.toISOString(),
    })),
    activity: activity.map((a) => ({ id: Number(a.id), action: a.action, summary: a.summary, ip: a.ip, userAgent: a.user_agent, createdAt: a.created_at.toISOString() })),
  };
}));

/**
 * Changes the sign-in email. When sign-in codes are on the new address only counts once the code sent to it
 * is entered (/api/auth/code/verify): a typing mistake would otherwise lock the person out for good.
 */
accountRouter.patch("/me/email", rateLimit({ windowMs: 15 * 60_000, max: 10, key: "account-email" }), handle(async (req, res): Promise<{ ok: true; user: SessionUser; code?: EmailCodeStep }> => {
  const user = await requireUser();
  const { email, currentPassword } = parseBody(emailChangeSchema, req);
  const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    throw new HttpError(422, "Your current password is wrong.", "invalid", { currentPassword: "Your current password is wrong." });
  }
  if (email === user.email.toLowerCase()) throw new HttpError(422, "That is already your email address.", "invalid", { email: "That is already your email address." });
  const [taken] = await sql`SELECT 1 FROM users WHERE email = ${email} AND id <> ${user.id}`;
  if (taken) throw new HttpError(422, "Another staff account already uses that email address.", "invalid", { email: "Another staff account already uses that email address." });
  if (await codesOn()) {
    if (!canReceiveMail(email)) throw new HttpError(422, "Use an email address you can open: a code is sent to it.", "invalid", { email: "Use an email address you can open: a code is sent to it." });
    return { ok: true, user, code: await startCode(req, res, { purpose: "email", userId: user.id, email }) };
  }
  try {
    await sql`UPDATE users SET email = ${email}, updated_at = now() WHERE id = ${user.id}`;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new HttpError(422, "Another staff account already uses that email address.", "invalid", { email: "Another staff account already uses that email address." });
    throw err;
  }
  await audit("user.email_changed", { type: "user", id: user.id }, `Changed their email to ${email}`, { email: [user.email, email] });
  await emit("user_changed", { id: user.id });
  return { ok: true, user: { ...user, email } };
}));

accountRouter.delete("/me/sessions/:id", handle(async (req) => {
  const user = await requireUser();
  const id = String(req.params.id);
  if (!SESSION_ID.test(id)) throw notFound("That session has already ended.");
  const rows = await sql<{ user_agent: string | null }[]>`
    DELETE FROM sessions WHERE user_id = ${user.id} AND left(id, 16) = ${id} AND id <> ${currentSessionId() ?? ""}
    RETURNING user_agent`;
  if (!rows.length) throw notFound("That session has already ended.");
  await audit("auth.session_revoked", { type: "user", id: user.id }, `Signed out ${describeUserAgent(rows[0].user_agent).label} remotely`);
  return { ok: true };
}));

accountRouter.post("/me/sessions/sign-out-others", handle(async () => {
  const user = await requireUser();
  const rows = await sql`DELETE FROM sessions WHERE user_id = ${user.id} AND id <> ${currentSessionId() ?? ""} RETURNING 1`;
  await cancelPendingCodes(user.id, sql, "login");
  if (rows.length) await audit("auth.sessions_revoked", { type: "user", id: user.id }, `Signed out of ${rows.length} other device${rows.length === 1 ? "" : "s"}`);
  return { ok: true, count: rows.length };
}));

accountRouter.delete("/me/google", handle(async () => {
  const user = await requireUser();
  const [row] = await sql<{ google_email: string | null }[]>`
    UPDATE users u SET google_sub = NULL, google_email = NULL, google_linked_at = NULL, updated_at = now()
      FROM (SELECT google_email FROM users WHERE id = ${user.id}) old
     WHERE u.id = ${user.id} AND u.google_sub IS NOT NULL
    RETURNING old.google_email`;
  if (row) {
    await audit("user.google_unlinked", { type: "user", id: user.id }, `Disconnected Google account ${row.google_email ?? ""}`.trim());
    await emit("user_changed", { id: user.id });
  }
  return { ok: true };
}));

// --- Sign in with Google ------------------------------------------------------------------------

/** Whether the sign-in page offers "Continue with Google". */
accountRouter.get("/providers", handle(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return { google: googleReady(await googleConfig()) };
}));

const cookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: appOrigin().startsWith("https://"), path: "/api/auth/google" });
const failure = (mode: GoogleMode, reason: string) => (mode === "link" ? `${ACCOUNT_PAGE}?google=${reason}#google` : `/login?error=google_${reason}`);

/** Sends the browser to Google. mode=login (sign-in page) or mode=link (connect Google in My account). */
accountRouter.get("/google/start", rateLimit({ windowMs: 60_000, max: 20, key: "google-start" }), async (req: Request, res: Response, next: NextFunction) => {
  const mode: GoogleMode = req.query.mode === "link" ? "link" : "login";
  res.setHeader("Cache-Control", "no-store");
  try {
    let userId: string | null = null;
    if (mode === "link") {
      const user = await getCurrentUser();
      if (!user) return res.redirect(303, `/login?next=${encodeURIComponent(ACCOUNT_PAGE)}`);
      userId = user.id;
    }
    const { url, state } = await beginGoogle(mode, userId, mode === "login" ? safeNext(req.query.next) : ACCOUNT_PAGE);
    res.cookie(STATE_COOKIE, state, { ...cookieOptions(), maxAge: 10 * 60_000 });
    res.redirect(302, url);
  } catch (err) {
    if (err instanceof GoogleFlowError) return res.redirect(303, failure(mode, err.reason));
    next(err);
  }
});

/** Google sends the browser back here with a one-time code. */
accountRouter.get("/google/callback", async (req: Request, res: Response, next: NextFunction) => {
  const q = queryRecord(req);
  const cookieState = req.cookies?.[STATE_COOKIE] as string | undefined;
  res.clearCookie(STATE_COOKIE, cookieOptions());
  res.setHeader("Cache-Control", "no-store");
  let mode: GoogleMode = "login";
  try {
    const pending = q.state ? await takeState(q.state) : null;
    if (!pending) return res.redirect(303, failure(mode, "expired"));
    mode = pending.mode;
    if (!sameState(q.state, cookieState)) return res.redirect(303, failure(mode, "state"));
    if (q.error) return res.redirect(303, failure(mode, q.error === "access_denied" ? "cancelled" : "google"));
    if (!q.code) return res.redirect(303, failure(mode, "google"));
    const profile = await finishGoogle(q.code, pending);

    if (pending.mode === "link") {
      const user = await getCurrentUser();
      if (!user || user.id !== pending.userId) return res.redirect(303, failure(mode, "session"));
      const [other] = await sql`SELECT 1 FROM users WHERE google_sub = ${profile.sub} AND id <> ${user.id}`;
      if (other) return res.redirect(303, failure(mode, "taken"));
      await sql`
        UPDATE users SET google_sub = ${profile.sub}, google_email = ${profile.email}, google_linked_at = now(), updated_at = now()
         WHERE id = ${user.id}`;
      await audit("user.google_linked", { type: "user", id: user.id }, `Connected Google account ${profile.email ?? ""}`.trim(), { googleEmail: profile.email });
      await emit("user_changed", { id: user.id });
      return res.redirect(303, `${ACCOUNT_PAGE}?google=linked#google`);
    }

    let [u] = await sql<{ id: string; status: string; email: string; full_name: string }[]>`SELECT id, status, email, full_name FROM users WHERE google_sub = ${profile.sub}`;
    if (!u && profile.email && profile.emailVerified && (await googleConfig()).autoLink) {
      // Optional (Settings → Accounts & security): connect on first sign-in when the verified Google email is the staff email.
      [u] = await sql<{ id: string; status: string; email: string; full_name: string }[]>`
        UPDATE users SET google_sub = ${profile.sub}, google_email = ${profile.email}, google_linked_at = now(), updated_at = now()
         WHERE email = ${profile.email} AND google_sub IS NULL
        RETURNING id, status, email, full_name`;
      if (u) {
        await audit("user.google_linked", { type: "user", id: u.id }, `Connected Google account ${profile.email} at sign-in (same email)`, { googleEmail: profile.email, automatic: true }, { userId: u.id });
      }
    }
    if (!u) {
      await audit("auth.google_rejected", null, `Sign-in with a Google account that isn't connected to any staff account (${profile.email ?? "no email"})`, { googleEmail: profile.email }, { userId: null });
      return res.redirect(303, failure(mode, "not_linked"));
    }
    if (u.status !== "active") return res.redirect(303, failure(mode, "suspended"));
    await createSession(res, u.id, "google");
    if (profile.email) await sql`UPDATE users SET google_email = ${profile.email} WHERE id = ${u.id} AND google_email IS DISTINCT FROM ${profile.email}`;
    await clearFailures(u.email);
    await audit("auth.login", { type: "user", id: u.id }, "Signed in with Google", { method: "google" }, { userId: u.id });
    if (canReceiveMail(u.email)) sendAlert(loginAlertMail({ email: u.email, fullName: u.full_name }, "google"));
    return res.redirect(303, safeNext(pending.next));
  } catch (err) {
    if (err instanceof GoogleFlowError) {
      console.warn(`[google] ${mode}: ${err.message}`);
      return res.redirect(303, failure(mode, err.reason));
    }
    next(err);
  }
});
