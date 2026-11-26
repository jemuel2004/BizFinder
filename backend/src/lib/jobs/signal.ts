/**
 * In-process signals for the worker: a job was queued by this process, or a visitor is using the site.
 * A worker running inside the API (WORKER=embedded) sleeps without touching the database until one of
 * these arrives, so a database that scales to zero can suspend while nobody is around.
 */
const listeners = new Set<() => void>();
let lastActivity = 0;

export function onWorkerNudge(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Wakes a worker in this process (no-op when the worker runs elsewhere; it gets NOTIFY instead). */
export function nudgeWorker() {
  for (const fn of listeners) fn();
}

/** A request from a person (not a health check or live-update poll). */
export function noteActivity() {
  const wasQuiet = Date.now() - lastActivity > 30_000;
  lastActivity = Date.now();
  if (wasQuiet) nudgeWorker();
}

export const lastActivityAt = () => lastActivity;
