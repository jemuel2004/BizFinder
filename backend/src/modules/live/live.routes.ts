import { randomUUID } from "node:crypto";
import { Router } from "express";
import { getCurrentUser } from "@/lib/auth";
import { onAnyEvent, STAFF_EVENTS, type AppEvent, type EventData } from "@/lib/events";
import { handle, queryRecord } from "@/utils/http";

export const liveRouter = Router();

/**
 * Live updates for open pages: settings and logo, categories, places and statistics, and for
 * signed-in staff, profile changes and new corrections. Events only say what changed; pages fetch
 * the new data themselves. Two ways to receive them:
 *
 *   GET /api/live        server-sent events, one long connection (self-hosting, Docker, a single server)
 *   GET /api/live/poll   short polls (serverless frontends such as Vercel, where a connection held open
 *                        all day would use up the plan's function time)
 *
 * Neither touches the database, so open tabs don't keep a database that scales to zero awake.
 */

// --- Polling: the latest events of this process, numbered ---------------------------------------
const EPOCH = randomUUID().slice(0, 8);
const KEEP = 500;
let seq = 0;
const recent: { seq: number; type: AppEvent; data: EventData }[] = [];
onAnyEvent((type, data) => {
  recent.push({ seq: ++seq, type, data });
  if (recent.length > KEEP) recent.shift();
});

/**
 * ?epoch=…&since=… → the events after `since`. A new epoch (the API restarted) or a gap (events
 * dropped out of the window) answers reset: true, and the page simply reloads its data.
 */
liveRouter.get("/live/poll", handle(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const q = queryRecord(req);
  const since = Number(q.since);
  if (q.epoch !== EPOCH || !Number.isInteger(since) || since < 0 || since > seq) {
    return { epoch: EPOCH, seq, reset: !!q.epoch, events: [] };
  }
  const oldest = recent[0]?.seq ?? seq + 1;
  if (since < oldest - 1) return { epoch: EPOCH, seq, reset: true, events: [] };
  let events = recent.filter((e) => e.seq > since);
  // The session is only looked up when there is a staff-only event to hand out.
  if (events.some((e) => STAFF_EVENTS.has(e.type)) && !(await getCurrentUser().catch(() => null))) {
    events = events.filter((e) => !STAFF_EVENTS.has(e.type));
  }
  return { epoch: EPOCH, seq, events: events.map(({ type, data }) => ({ type, data })) };
}));

// --- Server-sent events -------------------------------------------------------------------------
/** Open streams on this API process (each browser keeps one, shared by all its tabs). */
const MAX_STREAMS = 5000;
let open = 0;

liveRouter.get("/live", async (req, res) => {
  if (open >= MAX_STREAMS) {
    res.status(503).setHeader("Retry-After", "30").json({ error: "Too many live connections right now.", code: "busy" });
    return;
  }
  const user = await getCurrentUser().catch(() => null);
  open++;
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    // no-transform keeps compression middleware (and proxies) from buffering the stream
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  req.socket.setNoDelay(true);
  req.socket.setKeepAlive(true, 30_000);

  const write = (chunk: string) => {
    if (!res.writableEnded && !res.destroyed) res.write(chunk);
  };
  write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ staff: !!user, userId: user?.id ?? null })}\n\n`);

  const off = onAnyEvent((event, data) => {
    if (STAFF_EVENTS.has(event) && !user) return;
    write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  });
  // Comments keep idle connections open through proxies and load balancers.
  const beat = setInterval(() => write(": keep-alive\n\n"), 20_000);

  let closed = false;
  res.on("close", () => {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    off();
    open--;
  });
});
