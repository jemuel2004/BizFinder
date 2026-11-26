import { AsyncLocalStorage } from "node:async_hooks";
import { timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import type { SessionUser } from "@bizfinder/shared/types";

/**
 * Per-request state available to any code running for the request (session,
 * audit logging) without passing it through every call. Background jobs and
 * scripts run outside it.
 */
type RequestState = { req: Request; res: Response; user?: Promise<SessionUser | null> };

const storage = new AsyncLocalStorage<RequestState>();

export function runInRequest(req: Request, res: Response, fn: () => void) {
  storage.run({ req, res }, fn);
}

export const requestState = () => storage.getStore();

const clean = (ip: string | null | undefined) =>
  ip ? ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "").replace(/^::ffff:/, "") || null : null;

function sameSecret(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The visitor's IP address. Behind the frontend's /api proxy on another host (Vercel → Render), every
 * request comes from the proxy's servers. With PROXY_SECRET set on both, the proxy forwards the
 * visitor's address in X-BizFinder-Client-IP and proves it with X-BizFinder-Proxy, which nobody else
 * can fake. Otherwise Express's req.ip (X-Forwarded-For from trusted proxies, see TRUST_PROXY).
 */
export function clientIp(req: Request): string | null {
  const secret = process.env.PROXY_SECRET;
  const proof = req.get("x-bizfinder-proxy");
  if (secret && proof && sameSecret(proof, secret)) {
    const forwarded = clean(req.get("x-bizfinder-client-ip")?.slice(0, 64));
    if (forwarded) return forwarded;
  }
  return clean(req.ip);
}

/** The client's IP address for the request being handled (see clientIp). */
export function requestIp(): string | null {
  const req = storage.getStore()?.req;
  return req ? clientIp(req) : null;
}

export const requestUserAgent = () => storage.getStore()?.req.get("user-agent")?.slice(0, 300) ?? null;
