/**
 * Mail relay: sends BizFinder's emails (sign-in codes and sign-in alerts) through a Gmail account. The
 * API calls it when its own host blocks outgoing SMTP, as Render's free plan does; Vercel doesn't.
 *
 * Only the API can use it: every request must carry MAIL_RELAY_SECRET. This route is more specific
 * than /api/[...path], so it answers here instead of being forwarded to the API. Anything but POST is
 * answered with 405 (which setup-email.bat uses to check that it is deployed).
 *
 * Settings (Vercel → project → Settings → Environment Variables; never in the repository):
 *   SMTP_USER           the Gmail address the emails come from
 *   SMTP_PASSWORD       an app password for it (https://myaccount.google.com/apppasswords)
 *   MAIL_RELAY_SECRET   a long random text, the same as on the API
 *   SMTP_HOST, SMTP_PORT   only for another provider than Gmail
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createTransport } from "nodemailer";

// Answers are JSON for the API only: nothing to cache, render or frame.
const NO_STORE = { "cache-control": "no-store", "x-bizfinder": "web", "content-security-policy": "default-src 'none'; frame-ancestors 'none'" };
const answer = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: NO_STORE });

const digest = (text: string) => createHash("sha256").update(text).digest();
const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
/** One plain address: no lists, names or line breaks. */
const isAddress = (value: unknown): value is string => isText(value, 254) && /^[^\s@,;:<>()"[\]\\]+@[^\s@,;:<>()"[\]\\]+$/.test(value);
/** A sender name without anything that could break the header. */
const senderName = (value: unknown) => (typeof value === "string" ? value.replace(/[\r\n"<>\\]/g, "").trim().slice(0, 60) : "") || "BizFinder";

export async function POST(request: Request) {
  const { SMTP_USER, SMTP_PASSWORD, MAIL_RELAY_SECRET } = process.env;
  const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT?.trim() || 465);
  if (!SMTP_USER?.trim() || !SMTP_PASSWORD || !MAIL_RELAY_SECRET?.trim()) return answer(503, { error: "NOT_SET_UP" });

  const [scheme, secret = ""] = (request.headers.get("authorization") ?? "").split(" ");
  // Compared as hashes, which have the same length and take the same time whatever was sent.
  if (scheme !== "Bearer" || !timingSafeEqual(digest(secret), digest(MAIL_RELAY_SECRET.trim()))) return answer(401, { error: "SECRET" });

  if (Number(request.headers.get("content-length") ?? 0) > 200_000) return answer(413, { error: "MESSAGE" });
  let mail: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 200_000) return answer(413, { error: "MESSAGE" });
    mail = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return answer(400, { error: "MESSAGE" });
  }
  const { to, subject, text, html } = mail ?? {};
  if (!isAddress(to) || !isText(subject, 200) || !isText(text, 20_000) || !isText(html, 60_000) || !Number.isInteger(port)) {
    return answer(400, { error: "MESSAGE" });
  }

  const local = host === "localhost" || host === "127.0.0.1";
  const transport = createTransport({
    host,
    port,
    // Always encrypted: from the first byte on port 465, with STARTTLS on the others.
    secure: port === 465,
    requireTLS: port !== 465 && !local,
    // Google shows app passwords in groups of four; the spaces are not part of them.
    auth: { user: SMTP_USER.trim(), pass: /gmail|google/i.test(host) ? SMTP_PASSWORD.replace(/\s+/g, "") : SMTP_PASSWORD },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({
      from: { name: senderName(mail.fromName), address: SMTP_USER.trim() },
      to,
      subject,
      text,
      html,
      headers: { "Auto-Submitted": "auto-generated" },
    });
    return answer(200, { ok: true });
  } catch (err) {
    // The kind of problem only: the full message can contain addresses.
    const e = err as { code?: string; responseCode?: number };
    console.error(`[mail relay] not sent: ${e.code ?? "unknown"} ${e.responseCode ?? ""}`.trim());
    return answer(502, { error: e.code ?? "UNKNOWN" });
  }
}
