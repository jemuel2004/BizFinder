/**
 * Real-time updates for open pages. The backend sends small "something changed" events; pages
 * refetch what they show. Two transports, chosen at build time (NEXT_PUBLIC_LIVE_MODE, see
 * next.config.ts):
 *
 * - sse (self-hosting, Docker, a single server): one tab per browser holds a server-sent events
 *   stream (GET /api/live, chosen with the Web Locks API) and relays events to the other tabs over
 *   a BroadcastChannel. When that tab closes, another takes over.
 * - poll (Vercel and other serverless hosts, where a connection held open all day would use up the
 *   plan's function time): each visible tab asks GET /api/live/poll every few seconds in the
 *   console and less often on the public site; hidden tabs don't ask at all.
 *
 * Changes made in this browser are also announced to its other tabs directly, so they update at
 * once whatever the transport.
 */

export type LiveEventType =
  | "pois_changed"
  | "settings_changed"
  | "taxonomy_changed"
  | "stats_refreshed"
  | "user_changed"
  | "corrections_changed"
  /** Only between tabs: someone signed in or out in this browser. */
  | "session_changed"
  /** Events may have been missed (the API restarted): reload everything shown. */
  | "resync";

export type LiveEvent = { type: LiveEventType; data: Record<string, unknown> };
export type LiveStatus = "connecting" | "live" | "offline";

const MODE: "sse" | "poll" = process.env.NEXT_PUBLIC_LIVE_MODE === "poll" ? "poll" : "sse";
const TYPES: LiveEventType[] = ["pois_changed", "settings_changed", "taxonomy_changed", "stats_refreshed", "user_changed", "corrections_changed"];
const CHANNEL = "bizfinder:live";
const LOCK = "bizfinder:live-stream";
/** Poll intervals: staff expect changes quickly; the public site rarely changes. */
const POLL_CONSOLE_MS = 10_000;
const POLL_PUBLIC_MS = 45_000;

type Message =
  | { kind: "event"; event: LiveEvent }
  | { kind: "status"; status: LiveStatus }
  | { kind: "ask" }
  | { kind: "reconnect" };

type PollAnswer = { epoch: string; seq: number; reset?: boolean; events: LiveEvent[] };

class LiveHub {
  status: LiveStatus = "connecting";
  private listeners = new Set<(e: LiveEvent) => void>();
  private statusListeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private source: EventSource | null = null;
  private leader = false;
  private started = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private cursor: { epoch: string; seq: number } | null = null;
  private polling = false;

  start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    if ("BroadcastChannel" in window) {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = (m: MessageEvent<Message>) => this.onMessage(m.data);
    }
    if (MODE === "poll") {
      document.addEventListener("visibilitychange", () => (document.visibilityState === "visible" ? void this.poll() : clearTimeout(this.timer)));
      window.addEventListener("online", () => void this.poll());
      void this.poll();
      return;
    }
    window.addEventListener("online", () => this.leader && this.source?.readyState === EventSource.CLOSED && this.connect());
    if (this.channel && navigator.locks?.request) {
      // Held until this tab closes; then the next waiting tab gets the lock and connects.
      navigator.locks.request(LOCK, () => new Promise<void>(() => this.lead())).catch(() => this.lead());
      this.post({ kind: "ask" });
    } else {
      this.lead();
    }
  }

  /** Listens for events from the server and from this browser's other tabs. */
  subscribe(fn: (e: LiveEvent) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  onStatus(fn: () => void) {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  /** A change made here: this tab and the other tabs react at once, without waiting for the server. */
  announce(type: LiveEventType, data: Record<string, unknown> = {}) {
    const event = { type, data };
    this.deliver(event);
    this.post({ kind: "event", event });
  }

  /** After signing in or out: reopen the stream so it carries (or stops carrying) staff events. */
  reconnect() {
    if (MODE === "poll") return; // every poll carries the current session
    if (this.leader) this.connect();
    else this.post({ kind: "reconnect" });
  }

  // --- poll ---------------------------------------------------------------------------------------
  private async poll() {
    clearTimeout(this.timer);
    if (this.polling || document.visibilityState !== "visible") return;
    this.polling = true;
    try {
      const q = this.cursor ? `?epoch=${encodeURIComponent(this.cursor.epoch)}&since=${this.cursor.seq}` : "";
      const res = await fetch(`/api/live/poll${q}`, { cache: "no-store", headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      const answer = (await res.json()) as PollAnswer;
      const first = !this.cursor;
      this.cursor = { epoch: answer.epoch, seq: answer.seq };
      this.attempt = 0;
      this.setStatus("live", false);
      if (answer.reset && !first) this.deliver({ type: "resync", data: {} });
      for (const event of answer.events ?? []) this.deliver(event);
    } catch {
      this.setStatus("offline", false);
      this.attempt++;
    } finally {
      this.polling = false;
    }
    if (document.visibilityState !== "visible") return;
    const every = location.pathname.startsWith("/admin") ? POLL_CONSOLE_MS : POLL_PUBLIC_MS;
    this.timer = setTimeout(() => void this.poll(), this.attempt ? Math.min(60_000, every * 2 ** Math.min(this.attempt, 3)) : every);
  }

  // --- server-sent events -------------------------------------------------------------------------
  private lead() {
    if (this.leader) return;
    this.leader = true;
    this.connect();
  }

  private connect() {
    clearTimeout(this.timer);
    this.source?.close();
    const es = new EventSource("/api/live");
    this.source = es;
    es.onopen = () => {
      this.attempt = 0;
      this.setStatus("live");
    };
    for (const type of TYPES) {
      es.addEventListener(type, (m) => {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse((m as MessageEvent<string>).data) as Record<string, unknown>;
        } catch {
          // keep empty
        }
        const event = { type, data };
        this.deliver(event);
        this.post({ kind: "event", event });
      });
    }
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        // Refused or the site is restarting: the browser gives up, so retry with a growing pause.
        this.setStatus("offline");
        this.timer = setTimeout(() => this.connect(), Math.min(30_000, 2_000 * 2 ** this.attempt++));
      } else {
        this.setStatus("connecting");
      }
    };
  }

  private onMessage(m: Message) {
    if (m.kind === "event") this.deliver(m.event);
    else if (m.kind === "status") {
      if (!this.leader && MODE === "sse") this.setStatus(m.status, false);
    } else if (m.kind === "ask") {
      if (this.leader) this.post({ kind: "status", status: this.status });
    } else if (m.kind === "reconnect") {
      if (this.leader) this.connect();
    }
  }

  private deliver(event: LiveEvent) {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch (err) {
        console.error("[live]", err);
      }
    }
  }

  private setStatus(status: LiveStatus, share = true) {
    if (share) this.post({ kind: "status", status });
    if (status === this.status) return;
    this.status = status;
    for (const fn of this.statusListeners) fn();
  }

  private post(m: Message) {
    try {
      this.channel?.postMessage(m);
    } catch {
      // the channel is closed while the page unloads
    }
  }
}

export const live = new LiveHub();
