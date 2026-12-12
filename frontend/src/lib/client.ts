"use client";

import { toast } from "sonner";

/** Browser-side API calls go through this site's /api proxy, carrying the session cookie. */
export class ClientError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors?: Record<string, string>,
    public code?: string,
    /** Seconds until trying again makes sense (for example while sign-in is blocked). */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

const UNAVAILABLE = "BizFinder is restarting or busy. Please try again in a few seconds.";

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: { error?: string; fieldErrors?: Record<string, string>; code?: string; retryAfter?: number } = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // Not JSON (an HTML error page from a proxy or host).
    if (res.ok) throw new ClientError(res.status, "The server sent an unexpected answer. Please try again.");
  }
  if (!res.ok) {
    const fallback = res.status >= 502 && res.status <= 504 ? UNAVAILABLE : `Request failed (${res.status})`;
    const retryAfter = typeof body.retryAfter === "number" ? body.retryAfter : Number(res.headers.get("retry-after")) || undefined;
    throw new ClientError(res.status, body.error ?? fallback, body.fieldErrors, body.code, retryAfter);
  }
  return body as T;
}

/** Sends an image (a cropped Blob) as the request body: logos, profile photos and place photos. */
export async function uploadImage<T>(url: string, image: Blob, method: "PUT" | "POST" = "PUT"): Promise<T> {
  return parse<T>(await fetch(url, { method, headers: { "content-type": image.type || "application/octet-stream" }, body: image }));
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return parse<T>(await fetch(url, { headers: { accept: "application/json" }, signal }));
}

export async function send<T = { ok: boolean }>(url: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  return parse<T>(
    await fetch(url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/** Runs a mutation and shows a toast for success or failure. Returns the result, or null when it failed. */
export async function act<T>(fn: () => Promise<T>, messages: { success?: string; error?: string } = {}): Promise<T | null> {
  try {
    const result = await fn();
    if (messages.success) toast.success(messages.success);
    return result;
  } catch (err) {
    const e = err as ClientError;
    toast.error(messages.error ?? "That didn't work", { description: e.message });
    return null;
  }
}

/** Builds a query string, skipping empty values. */
export function toQuery(params: Record<string, string | number | boolean | null | undefined | (string | number)[]>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    if (Array.isArray(v)) {
      if (v.length) s.set(k, v.join(","));
    } else s.set(k, String(v));
  }
  const out = s.toString();
  return out ? `?${out}` : "";
}
