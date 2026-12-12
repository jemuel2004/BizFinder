/**
 * Six-digit codes sent by email: the second step of a sign-in, and of changing the email someone signs
 * in with.
 *
 * What waits for its code is remembered in the database and tied to the browser it started in by a
 * random token in an HttpOnly cookie. The database keeps only hashes, and the code's hash covers the
 * token: a stolen code is useless in another browser, and the database alone does not reveal a code.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import type { EmailCodePurpose, EmailCodeStep } from "@bizfinder/shared/types";
import { sql, type Db } from "@/config/database";
import { MailError, sendMail } from "@/lib/mail/mailer";
import { codeMail } from "@/lib/mail/security-mail";
import { HttpError } from "@/utils/http";
import { getCurrentUser, secureCookies } from "./session";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const cookieName = () => (secureCookies() ? "__Host-bizfinder_code" : "bizfinder_code");
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** How long a code works, and how long a sign-in waits for one altogether. */
export const CODE_MINUTES = 10;
const WAIT_MINUTES = 30;
/** Wrong codes before a new one is needed. (At sign-in they also count as failed sign-ins: see login-guard.ts.) */
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const MAX_SENDS = 5;
/** Codes sent to one address in half an hour, however many sign-ins are started: so an inbox cannot be flooded. */
const MAX_SENDS_PER_ADDRESS = 10;

export interface PendingCode {
  id: string;
  token: string;
  purpose: EmailCodePurpose;
  userId: string;
  /** Where the code goes; null while the account has no address that can receive one. */
  email: string | null;
  payload: Record<string, unknown>;
  sends: number;
  /** Seconds since the last code was sent; null before the first. */
  sentAgo: number | null;
}

type Row = { id: string; purpose: EmailCodePurpose; user_id: string; email: string | null; payload: Record<string, unknown> | null; sends: number; sent_ago: number | null };

const toPending = (row: Row, token: string): PendingCode => ({
  id: row.id, token, purpose: row.purpose, userId: row.user_id, email: row.email, payload: row.payload ?? {}, sends: row.sends, sentAgo: row.sent_ago,
});

/** Nothing (or nothing any more) waits for a code in this browser. */
export const codeGone = () => new HttpError(400, "That took too long, or the code was already used. Please start again.", "code_gone");

/** What the website needs to ask for the code. */
export const stepOf = (pending: PendingCode): EmailCodeStep => ({
  purpose: pending.purpose,
  email: pending.email,
  expiresIn: pending.sentAgo === null ? 0 : Math.max(0, CODE_MINUTES * 60 - pending.sentAgo),
  resendIn: pending.sentAgo === null ? 0 : Math.max(0, RESEND_SECONDS - pending.sentAgo),
});

const cookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: secureCookies(), path: "/" });
const tokenOf = (req: Request) => (req.cookies?.[cookieName()] as string | undefined) ?? undefined;

/** The sign-in or change that waits for a code in this browser. */
export async function pendingCode(req: Request): Promise<PendingCode | null> {
  const token = tokenOf(req);
  if (!token || !TOKEN_RE.test(token)) return null;
  const [row] = await sql<Row[]>`
    SELECT id, purpose, user_id, email, payload, sends, floor(extract(epoch FROM now() - sent_at))::int AS sent_ago
      FROM email_codes
     WHERE id = ${sha256(token)} AND used_at IS NULL AND created_at > now() - make_interval(mins => ${WAIT_MINUTES})`;
  if (!row) return null;
  // Changing the sign-in email belongs to a session; a sign-in happens before there is one.
  if (row.purpose === "email" && row.user_id !== (await getCurrentUser())?.id) return null;
  return toPending(row, token);
}

export function clearCodeCookie(res: Response) {
  res.clearCookie(cookieName(), cookieOptions());
}

/** Gives up whatever waits for a code in this browser. */
export async function cancelCode(req: Request, res: Response) {
  const token = tokenOf(req);
  if (!token) return;
  // Kept (without its details) until it is purged: the codes sent to an address still count.
  if (TOKEN_RE.test(token)) await sql`UPDATE email_codes SET used_at = now(), payload = '{}' WHERE id = ${sha256(token)} AND used_at IS NULL`;
  clearCodeCookie(res);
}

