/**
 * Forwards the browser's /api requests (search, tiles, uploads, exports) to the
 * backend, streaming the response. Keeps the API on this site's own origin, so the
 * session cookie works and no CORS setup is needed, wherever each app is hosted.
 * A reverse proxy that routes /api straight to the backend makes this unused.
 *
 * When the backend can't be reached for a moment (it is restarting), requests are
 * retried for up to ~12 seconds. A backend on a free plan that sleeps when idle
 * (Render) answers with its host's "waking up" page for about a minute: those
 * answers are recognised (they lack our X-BizFinder header) and retried for up to
 * 75 seconds, so visitors wait a little instead of seeing an error.
 *
 * With PROXY_SECRET set here and on the backend, the visitor's IP address is
 * forwarded in a header the backend can trust (sign-in throttling, rate limits and
 * the audit log then see the visitor, not this proxy's servers).
 *
 * When staff save a change, the data this site caches for server rendering (settings,
 * logo, categories, places) is cleared at once, so the next page shows the change.
 */
import { revalidateTag } from "next/cache";

/** Long downloads and uploads (Vercel Hobby allows up to 300 seconds). */
export const maxDuration = 300;

const BACKEND_URL = (process.env.BACKEND_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const PROXY_SECRET = process.env.PROXY_SECRET;

const SKIP_REQUEST = new Set(["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "x-bizfinder-proxy", "x-bizfinder-client-ip"]);
const SKIP_RESPONSE = new Set(["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length"]);
/** Bodies up to this size are kept in memory so the request can be sent again (upload pieces are 4 MB). */
const RETRYABLE_BODY = 9 * 1024 * 1024;
const RETRY_WINDOW_MS = 12_000;
const WAKE_WINDOW_MS = 75_000;

function connectionCode(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.cause?.code ?? e?.code ?? "";
}

/** The request never reached the backend: safe to send again, whatever the method. */
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "ECONNRESET_BEFORE_SEND"]);
/** The connection broke while waiting: only safe to repeat for reads. */
const BROKEN = new Set(["ECONNRESET", "UND_ERR_SOCKET", "EPIPE", "UND_ERR_CLOSED"]);

/** An answer from the hosting platform rather than from BizFinder (a sleeping service waking up, a gateway error). */
const fromPlatform = (res: Response) =>
  res.headers.get("x-bizfinder") !== "api" && (res.status >= 502 || (res.headers.get("content-type") ?? "").includes("text/html"));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The visitor's IP address as this host saw it (Vercel sets x-real-ip and x-forwarded-for). */
function visitorIp(request: Request) {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

async function forward(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = new URL(request.url);
  const target = `${BACKEND_URL}/api/${path.map(encodeURIComponent).join("/")}${url.search}`;
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!SKIP_REQUEST.has(key)) headers.set(key, value);
  });
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  const ip = visitorIp(request);
  if (PROXY_SECRET && ip) {
    headers.set("x-bizfinder-proxy", PROXY_SECRET);
    headers.set("x-bizfinder-client-ip", ip);
  }

  const read = request.method === "GET" || request.method === "HEAD";
  const size = Number(request.headers.get("content-length") ?? "-1");
  // Small bodies are buffered so they can be retried; large or unknown-size bodies stream once.
  const body: BodyInit | null = read ? null : size >= 0 && size <= RETRYABLE_BODY ? await request.arrayBuffer() : request.body;
  const canRepeat = read || body instanceof ArrayBuffer;

  const started = Date.now();
  let upstream: Response | null = null;
  let waking = false;
  for (let attempt = 0; ; attempt++) {
    try {
      upstream = await fetch(target, {
        method: request.method,
        headers,
        body,
        duplex: "half",
        redirect: "manual",
        signal: request.signal,
      } as RequestInit);
      // The platform answered for a backend that is waking up: BizFinder never saw the request, so it can be repeated.
      if (fromPlatform(upstream) && canRepeat && Date.now() - started < WAKE_WINDOW_MS) {
        waking = true;
        await upstream.body?.cancel().catch(() => {});
        upstream = null;
        await sleep(Math.min(1000 * 2 ** attempt, 5000));
        continue;
      }
      break;
    } catch (err) {
      if (request.signal.aborted) return new Response(null, { status: 499 });
      const code = connectionCode(err);
      const window = waking ? WAKE_WINDOW_MS : RETRY_WINDOW_MS;
      const retry = canRepeat && (NOT_SENT.has(code) || (read && BROKEN.has(code))) && Date.now() - started < window;
      if (!retry) break;
      await sleep(Math.min(250 * 2 ** attempt, 2000));
    }
  }
  if (!upstream) {
    return Response.json(
      {
        error: waking
          ? "BizFinder's server is waking up (it sleeps when nobody has visited for a while). Please try again in a minute."
          : "BizFinder is starting up or restarting. Please try again in a few seconds.",
        code: "unreachable",
      },
      { status: 503, headers: { "retry-after": waking ? "20" : "5", "cache-control": "no-store", "x-bizfinder": "web" } },
    );
  }
  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!SKIP_RESPONSE.has(key) && key !== "set-cookie") out.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) out.append("set-cookie", cookie);
  out.set("x-bizfinder", "web");
  if (!read && upstream.ok) clearCaches(path);
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}

/** Console changes (except file uploads, which change nothing until the worker imports them). */
function clearCaches(path: string[]) {
  if (path[0] !== "admin" || path[1] === "imports") return;
  try {
    revalidateTag("meta", { expire: 0 });
    revalidateTag("places", { expire: 0 });
  } catch (err) {
    console.warn("[api] could not clear cached pages:", (err as Error).message);
  }
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
