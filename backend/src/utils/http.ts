import type { Request, Response } from "express";
import type { z } from "zod";
import { fieldErrors } from "@bizfinder/shared/validation";

/** An error with an HTTP status, turned into JSON by the error handler. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public fieldErrors?: Record<string, string>,
    /** Seconds until trying again makes sense (sent as Retry-After and as retryAfter). */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code?: string) => new HttpError(400, message, code);
export const unauthorized = (message = "Please sign in to continue.") => new HttpError(401, message, "unauthorized");
export const forbidden = (message = "You don't have access to this.") => new HttpError(403, message, "forbidden");
export const notFound = (message = "Not found.") => new HttpError(404, message, "not_found");
export const conflict = (message: string, code = "conflict") => new HttpError(409, message, code);
export const tooMany = (message = "Too many requests. Please wait a moment and try again.") => new HttpError(429, message, "rate_limited");

/** Wraps an async route handler that returns JSON (or writes the response itself and returns undefined). */
export function handle<T>(fn: (req: Request, res: Response) => Promise<T>) {
  return async (req: Request, res: Response) => {
    const result = await fn(req, res);
    if (!res.headersSent && result !== undefined) res.json(result);
  };
}

export function body(req: Request): Record<string, unknown> {
  return req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
}

/** Validates the JSON body; answers 422 with per-field messages when it doesn't fit. */
export function parseBody<S extends z.ZodType>(schema: S, req: Request): z.infer<S> {
  const result = schema.safeParse(body(req));
  if (!result.success) {
    const errors = fieldErrors(result.error);
    throw new HttpError(422, Object.values(errors)[0] ?? "Please check the form.", "invalid", errors);
  }
  return result.data;
}

/** A positive integer route parameter (404 when it isn't one). */
export function intParam(req: Request, name = "id"): number {
  const raw = String(req.params[name] ?? "");
  const v = Number(raw.split("-")[0]);
  if (!Number.isInteger(v) || v <= 0) throw notFound();
  return v;
}

export function uuidParam(req: Request, name = "id"): string {
  const v = String(req.params[name] ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw notFound();
  return v;
}

/** Query string as a plain record (first value of repeated keys). */
export function queryRecord(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URL(req.originalUrl, "http://api.local").searchParams.entries()) if (!(k in out)) out[k] = v;
  return out;
}

export const int = (v: string | undefined, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
};

export const num = (v: string | undefined): number | null => {
  if (v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** "1,2,3" → [1, 2, 3] (positive integers only). */
export const intList = (v: string | undefined): number[] =>
  (v ?? "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);

export const psgc = (v: string | undefined): string | null => (v && /^\d{9,10}$/.test(v) ? v.padStart(10, "0") : null);
