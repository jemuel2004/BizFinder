/**
 * Sending email: straight to an SMTP server (such as Gmail), or through the mail relay on the website
 * (frontend/src/app/api/send-mail/route.ts) where the API's host blocks outgoing SMTP, as Render's
 * free plan does.
 *
 * Email switches on sign-in codes: without it, signing in needs only the password.
 */
import { createTransport } from "nodemailer";
import { env, mailSettings, type MailSettings } from "@/config/environment";
import { getSettings } from "@/lib/settings";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  via: MailSettings["via"];
  /** fromName: the site name (Settings → General), shown as the sender. */
  send: (mail: Mail, fromName: string) => Promise<void>;
}

/** Why an email could not be sent, in words for administrators. Never contains an address, a password or a code. */
export class MailError extends Error {}

const UNREACHABLE = "The mail server could not be reached. Some hosts block outgoing SMTP: there, use the mail relay (docs/DEPLOYMENT.md, step 8).";
const SMTP_PROBLEMS: Record<string, string> = {
  EAUTH: "The mail server refused SMTP_USER or SMTP_PASSWORD. For Gmail, the password is an app password, not the password of the Google account.",
  EENVELOPE: "The mail server refused the sender or the recipient.",
  EDNS: "The mail server could not be found. Check SMTP_HOST.",
  ECONNECTION: UNREACHABLE,
  ECONNREFUSED: UNREACHABLE,
  ETIMEDOUT: UNREACHABLE,
  ESOCKET: UNREACHABLE,
  ETLS: UNREACHABLE,
};
const smtpProblem = (code: unknown) => (typeof code === "string" ? SMTP_PROBLEMS[code] : undefined) ?? "The mail server did not accept the message.";

/** A sender name without anything that could break the header. */
export const cleanFromName = (name: string) => name.replace(/[\r\n"<>\\]/g, "").trim().slice(0, 60) || "BizFinder";

function smtpTransport(smtp: Extract<MailSettings, { via: "smtp" }>): MailTransport {
  const local = smtp.host === "localhost" || smtp.host === "127.0.0.1";
  const transport = createTransport({
    host: smtp.host,
    port: smtp.port,
    // Always encrypted: from the first byte on port 465, with STARTTLS on the others.
    secure: smtp.port === 465,
    requireTLS: smtp.port !== 465 && !local,
    auth: { user: smtp.user, pass: smtp.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    via: "smtp",
    send: async (mail, fromName) => {
      try {
        await transport.sendMail({ ...mail, from: { name: cleanFromName(fromName), address: smtp.user }, headers: { "Auto-Submitted": "auto-generated" } });
      } catch (err) {
        throw new MailError(smtpProblem((err as { code?: unknown }).code));
      }
    },
  };
}

function relayTransport(relay: Extract<MailSettings, { via: "relay" }>): MailTransport {
  return {
    via: "relay",
    send: async (mail, fromName) => {
      let res: Response;
      try {
        res = await fetch(relay.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${relay.secret}` },
          body: JSON.stringify({ ...mail, fromName: cleanFromName(fromName) }),
          // The secret goes to this address only.
          redirect: "error",
          signal: AbortSignal.timeout(25_000),
        });
      } catch {
        throw new MailError("The mail relay did not answer. Check APP_URL (or MAIL_RELAY_URL) and that the website is deployed.");
      }
      if (res.ok) return;
      const problem = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
      if (res.status === 401) throw new MailError("The mail relay refused MAIL_RELAY_SECRET. It must be exactly the same on the website and on the API.");
      if (res.status === 503) throw new MailError("The mail relay is not set up yet: add SMTP_USER, SMTP_PASSWORD and MAIL_RELAY_SECRET to the website, then redeploy it.");
      if (res.status === 502) throw new MailError(smtpProblem(problem));
      throw new MailError(res.status === 404 || res.status === 405 ? "There is no mail relay at that address. Check APP_URL (or MAIL_RELAY_URL)." : `The mail relay answered with an error (${res.status}).`);
    },
  };
}

function transportFor(settings: MailSettings | null): MailTransport | null {
  if (!settings) return null;
  return settings.via === "smtp" ? smtpTransport(settings) : relayTransport(settings);
}

/** undefined until the settings are first read. The tests never send real email, whatever backend/.env.local says. */
let transport: MailTransport | null | undefined;
const current = () => (transport === undefined ? (transport = env.NODE_ENV === "test" ? null : transportFor(mailSettings())) : transport);

/** Reads the email settings once at startup, so that half-filled ones stop the start with a clear message. */
export function checkMailSettings(): MailSettings["via"] | null {
  return current()?.via ?? null;
}

/** Email is set up: sign-in asks for a code sent by email, and staff are told about sign-ins to their account. */
export const mailEnabled = () => current() !== null;
export const mailVia = () => current()?.via ?? null;

/** Replaces how email is sent, or switches it off with null: for the tests. */
export function setMailTransport(replacement: MailTransport | null) {
  transport = replacement;
}

export async function sendMail(mail: Mail): Promise<void> {
  const t = current();
  if (!t) throw new MailError("Email is not set up.");
  const name = await getSettings().then((s) => s["site.name"], () => "BizFinder");
  await t.send(mail, name);
}

/** Sends an email nobody waits for (an alert): a problem is logged and goes no further. */
export function sendInBackground(mail: Mail | Promise<Mail>) {
  if (!current()) return;
  Promise.resolve(mail)
    .then(sendMail)
    .catch((err: unknown) => console.error(`[mail] an alert could not be sent: ${err instanceof MailError ? err.message : "unexpected error"}`));
}

// Addresses that can never receive email: names reserved for examples, tests and local networks (RFC 2606,
// 6762), and bizfinder.ph, the made-up domain of the sample accounts (admin@bizfinder.ph).
const UNROUTABLE = /@(?:.+\.)?(?:local|localhost|localdomain|internal|lan|home|test|invalid|example|example\.(?:com|net|org)|bizfinder\.ph)$/i;
export const canReceiveMail = (email: string) => !UNROUTABLE.test(email.trim());
