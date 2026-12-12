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
  /**
   * Shared with the frontend: lets the backend trust the visitor's IP address the frontend forwards, and
   * send email through the website's mail relay (lib/mail/mailer.ts). Also the key to the secrets kept in
   * the database (lib/secret-box.ts).
   */
  PROXY_SECRET: z.string().min(16, "PROXY_SECRET should be at least 16 characters").optional(),
});

export const env = schema.parse(process.env);

export const corsOrigins = (env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

/** Scripts and servers run from backend/ (npm -w backend, or WORKDIR in the Docker image). */
export const STORAGE_DIR = path.resolve(env.STORAGE_DIR ?? path.join(process.cwd(), "storage"));
export const isProduction = env.NODE_ENV === "production";
