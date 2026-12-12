/**
 * Sending email with the account set up in Settings → Accounts & security (email-settings.ts): straight
 * to its SMTP server, or through the website's mail relay (frontend/src/app/api/send-mail/route.ts) where
 * the API runs behind the website, on a host that may block outgoing SMTP as Render's free plan does.
 * The relay is used wherever PROXY_SECRET is set: the API and the website already share it, so email
 * needs nothing more on either.
 */
import { createTransport } from "nodemailer";
import { env } from "@/config/environment";
import { getSettings } from "@/lib/settings";
import { emailState, type EmailAccount } from "./email-settings";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type MailVia = "smtp" | "relay";

export interface MailTransport {
  via: MailVia;
  /** fromName: the site name (Settings → General), shown as the sender. */
  send: (mail: Mail, fromName: string) => Promise<void>;
}

/** Why an email could not be sent, in words for administrators. Never contains a password or a code. */
export class MailError extends Error {}

const SMTP_PROBLEMS: Record<string, string> = {
  EAUTH: "The mail server refused the email address or the app password. For Gmail, use an app password (myaccount.google.com/apppasswords), not the password you sign in to Google with.",
  EENVELOPE: "The mail server refused the sender or the recipient.",
  EDNS: "The mail server could not be found: check the server name.",
  ETLS: "The secure connection to the mail server failed: check the port (465 or 587).",
};
const UNREACHABLE = new Set(["ECONNECTION", "ECONNREFUSED", "ETIMEDOUT", "ESOCKET"]);

function smtpProblem(code: unknown, direct: boolean): string {
  const known = typeof code === "string" ? SMTP_PROBLEMS[code] : undefined;
  if (known) return known;
  if (typeof code === "string" && UNREACHABLE.has(code)) {
    return direct
      ? "The mail server could not be reached: check the server name and port. Some hosts (such as Render's free plan) block outgoing email: there, set the same PROXY_SECRET on the API and on the website, and email goes through the website."
      : "The mail server could not be reached: check the server name and port.";
  }
  return "The mail server did not accept the message.";
}

/** A sender name without anything that could break the header. */
export const cleanFromName = (name: string) => name.replace(/[\r\n"<>\\]/g, "").trim().slice(0, 60) || "BizFinder";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

function smtpTransport(account: EmailAccount): MailTransport {
  const transport = createTransport({
    host: account.host,
    port: account.port,
    // Always encrypted: from the first byte on port 465, with STARTTLS on the others.
    secure: account.port === 465,
    requireTLS: account.port !== 465 && !LOCAL.has(account.host),
    auth: { user: account.user, pass: account.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    via: "smtp",
    send: async (mail, fromName) => {
      try {
        await transport.sendMail({ ...mail, from: { name: cleanFromName(fromName), address: account.user }, headers: { "Auto-Submitted": "auto-generated" } });
      } catch (err) {
        throw new MailError(smtpProblem((err as { code?: unknown }).code, true));
      }
    },
  };
}

/** The website's mail relay. */
export const relayUrl = () => `${env.APP_URL.trim().replace(/\/+$/, "")}/api/send-mail`;

/** Hands each email, with the account to send it from, to the website's mail relay. */
export function relayTransport(account: EmailAccount, url: string, secret: string): MailTransport {
  return {
    via: "relay",
    send: async (mail, fromName) => {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        throw new MailError("APP_URL on the API isn't a web address, so the website's mail relay can't be found.");
      }
      // The account goes over the network: only encrypted, except to this computer.
      if (target.protocol !== "https:" && !LOCAL.has(target.hostname)) throw new MailError("APP_URL on the API must start with https:// for email to go through the website.");
      let res: Response;
      try {
        res = await fetch(target, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
          body: JSON.stringify({ ...mail, fromName: cleanFromName(fromName), smtp: account }),
          // The account and the secret go to this address only.
          redirect: "error",
          signal: AbortSignal.timeout(25_000),
        });
      } catch {
        throw new MailError(`The website's mail relay (${target.href}) did not answer. Check APP_URL on the API, and that the website is deployed.`);
      }
      if (res.ok) return;
      const problem = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
      if (res.status === 401) throw new MailError("The website refused the API's PROXY_SECRET: it must be exactly the same on the website and on the API.");
      if (res.status === 503) throw new MailError("The website has no PROXY_SECRET: add the API's PROXY_SECRET to the website's environment variables, then redeploy the website.");
      if (res.status === 502) throw new MailError(smtpProblem(problem, false));
      if (res.status === 404 || res.status === 405) throw new MailError("The website has no mail relay at APP_URL/api/send-mail. Check APP_URL on the API, and that the website runs this version of BizFinder.");
      if (res.status === 400 && problem === "ACCOUNT") throw new MailError("The website's mail relay refused the account: check the address, the server name and the port.");
      throw new MailError(`The website's mail relay answered with an error (${res.status}).`);
    },
  };
}

/** How email leaves: through the website wherever the API shares PROXY_SECRET with it, otherwise by SMTP. */
export const mailVia = (): MailVia => (env.PROXY_SECRET?.trim() ? "relay" : "smtp");

function transportFor(account: EmailAccount): MailTransport {
  const secret = env.PROXY_SECRET?.trim();
  return secret ? relayTransport(account, relayUrl(), secret) : smtpTransport(account);
}

/** Stands in for real sending in the tests, whatever account is saved; null puts it back. */
let replacement: MailTransport | null = null;
export function setMailTransport(transport: MailTransport | null) {
  replacement = transport;
}

/** Sends from this account, whatever its switches say (the test email). */
export async function sendWith(account: EmailAccount, mail: Mail): Promise<void> {
  // The tests never send real email, whatever is saved.
  const transport = replacement ?? (env.NODE_ENV === "test" ? null : transportFor(account));
  if (!transport) throw new MailError("Email is not set up.");
  const name = await getSettings().then((s) => s["site.name"], () => "BizFinder");
  await transport.send(mail, name);
}

/** Sends from the saved account. */
export async function sendMail(mail: Mail): Promise<void> {
  const { account } = await emailState();
  if (!account) throw new MailError("Email is not set up.");
  await sendWith(account, mail);
}

/** Signing in with a password asks for a code sent by email, and so does changing a sign-in email. */
export const codesOn = async () => (await emailState()).codes;

/**
 * Sends a security alert nobody waits for (a sign-in, a block, a changed sign-in email) when alerts are
 * on. A problem is logged and goes no further.
 */
export function sendAlert(mail: Mail | Promise<Mail>) {
  const message = Promise.resolve(mail);
  message.catch(() => {}); // only awaited when alerts are on
  void (async () => {
    const { alerts, account } = await emailState();
    if (!alerts || !account) return;
    await sendWith(account, await message);
  })().catch((err: unknown) => console.error(`[mail] an alert could not be sent: ${err instanceof MailError ? err.message : "unexpected error"}`));
}

// Addresses that can never receive email: names reserved for examples, tests and local networks (RFC 2606,
// 6762), and bizfinder.ph, the made-up domain of the sample accounts (admin@bizfinder.ph).
const UNROUTABLE = /@(?:.+\.)?(?:local|localhost|localdomain|internal|lan|home|test|invalid|example|example\.(?:com|net|org)|bizfinder\.ph)$/i;
export const canReceiveMail = (email: string) => !UNROUTABLE.test(email.trim());
