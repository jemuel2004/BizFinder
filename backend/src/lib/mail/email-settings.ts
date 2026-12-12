/**
 * The email account BizFinder sends from (sign-in codes and sign-in alerts). An administrator sets it up
 * in Settings → Accounts & security → Email codes; it is kept in system_settings, with the app password
 * encrypted (lib/secret-box.ts) and never sent back to a browser.
 *
 * Codes and alerts each have a switch, and both wait for a test email that went through with the account
 * exactly as saved: a mistyped app password then can't lock everyone out of signing in. Saving the account
 * again pauses them until the next test goes through.
 */
import { sql, type Db } from "@/config/database";
import { env } from "@/config/environment";
import { openSecret, sealSecret } from "@/lib/secret-box";
import { HttpError } from "@/utils/http";

/** The tests keep their own, so they never change the email set up in the local database. */
export const EMAIL_SETTING = env.NODE_ENV === "test" ? "test:auth.email" : "auth.email";
const PURPOSE = "email-password";

export const GMAIL_HOST = "smtp.gmail.com";

/** What the database keeps. */
interface Stored {
  user: string;
  /** Encrypted with sealSecret. */
  password: string;
  host: string;
  port: number;
  codes: boolean;
  alerts: boolean;
  /** When a test email last went through with the account as saved (ISO); null until then. */
  testedAt: string | null;
  /** Why the last test email failed: never a password or an address. */
  lastError: string | null;
}

export interface EmailAccount {
  user: string;
  password: string;
  host: string;
  port: number;
}

export interface EmailState {
  /** The saved settings without the password; null before an account is saved. */
  saved: Omit<Stored, "password"> | null;
  /** The account with its password; null without one, or when the password can't be read any more. */
  account: EmailAccount | null;
  /** In force now: switched on, and a test email went through with the account as saved. */
  codes: boolean;
  alerts: boolean;
}

function parse(value: unknown): Stored | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.user !== "string" || typeof v.password !== "string" || typeof v.host !== "string" || typeof v.port !== "number") return null;
  return {
    user: v.user,
    password: v.password,
    host: v.host,
    port: v.port,
    codes: v.codes === true,
    alerts: v.alerts === true,
    testedAt: typeof v.testedAt === "string" ? v.testedAt : null,
    lastError: typeof v.lastError === "string" ? v.lastError : null,
  };
}

/** The saved settings; locked until the end of the transaction when changing them. */
async function read(db: Db = sql, forUpdate = false): Promise<Stored | null> {
  const [row] = forUpdate
    ? await db<{ value: unknown }[]>`SELECT value FROM system_settings WHERE key = ${EMAIL_SETTING} FOR UPDATE`
    : await db<{ value: unknown }[]>`SELECT value FROM system_settings WHERE key = ${EMAIL_SETTING}`;
  return parse(row?.value);
}

async function write(db: Db, stored: Stored) {
  await db`
    INSERT INTO system_settings (key, value, updated_at) VALUES (${EMAIL_SETTING}, ${db.json(stored as never)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

const passwordOf = (stored: Stored) => openSecret(stored.password, PURPOSE);

export async function emailState(): Promise<EmailState> {
  const stored = await read();
  if (!stored) return { saved: null, account: null, codes: false, alerts: false };
  const password = passwordOf(stored);
  const account = password === null ? null : { user: stored.user, password, host: stored.host, port: stored.port };
  const works = account !== null && stored.testedAt !== null;
  const { user, host, port, codes, alerts, testedAt, lastError } = stored;
  return { saved: { user, host, port, codes, alerts, testedAt, lastError }, account, codes: works && codes, alerts: works && alerts };
}

/** Google shows app passwords in groups of four; the spaces are not part of them. */
const cleanPassword = (password: string, host: string) => (/gmail|google/i.test(host) ? password.replace(/\s+/g, "") : password.trim());

export interface AccountInput {
  user: string;
  /** Empty or left out: keep the saved one (same address and server only). */
  password?: string;
  host?: string;
  port?: number;
}

/** Saves the account. Anything different from before waits for a new test email. */
export async function saveEmailAccount(input: AccountInput): Promise<{ first: boolean; changed: boolean; host: string; port: number }> {
  const host = input.host || GMAIL_HOST;
  const port = input.port ?? 465;
  const given = input.password ? cleanPassword(input.password, host) : "";
  return sql.begin(async (tx) => {
    const current = await read(tx, true);
    const sameAccount = !!current && current.user === input.user && current.host === host;
    const currentPassword = sameAccount ? passwordOf(current) : null;
    let sealed: string;
    if (given && given !== currentPassword) sealed = sealSecret(given, PURPOSE);
    else if (currentPassword !== null) sealed = current!.password;
    else throw new HttpError(422, "Enter the app password.", "invalid", { password: "Enter the app password." });
    const changed = !sameAccount || current!.port !== port || sealed !== current!.password;
    await write(tx, {
      user: input.user,
      password: sealed,
      host,
      port,
      codes: current?.codes ?? false,
      alerts: current?.alerts ?? false,
      testedAt: changed ? null : current!.testedAt,
      lastError: changed ? null : current!.lastError,
    });
    return { first: !current, changed, host, port };
  });
}

/** Remembers how a test email with this account went. Ignored when the account was saved again meanwhile. */
export async function recordTest(account: EmailAccount, ok: boolean, error: string | null = null) {
  await sql.begin(async (tx) => {
    const current = await read(tx, true);
    if (!current || current.user !== account.user || current.host !== account.host || current.port !== account.port || passwordOf(current) !== account.password) return;
    await write(tx, { ...current, testedAt: ok ? new Date().toISOString() : null, lastError: ok ? null : error });
  });
}

type Switches = { codes: boolean; alerts: boolean };

/** Turns codes or alerts on or off. Turning one on needs a test email that went through. */
export async function setEmailSwitches(change: Partial<Switches>): Promise<{ before: Switches; after: Switches } | null> {
  return sql.begin(async (tx) => {
    const current = await read(tx, true);
    if (!current) return null;
    const next = { ...current, codes: change.codes ?? current.codes, alerts: change.alerts ?? current.alerts };
    const turningOn = (next.codes && !current.codes) || (next.alerts && !current.alerts);
    if (turningOn && (current.testedAt === null || passwordOf(current) === null)) {
      throw new HttpError(409, "Send a test email first: codes and alerts can be turned on once one goes through.", "email_untested");
    }
    await write(tx, next);
    return { before: { codes: current.codes, alerts: current.alerts }, after: { codes: next.codes, alerts: next.alerts } };
  });
}

/** Forgets the account: codes and alerts stop. */
export async function removeEmailSettings(): Promise<boolean> {
  const rows = await sql`DELETE FROM system_settings WHERE key = ${EMAIL_SETTING} RETURNING 1`;
  return rows.length > 0;
}
