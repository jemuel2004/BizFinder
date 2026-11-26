import { randomUUID } from "node:crypto";
import { sql } from "@/config/database";
import { clearSettingsCache } from "@/lib/settings";

/**
 * Cross-process events over PostgreSQL LISTEN/NOTIFY. The worker announces finished
 * imports and the API clears its tile and statistics caches, so several API instances on
 * different hosts stay consistent without Redis. The same events are streamed to open
 * browser pages (GET /api/live), which update themselves without a reload.
 */
const CHANNEL = "bizfinder_events";

export type AppEvent =
  | "pois_changed"
  | "settings_changed"
  | "taxonomy_changed"
  | "stats_refreshed"
  /** A staff member's name, photo, role or status changed ({ id }). */
  | "user_changed"
  /** A visitor sent a correction, or staff reviewed one. */
  | "corrections_changed";

export type EventData = Record<string, string | number | boolean | null>;

/** Only signed-in staff receive these on the live stream. */
export const STAFF_EVENTS: ReadonlySet<AppEvent> = new Set<AppEvent>(["user_changed", "corrections_changed"]);

/** This process: its own notifications come back over LISTEN and are skipped (they were handled when emitted). */
const ORIGIN = randomUUID().slice(0, 8);

const listeners = new Map<AppEvent, Set<() => void>>();
const streams = new Set<(event: AppEvent, data: EventData) => void>();

export function onEvent(event: AppEvent, fn: () => void) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event)!.add(fn);
}

/** Every event with its data, for the live stream. Returns the function that unsubscribes. */
export function onAnyEvent(fn: (event: AppEvent, data: EventData) => void) {
  streams.add(fn);
  return () => {
    streams.delete(fn);
  };
}

export async function emit(event: AppEvent, data: EventData = {}) {
  dispatch(event, data);
  await sql`SELECT pg_notify(${CHANNEL}, ${JSON.stringify({ e: event, d: data, o: ORIGIN })})`.catch(() => {});
}

function dispatch(event: AppEvent, data: EventData) {
  if (event === "settings_changed") clearSettingsCache();
  for (const fn of listeners.get(event) ?? []) {
    try {
      fn();
    } catch (err) {
      console.error(`[events] listener for ${event} failed`, err);
    }
  }
  for (const fn of streams) {
    try {
      fn(event, data);
    } catch (err) {
      console.error(`[events] live stream for ${event} failed`, err);
    }
  }
}

function parse(payload: string): { e: AppEvent; d: EventData; o: string | null } {
  try {
    const m = JSON.parse(payload) as { e?: unknown; d?: unknown; o?: unknown };
    if (m && typeof m.e === "string") return { e: m.e as AppEvent, d: (m.d as EventData) ?? {}, o: typeof m.o === "string" ? m.o : null };
  } catch {
    // an older process sends the bare event name
  }
  return { e: payload as AppEvent, d: {}, o: null };
}

export async function listenForEvents() {
  await sql.listen(CHANNEL, (payload) => {
    const m = parse(payload);
    if (m.o !== ORIGIN) dispatch(m.e, m.d);
  });
}
