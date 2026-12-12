import type { NextFunction, Request, Response } from "express";
import { corsOrigins, env } from "@/config/environment";
import { hasSessionCookie } from "@/lib/auth/session";
import { clientIp, runInRequest } from "@/lib/request";
import { HttpError } from "@/utils/http";

/** Makes the request available to services (session, audit) for its whole lifetime. */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  runInRequest(req, res, next);
}

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: `No API endpoint at ${req.method} ${req.path}`, code: "not_found" });
}

/** Turns thrown errors into JSON. Details of unexpected errors stay in the server log. */
/** Connection-level failures (network codes from postgres.js, and PostgreSQL's own "not available now" codes). */
const DB_UNAVAILABLE = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED",
  "57P01", "57P02", "57P03", "53300", "08000", "08003", "08006", "08001", "08004",
]);

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    const retryAfter = err.retryAfter !== undefined ? Math.max(1, Math.ceil(err.retryAfter)) : undefined;
    if (retryAfter !== undefined) res.setHeader("Retry-After", String(retryAfter));
    res.status(err.status).json({ error: err.message, code: err.code, fieldErrors: err.fieldErrors, retryAfter });
    return;
  }
  const e = err as { status?: number; type?: string; code?: string };
  if (e.status === 413 || e.type === "entity.too.large") {
    res.status(413).json({ error: "The request is too large.", code: "too_large" });
    return;
  }
  if (e.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body isn't valid JSON.", code: "bad_json" });
    return;
  }
  if (res.headersSent) {
    console.error(`[api] ${req.method} ${req.originalUrl} failed while responding:`, (err as Error)?.message ?? err);
    res.end();
    return;
  }
  // The database restarting, overloaded or a statement running too long: a clear, retryable answer.
  if (e.code === "57014") {
    res.status(503).setHeader("Retry-After", "5").json({ error: "That took too long to answer. Try again, or narrow the search.", code: "timeout" });
    return;
  }
  if (e.code && DB_UNAVAILABLE.has(e.code)) {
    console.warn(`[api] ${req.method} ${req.originalUrl}: database unavailable (${e.code})`);
    res.status(503).setHeader("Retry-After", "5").json({ error: "The database is busy or restarting. Please try again in a moment.", code: "unavailable" });
    return;
  }
  console.error(`[api] ${req.method} ${req.originalUrl} failed:`, err);
  if (res.headersSent) {
    res.end();
    return;
  }
  res.status(500).json({ error: "Something went wrong on our side. Please try again.", code: "server_error" });
}

/**
 * A small in-memory rate limiter for public write endpoints (reports,
 * suggestions, sign-in). Each API instance counts separately, which is fine
 * for abuse protection; the database-backed sign-in throttle is the strict one.
 */
export function rateLimit(opts: { windowMs: number; max: number; key?: string }) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    const k = `${opts.key ?? req.path}:${clientIp(req)}`;
    const h = hits.get(k);
    if (!h || h.reset < now) hits.set(k, { n: 1, reset: now + opts.windowMs });
    else if (++h.n > opts.max) {
      return next(new HttpError(429, "Too many requests. Please wait a moment and try again.", "rate_limited", undefined, (h.reset - now) / 1000));
    }
    if (hits.size > 50_000) for (const [key, v] of hits) if (v.reset < now) hits.delete(key);
    next();
  };
}

// --- Requests from other sites (CSRF) ---------------------------------------------------------

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const origin = new URL(value).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

const firstValue = (value: string | undefined) => value?.split(",")[0]?.trim() || undefined;

/**
 * The site's own address as the browser used it: through the website's /api proxy (which sends
 * X-Forwarded-Host and -Proto) or straight to this server. A browser can't send these headers to
 * another site without that site's permission (CORS), so they can't be used to fake an origin.
 */
function selfOrigin(req: Request) {
  const proto = firstValue(req.get("x-forwarded-proto")) ?? req.protocol;
  const host = firstValue(req.get("x-forwarded-host")) ?? req.get("host");
  return host ? `${proto}://${host}` : null;
}

let allowed: Set<string> | null = null;
const allowedOrigins = () => (allowed ??= new Set([originOf(env.APP_URL), ...corsOrigins.map(originOf)].filter((o): o is string => !!o)));

const blocked = () => new HttpError(403, "This request was blocked because it didn't come from this site. Reload the page and try again.", "bad_origin");

/**
 * Protects signed-in staff from other sites making their browser send changes (cross-site request
 * forgery): a change must come from this site (APP_URL, CORS_ORIGINS or the address it was sent to).
 * Browsers mark every request with where it comes from (Sec-Fetch-Site, Origin), and no page can change
 * that. The session cookie's SameSite=Lax setting is a second line of defence.
 */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  const site = req.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return next();
  const origin = originOf(req.get("origin")) ?? originOf(req.get("referer"));
  if (!origin) {
    // Scripts and the website's own server send no Origin, and no session cookie (they use a bearer token,
    // or only read). A browser sends an Origin with every change, so a cookie without one is suspicious.
    return next(hasSessionCookie(req) ? blocked() : undefined);
  }
  if (allowedOrigins().has(origin) || origin === selfOrigin(req)) return next();
  next(blocked());
}
