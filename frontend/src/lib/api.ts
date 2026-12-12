import "server-only";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIES } from "./session-cookie";

/**
 * Server-side client for the BizFinder API, used by server components. Public
 * reference data can be cached for a short time; staff pages always pass the
 * visitor's session cookie and are never cached. Cached data carries tags
 * ("meta", "places") that are cleared as soon as staff save a change (see the
 * /api proxy route), so edits show on the next render instead of after the timeout.
 */
export const BACKEND_URL = (process.env.BACKEND_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

type Options = { revalidate?: number; tags?: string[]; auth?: boolean; allow404?: boolean };

const PROXY_SECRET = process.env.PROXY_SECRET;
const RETRY_WINDOW_MS = 12_000;
const WAKE_WINDOW_MS = 75_000;
/** An answer from the hosting platform rather than from BizFinder (a sleeping service waking up, a gateway error). */
const fromPlatform = (res: Response) =>
  res.headers.get("x-bizfinder") !== "api" && (res.status >= 502 || (res.headers.get("content-type") ?? "").includes("text/html"));

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const h = new Headers({ accept: "application/json" });
  if (opts.auth) {
    const jar = await cookies();
    const session = SESSION_COOKIES.map((name) => jar.get(name)).filter((c) => c !== undefined);
    if (session.length) h.set("cookie", session.map((c) => `${c.name}=${c.value}`).join("; "));
    const incoming = await headers();
    const ua = incoming.get("user-agent");
    if (ua) h.set("user-agent", ua);
    const fwd = incoming.get("x-forwarded-for");
    if (fwd) h.set("x-forwarded-for", fwd);
    // With PROXY_SECRET on both apps, the backend trusts this visitor address (see the /api route).
    const ip = incoming.get("x-real-ip") ?? fwd?.split(",")[0]?.trim();
    if (PROXY_SECRET && ip) {
      h.set("x-bizfinder-proxy", PROXY_SECRET);
      h.set("x-bizfinder-client-ip", ip);
    }
  }
  const init: RequestInit = {
    headers: h,
    ...(opts.revalidate && !opts.auth ? { next: { revalidate: opts.revalidate, tags: opts.tags } } : { cache: "no-store" as const }),
  };
  // A backend that is restarting refuses connections for a few seconds; one on a free plan that sleeps
  // when idle (Render) answers with its host's "waking up" page for about a minute. Both are waited out.
  const started = Date.now();
  let res: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`${BACKEND_URL}${path}`, init);
      if (!fromPlatform(res) || Date.now() - started > WAKE_WINDOW_MS) break;
      await res.body?.cancel().catch(() => {});
    } catch {
      if (Date.now() - started > RETRY_WINDOW_MS) break;
      res = null;
    }
    await new Promise((r) => setTimeout(r, Math.min(500 * 2 ** attempt, 5000)));
  }
  if (!res || fromPlatform(res)) {
    throw new ApiError(503, "The BizFinder service can't be reached right now. Start the backend (npm run dev:backend) or try again in a moment.", "unreachable");
  }
  if (res.ok) return (await res.json()) as T;
  let body: { error?: string; code?: string } = {};
  try {
    body = await res.json();
  } catch {
    // not JSON
  }
  if (res.status === 401 && opts.auth) {
    const here = (await headers()).get("x-pathname") ?? "/admin";
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }
  if (res.status === 404) notFound();
  throw new ApiError(res.status, body.error ?? `The server answered ${res.status}.`, body.code);
}

/** Builds "?a=1&b=2" from page searchParams, skipping empty values. */
export function qs(params: Record<string, string | string[] | number | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    s.set(k, Array.isArray(v) ? v[0] : String(v));
  }
  const out = s.toString();
  return out ? `?${out}` : "";
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function flatParams(sp: SearchParams) {
  const p = await sp;
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
}
