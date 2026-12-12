/**
 * Blocks sign-in after repeated failures. "Failed sign-ins before a block" wrong passwords or codes in a row
 * (Settings → Accounts & security, 5 by default) block that email address for 5 minutes; the next ones for
 * 10, and after that for 15 minutes each time. A sign-in clears the count, and so does a day without
 * failures. While an address is blocked even the right password is refused, so a guess reveals nothing.
 *
 * Kept in the database, so a restart does not lift a block. Addresses without an account are treated
 * exactly the same: the sign-in page never reveals which addresses have one. Each connection (IP address)
 * also has a much higher limit across all addresses, for someone trying many accounts.
 */
import { createHash } from "node:crypto";
import { sql, type Db } from "@/config/database";
import { requestIp } from "@/lib/request";
import { getSettings } from "@/lib/settings";
import { HttpError } from "@/utils/http";

const BLOCK_MINUTES = [5, 10, 15] as const;
/** Failed sign-ins from one connection, across all addresses, in 15 minutes. High, because a school or an office shares one address. */
const MAX_PER_CONNECTION = 60;

/** An attempt being checked; `number` counts the failures since the last sign-in or block, including this one. */
export interface Attempt {
  key: string;
  number: number;
  max: number;
}

export type Failure = { blocked: false; attemptsLeft: number } | { blocked: true; minutes: number; first: boolean; failures: number };

const keyOf = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
const maxFailures = async () => (await getSettings())["security.maxLoginAttempts"];

export function blockedError(seconds: number): HttpError {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const message = `Too many failed attempts. Sign-in is blocked: try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  return new HttpError(429, message, "login_blocked", undefined, seconds);
}

/** Starts the next block and returns its length (5, 10, then 15 minutes). */
async function startBlock(db: Db, key: string, blocksSoFar: number): Promise<number> {
  const minutes = BLOCK_MINUTES[Math.min(blocksSoFar, BLOCK_MINUTES.length - 1)];
  await db`
    UPDATE login_failures SET failures = 0, blocks = ${blocksSoFar + 1}, blocked_until = now() + make_interval(mins => ${minutes}), last_failed_at = now()
     WHERE email_hash = ${key}`;
  return minutes;
}

type Row = { failures: number; blocks: number; blocked_for: number; stale: boolean };

/** Locks the address's row (created when missing) until the transaction ends. */
async function lockRow(db: Db, key: string) {
  await db`INSERT INTO login_failures (email_hash) VALUES (${key}) ON CONFLICT DO NOTHING`;
  const [row] = await db<Row[]>`
    SELECT failures, blocks,
           coalesce(greatest(0, ceil(extract(epoch FROM blocked_until - now()))), 0)::int AS blocked_for,
           last_failed_at < now() - interval '1 day' AS stale
      FROM login_failures WHERE email_hash = ${key} FOR UPDATE`;
  return row.stale ? { ...row, failures: 0, blocks: 0 } : row;
}

/**
 * Counts an attempt before it is checked (so that many attempts at the same moment cannot all slip
 * through) and refuses it when the address is blocked. Every attempt then ends with failAttempt,
 * returnAttempt or clearFailures.
 */
export async function countAttempt(email: string): Promise<Attempt> {
  const key = keyOf(email);
  const max = await maxFailures();
  const outcome = await sql.begin(async (tx): Promise<{ blockedFor: number } | { number: number }> => {
    const row = await lockRow(tx, key);
    if (row.blocked_for > 0) return { blockedFor: row.blocked_for };
    // All allowed attempts are being checked at this moment (or one was never finished): one more is too many.
    if (row.failures >= max) return { blockedFor: (await startBlock(tx, key, row.blocks)) * 60 };
    await tx`
      UPDATE login_failures SET failures = ${row.failures + 1}, blocks = ${row.blocks}, blocked_until = NULL, last_failed_at = now()
       WHERE email_hash = ${key}`;
    return { number: row.failures + 1 };
  });
  // Thrown outside the transaction, so that a block it started is kept.
  if ("blockedFor" in outcome) throw blockedError(outcome.blockedFor);
  return { key, number: outcome.number, max };
}

/** The password or code was wrong: the last allowed failure in a row starts a block. */
export async function failAttempt(attempt: Attempt): Promise<Failure> {
  await noteConnectionFailure();
  if (attempt.number < attempt.max) return { blocked: false, attemptsLeft: attempt.max - attempt.number };
  return sql.begin(async (tx): Promise<Failure> => {
    const row = await lockRow(tx, attempt.key);
    // Another attempt at the same moment may have started the block already.
    if (row.blocked_for > 0) return { blocked: true, minutes: Math.ceil(row.blocked_for / 60), first: false, failures: attempt.max };
    return { blocked: true, minutes: await startBlock(tx, attempt.key, row.blocks), first: row.blocks === 0, failures: attempt.max };
  });
}

/** Not a failure after all: for example the password was right and only the code is still missing. */
export async function returnAttempt(attempt: Attempt): Promise<void> {
  await sql`UPDATE login_failures SET failures = greatest(failures - 1, 0) WHERE email_hash = ${attempt.key}`;
}

/** Signed in, or an administrator gave the person a new password. Says whether that lifted a block. */
export async function clearFailures(email: string, db: Db = sql): Promise<{ wasBlocked: boolean }> {
  const [row] = await db<{ blocked: boolean | null }[]>`
    DELETE FROM login_failures WHERE email_hash = ${keyOf(email)} RETURNING blocked_until > now() AS blocked`;
  return { wasBlocked: row?.blocked === true };
}

// --- Per connection --------------------------------------------------------------------------------

/** The connection's address, when it is one PostgreSQL's inet type accepts. */
const connectionIp = () => {
  const ip = requestIp();
  return ip && /^[0-9a-f.:]{2,45}$/i.test(ip) ? ip : null;
};

/** Refuses sign-in from a connection that failed too often, across all addresses. */
export async function checkConnection(): Promise<void> {
  const ip = connectionIp();
  if (!ip) return;
  const [row] = await sql<{ n: number; first: Date | null }[]>`
    SELECT count(*)::int AS n, min(created_at) AS first FROM login_attempts
     WHERE ip = ${ip}::inet AND success = false AND created_at > now() - interval '15 minutes'`;
  if (row.n < MAX_PER_CONNECTION || !row.first) return;
  const seconds = Math.max(1, Math.ceil((row.first.getTime() + 15 * 60_000 - Date.now()) / 1000));
  const minutes = Math.ceil(seconds / 60);
  throw new HttpError(429, `Too many failed sign-ins from this network. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, "rate_limited", undefined, seconds);
}

async function noteConnectionFailure() {
  const ip = connectionIp();
  if (ip) await sql`INSERT INTO login_attempts (ip, success) VALUES (${ip}::inet, false)`.catch(() => {});
}
