import type { NextFunction, Request, Response } from "express";
import { clientIp, runInRequest } from "@/lib/request";
import { HttpError, tooMany } from "@/utils/http";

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
    res.status(err.status).json({ error: err.message, code: err.code, fieldErrors: err.fieldErrors });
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
    else if (++h.n > opts.max) return next(tooMany());
    if (hits.size > 50_000) for (const [key, v] of hits) if (v.reset < now) hits.delete(key);
    next();
  };
}