/** Sends a new code for what waits in this browser; any earlier code stops working. */
async function deliver(pending: PendingCode): Promise<PendingCode> {
  if (!pending.email) throw codeGone();
  const [recent] = await sql<{ n: number }[]>`
    SELECT coalesce(sum(sends), 0)::int AS n FROM email_codes WHERE email = ${pending.email} AND created_at > now() - interval '30 minutes'`;
  if (recent.n >= MAX_SENDS_PER_ADDRESS) {
    throw new HttpError(429, "Too many codes were sent to this email address. Please try again in half an hour.", "too_many_codes", undefined, 30 * 60);
  }
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  // Saved first, so a code never reaches an inbox before it works.
  await sql`
    UPDATE email_codes SET code_hash = ${sha256(`${pending.token}.${code}`)}, attempts = 0, sends = sends + 1, sent_at = now()
     WHERE id = ${pending.id}`;
  try {
    const [user] = await sql<{ full_name: string }[]>`SELECT full_name FROM users WHERE id = ${pending.userId}`;
    await sendMail(await codeMail({ email: pending.email, fullName: user?.full_name ?? "" }, code, pending.purpose, CODE_MINUTES));
  } catch (err) {
    await sql`UPDATE email_codes SET code_hash = NULL, sent_at = NULL, sends = greatest(sends - 1, 0) WHERE id = ${pending.id}`;
    console.error(`[mail] a code could not be sent: ${err instanceof MailError ? err.message : `unexpected ${(err as Error)?.name ?? "error"}`}`);
    throw new HttpError(503, "We couldn't send the code by email. Please try again in a few minutes.", "email_failed");
  }
  return { ...pending, sends: pending.sends + 1, sentAgo: 0 };
}

interface NewCode {
  purpose: EmailCodePurpose;
  userId: string;
  email: string | null;
  payload?: Record<string, unknown>;
}

/** Starts waiting for a code in this browser, and sends it (unless there is no address to send it to yet). */
export async function startCode(req: Request, res: Response, input: NewCode): Promise<EmailCodeStep> {
  await cancelCode(req, res);
  const token = randomBytes(32).toString("base64url");
  const [row] = await sql<Row[]>`
    INSERT INTO email_codes (id, purpose, user_id, email, payload)
    VALUES (${sha256(token)}, ${input.purpose}, ${input.userId}, ${input.email}, ${sql.json((input.payload ?? {}) as never)})
    RETURNING id, purpose, user_id, email, payload, sends, NULL::int AS sent_ago`;
  let pending = toPending(row, token);
  if (input.email) {
    try {
      pending = await deliver(pending);
    } catch (err) {
      await sql`DELETE FROM email_codes WHERE id = ${pending.id}`;
      throw err;
    }
  }
  res.cookie(cookieName(), token, { ...cookieOptions(), maxAge: WAIT_MINUTES * 60_000 });
  return stepOf(pending);
}

/** Sends another code, at most once a minute and five times altogether. */
export async function resendCode(pending: PendingCode): Promise<EmailCodeStep> {
  const wait = pending.sentAgo === null ? 0 : RESEND_SECONDS - pending.sentAgo;
  if (wait > 0) throw new HttpError(429, `Please wait ${wait} seconds before asking for another code.`, "too_soon", undefined, wait);
  if (pending.sends >= MAX_SENDS) throw new HttpError(429, "That was the last code we can send for now. Please start again.", "too_many_codes");
  return stepOf(await deliver(pending));
}

/** Sends the code to an address the person just gave, because their account has none that can receive email. */
export async function sendCodeTo(pending: PendingCode, email: string): Promise<EmailCodeStep> {
  await sql`UPDATE email_codes SET email = ${email} WHERE id = ${pending.id}`;
  return resendCode({ ...pending, email });
}

export type CodeCheck = "right" | "wrong" | "expired" | "too-many";

/**
 * Checks a code; every try counts. A right code still has to be used up with useUpCode, in the same
 * transaction as whatever it allows.
 */
export async function checkCode(pending: PendingCode, code: string): Promise<CodeCheck> {
  const [row] = await sql<{ code_hash: string }[]>`
    UPDATE email_codes SET attempts = attempts + 1
     WHERE id = ${pending.id} AND used_at IS NULL AND attempts < ${MAX_ATTEMPTS} AND sent_at > now() - make_interval(mins => ${CODE_MINUTES})
    RETURNING code_hash`;
  if (!row) return pending.sentAgo !== null && pending.sentAgo < CODE_MINUTES * 60 ? "too-many" : "expired";
  const given = Buffer.from(sha256(`${pending.token}.${code}`), "hex");
  return timingSafeEqual(given, Buffer.from(row.code_hash, "hex")) ? "right" : "wrong";
}

/** Uses up a right code; it works only once. */
export async function useUpCode(pending: PendingCode, db: Db) {
  const used = await db`UPDATE email_codes SET used_at = now(), payload = '{}' WHERE id = ${pending.id} AND used_at IS NULL RETURNING id`;
  if (!used.length) throw codeGone();
}
