/**
 * Mail relay: sends BizFinder's emails (sign-in codes and sign-in alerts) for the API, whose own host may
 * block outgoing SMTP, as Render's free plan does; Vercel doesn't.
 *
 * The API sends the email account (set up in Settings → Accounts & security) along with each email, so
 * nothing about email is set here. Only the API can use the relay: every request must carry PROXY_SECRET,
 * the secret the website and the API already share. This route is more specific than /api/[...path], so it
 * answers here instead of being forwarded to the API; anything but POST is answered with 405.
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
/** A mail server's name, such as smtp.gmail.com. */
const isHost = (value: unknown): value is string => isText(value, 253) && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(value);
/** The ports mail servers listen on (and nothing else, so the relay can't be pointed at other services). */
const PORTS = new Set([465, 587, 2525, 25]);
/** A sender name without anything that could break the header. */
const senderName = (value: unknown) => (typeof value === "string" ? value.replace(/[\r\n"<>\\]/g, "").trim().slice(0, 60) : "") || "BizFinder";

export async function POST(request: Request) {
  const secret = process.env.PROXY_SECRET?.trim();
  if (!secret) return answer(503, { error: "NOT_SET_UP" });

  const [scheme, given = ""] = (request.headers.get("authorization") ?? "").split(" ");
  // Compared as hashes, which have the same length and take the same time whatever was sent.
  if (scheme !== "Bearer" || !timingSafeEqual(digest(given), digest(secret))) return answer(401, { error: "SECRET" });

  if (Number(request.headers.get("content-length") ?? 0) > 200_000) return answer(413, { error: "MESSAGE" });
  let mail: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 200_000) return answer(413, { error: "MESSAGE" });
    mail = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return answer(400, { error: "MESSAGE" });
  }
  const { to, subject, text, html, smtp } = mail ?? {};
  const { host, port, user, password } = (smtp ?? {}) as Record<string, unknown>;
  if (!isAddress(to) || !isText(subject, 200) || !isText(text, 20_000) || !isText(html, 60_000)) return answer(400, { error: "MESSAGE" });
  if (!isHost(host) || typeof port !== "number" || !PORTS.has(port) || !isAddress(user) || !isText(password, 200)) return answer(400, { error: "ACCOUNT" });

  const local = host === "localhost" || host === "127.0.0.1";
  const transport = createTransport({
    host,
    port,
    // Always encrypted: from the first byte on port 465, with STARTTLS on the others.
    secure: port === 465,
    requireTLS: port !== 465 && !local,
    auth: { user, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from: { name: senderName(mail.fromName), address: user }, to, subject, text, html, headers: { "Auto-Submitted": "auto-generated" } });
    return answer(200, { ok: true });
  } catch (err) {
    // The kind of problem only: the full message can contain addresses.
    const e = err as { code?: string; responseCode?: number };
    console.error(`[mail relay] not sent: ${e.code ?? "unknown"} ${e.responseCode ?? ""}`.trim());
    return answer(502, { error: e.code ?? "UNKNOWN" });
  }
}
