import path from "node:path";
import { z } from "zod";

/** Settings from the environment, checked once at startup. */
const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string({ error: "DATABASE_URL is required. Run `npm run setup` or set it in backend/.env.local." })
    .min(1, "DATABASE_URL is required. Run `npm run setup` or set it in backend/.env.local."),
  /** Public address of the web app; https makes session cookies Secure. */
  APP_URL: z.string().default("http://localhost:3000"),
  /** Browser origins allowed to call the API directly (comma-separated). */
  CORS_ORIGINS: z.string().optional(),
  /** Proxies trusted for X-Forwarded-For (Express "trust proxy"). */
  TRUST_PROXY: z.string().default("loopback, linklocal, uniquelocal"),
  STORAGE_DIR: z.string().optional(),
  BIZFINDER_DEMO: z.string().optional(),
  /**
   * separate (default): run the worker as its own process (npm run worker).
   * embedded: run it inside the API process, for hosts without background workers (Render's free plan)
   * and single servers. Uploaded import files then stay on the same machine as the worker.
   */
  WORKER: z.enum(["separate", "embedded"]).default("separate"),
  /** LISTEN/NOTIFY between processes. Off by default with WORKER=embedded (one process needs no messages,
   *  and an idle LISTEN connection keeps reconnecting to a database that scales to zero). */
  DATABASE_LISTEN: z.enum(["true", "false"]).optional(),
  /** Shared with the frontend: lets the backend trust the visitor's IP address the frontend forwards. */
  PROXY_SECRET: z.string().min(16, "PROXY_SECRET should be at least 16 characters").optional(),
  /**
   * Email (sign-in codes and sign-in alerts), checked by mailSettings() below: an SMTP account, such as
   * Gmail with an app password …
   */
  SMTP_HOST: z.string().trim().default(""),
  SMTP_PORT: z.string().trim().default(""),
  SMTP_USER: z.string().trim().default(""),
  SMTP_PASSWORD: z.string().default(""),
  /** … or the website's mail relay (/api/send-mail), for hosts that block outgoing SMTP (Render's free plan). */
  MAIL_RELAY_URL: z.string().trim().default(""),
  MAIL_RELAY_SECRET: z.string().trim().default(""),
});

export const env = schema.parse(process.env);

export const corsOrigins = (env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

/** Scripts and servers run from backend/ (npm -w backend, or WORKDIR in the Docker image). */
export const STORAGE_DIR = path.resolve(env.STORAGE_DIR ?? path.join(process.cwd(), "storage"));
export const isProduction = env.NODE_ENV === "production";

/** How email is sent: straight to an SMTP server, or through the website's mail relay (/api/send-mail). */
export type MailSettings =
  | { via: "smtp"; host: string; port: number; user: string; password: string }
  | { via: "relay"; url: string; secret: string };

type MailEnv = Pick<typeof env, "SMTP_HOST" | "SMTP_PORT" | "SMTP_USER" | "SMTP_PASSWORD" | "MAIL_RELAY_URL" | "MAIL_RELAY_SECRET" | "APP_URL">;

/**
 * The email settings, or null when none are filled in: sign-in then needs only the password. Email
 * switches on sign-in codes, so half-filled settings stop the API from starting (a deploy then keeps
 * the version that runs) instead of quietly leaving sign-in without them. Never sends anything.
 */
export function mailSettings(e: MailEnv = env): MailSettings | null {
  if (e.MAIL_RELAY_URL || e.MAIL_RELAY_SECRET) {
    if (e.MAIL_RELAY_SECRET.length < 24) {
      throw new Error("MAIL_RELAY_SECRET must be a random text of at least 24 characters, the same one as on the website (docs/DEPLOYMENT.md, step 8).");
    }
    const site = e.APP_URL.trim().replace(/\/+$/, "");
    let url: URL;
    try {
      url = new URL(e.MAIL_RELAY_URL || `${site}/api/send-mail`);
    } catch {
      throw new Error("MAIL_RELAY_URL must be the mail relay's full address, e.g. https://bizfinder.vercel.app/api/send-mail (or leave it empty to use APP_URL/api/send-mail).");
    }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      throw new Error("The mail relay's address must start with https:// (set APP_URL to the website's https address, or MAIL_RELAY_URL).");
    }
    return { via: "relay", url: url.href, secret: e.MAIL_RELAY_SECRET };
  }
  if (e.SMTP_USER || e.SMTP_PASSWORD) {
    if (!e.SMTP_USER.includes("@") || !e.SMTP_PASSWORD) throw new Error("Set both SMTP_USER (the full email address) and SMTP_PASSWORD, or leave both empty.");
    const host = e.SMTP_HOST || "smtp.gmail.com";
    const port = e.SMTP_PORT ? Number(e.SMTP_PORT) : 465;
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("SMTP_PORT must be a port number, such as 465 or 587.");
    // Google shows app passwords in groups of four; the spaces are not part of them.
    const password = /gmail|google/i.test(host) ? e.SMTP_PASSWORD.replace(/\s+/g, "") : e.SMTP_PASSWORD;
    return { via: "smtp", host, port, user: e.SMTP_USER, password };
  }
  return null;
}
