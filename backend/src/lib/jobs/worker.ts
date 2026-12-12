/**
 * The background worker: imports, statistics refreshes, duplicate scans, area reassignment and
 * housekeeping. It runs as its own process (`npm run worker`) or inside the API process
 * (WORKER=embedded: hosts without background workers, such as Render's free plan, and a single
 * server). Jobs are claimed with FOR UPDATE SKIP LOCKED, so any number of workers can run side by
 * side; each processes up to "Files processed at once" (Settings → Imports) jobs concurrently.
 *
 * Inside the API it is idle-friendly: it only queries the database while jobs are queued or running,
 * or while someone used the site in the last few minutes. With nobody around it sends no queries at
 * all, so a database that scales to zero (Neon) can suspend and the free compute hours last.
 */
import os from "node:os";
import { runAsWorker, sql } from "@/config/database";
import { cleanupUploads } from "@/lib/imports/uploads";
import { cleanupMedia } from "@/lib/media";
import { finalizeBatchIfDone } from "@/lib/imports/pipeline";
import { runJob, type JobRecord } from "@/lib/jobs/handlers";
import { enqueueJob } from "@/lib/jobs/queue";
import { lastActivityAt, onWorkerNudge } from "@/lib/jobs/signal";
import { getSettings, getSystemValue, setSystemValue } from "@/lib/settings";

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const HEARTBEAT_PREFIX = "worker:";
/** How long an embedded worker keeps checking for work after the last visitor. */
const IDLE_AFTER_MS = Math.max(15_000, Number(process.env.WORKER_IDLE_MINUTES ?? 5) * 60_000);

export type WorkerOptions = { embedded: boolean; listen: boolean };

let status: { embedded: boolean; running: Map<number, Promise<void>> } | null = null;

/** The worker running in this process, if any (the dashboard shows it as online). */
export function localWorker() {
  return status ? { embedded: status.embedded, running: status.running.size } : null;
}

async function claim() {
  const [job] = await sql<JobRecord[]>`
    UPDATE jobs SET status = 'running', started_at = now(), attempts = attempts + 1, locked_by = ${WORKER_ID}, progress = 0
     WHERE id = (SELECT id FROM jobs WHERE status = 'queued' AND run_after <= now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
    RETURNING id, type, payload, created_by`;
  return job;
}

async function heartbeat(running: number) {
  await setSystemValue(`${HEARTBEAT_PREFIX}${WORKER_ID}`, { id: WORKER_ID, running, at: new Date().toISOString() });
}

/** Jobs left "running" by a worker that stopped (no heartbeat for 2 minutes) are marked as interrupted. */
async function recoverInterrupted() {
  const owners = await sql<{ locked_by: string | null }[]>`SELECT DISTINCT locked_by FROM jobs WHERE status = 'running'`;
  for (const { locked_by } of owners) {
    const [beat] = await sql`SELECT 1 FROM system_settings WHERE key = ${`${HEARTBEAT_PREFIX}${locked_by}`} AND updated_at > now() - interval '2 minutes'`;
    if (beat && locked_by !== WORKER_ID) continue;
    const jobs = await sql<{ id: number; type: string; payload: { importJobId?: number } }[]>`
      UPDATE jobs SET status = 'failed', finished_at = now(), message = 'Interrupted because the worker stopped. Run it again.'
       WHERE status = 'running' AND locked_by IS NOT DISTINCT FROM ${locked_by} RETURNING id, type, payload`;
    const importIds = jobs.filter((j) => j.type === "import" && j.payload.importJobId).map((j) => Number(j.payload.importJobId));
    if (importIds.length) {
      const batches = await sql<{ batch_id: number }[]>`
        UPDATE import_jobs SET status = 'failed', finished_at = now(), stage = 'done',
               error_message = 'Interrupted because the worker stopped. Run the file again; re-importing is safe.'
         WHERE id = ANY(${importIds}) AND status IN ('downloading', 'reading', 'processing') RETURNING batch_id`;
      for (const id of importIds) await sql.unsafe(`DROP TABLE IF EXISTS staging.j${Number(id)}`).catch(() => {});
      for (const b of new Set(batches.map((x) => x.batch_id))) await finalizeBatchIfDone(b);
    }
    if (jobs.length) console.log(`[worker] marked ${jobs.length} interrupted job(s) as failed`);
  }
}

async function maintenance() {
  await sql`DELETE FROM sessions WHERE expires_at < now()`;
  // Sign-in security: failed sign-ins are kept for a day, codes sent by email for an hour (lib/auth/login-guard.ts, email-codes.ts).
  await sql`DELETE FROM login_attempts WHERE created_at < now() - interval '1 day'`;
  await sql`DELETE FROM login_failures WHERE last_failed_at < now() - interval '1 day' AND (blocked_until IS NULL OR blocked_until < now())`;
  await sql`DELETE FROM email_codes WHERE created_at < now() - interval '1 hour'`;
  await sql`DELETE FROM oauth_states WHERE created_at < now() - interval '1 hour'`;
  await sql`DELETE FROM system_settings WHERE key LIKE ${HEARTBEAT_PREFIX + "%"} AND updated_at < now() - interval '1 day'`;
  await sql`DELETE FROM jobs WHERE status IN ('completed', 'cancelled') AND finished_at < now() - interval '30 days'`;
  // Scratch rows of finished imports (each import only needs its own while it runs).
  await sql`DELETE FROM import_seen s USING import_batches b WHERE b.id = s.batch_id AND b.status NOT IN ('queued', 'running', 'finalizing')`;
  const cleaned = await cleanupUploads();
  if (cleaned.uploads || cleaned.batches) console.log(`[worker] removed ${cleaned.uploads} abandoned upload(s) and files of ${cleaned.batches} old import(s)`);
  const images = await cleanupMedia();
  if (images) console.log(`[worker] removed ${images} replaced image(s)`);
  // Once a day, the whole directory is checked for duplicates (imports already merge their own new records).
  const last = await getSystemValue<string>("dedupe.lastFullRun");
  if (!last || Date.now() - last.updatedAt.getTime() > 24 * 3600_000) {
    const [busy] = await sql`SELECT 1 FROM jobs WHERE type = 'duplicate_scan' AND status IN ('queued', 'running') LIMIT 1`;
    await setSystemValue("dedupe.lastFullRun", new Date().toISOString());
    if (!busy) await enqueueJob("duplicate_scan", { scheduled: true });
  }
}

/** Starts the worker loop in this process. Returns a function that stops it (after the running jobs' current step). */
export async function startWorker(opts: WorkerOptions): Promise<{ stop: () => Promise<void> }> {
  const running = new Map<number, Promise<void>>();
  status = { embedded: opts.embedded, running };
  let stopping = false;
  let nudged = true;
  let wake: (() => void) | null = null;
  const nudge = () => {
    nudged = true;
    wake?.();
  };
  const offNudge = onWorkerNudge(nudge);

  const loop = async () => {
    await heartbeat(0);
    await recoverInterrupted();
    if (opts.listen) await sql.listen("bizfinder_jobs", nudge).catch((e) => console.warn("[worker] LISTEN unavailable, polling instead:", e.message));
    console.log(`[worker] ready (${WORKER_ID}${opts.embedded ? ", inside the API" : ""})`);

    let lastBeat = Date.now();
    let lastMaintenance = 0;
    let idle = false;
    while (!stopping) {
      const active = running.size > 0 || nudged || Date.now() - lastActivityAt() < IDLE_AFTER_MS;
      if (opts.embedded && !active) {
        // Nobody around and nothing to do: wait without touching the database.
        if (!idle) console.log("[worker] idle until the next visitor or job");
        idle = true;
        await new Promise<void>((resolve) => (wake = resolve));
        wake = null;
        continue;
      }
      if (idle) console.log("[worker] awake");
      idle = false;
      nudged = false;
      if (Date.now() - lastBeat > 20_000) {
        await heartbeat(running.size).catch(() => {});
        lastBeat = Date.now();
      }
      if (Date.now() - lastMaintenance > 60 * 60_000) {
        await maintenance().catch((e) => console.error("[worker] maintenance failed", e));
        await recoverInterrupted().catch(() => {});
        lastMaintenance = Date.now();
      }
      const limit = (await getSettings().catch(() => null))?.["imports.concurrency"] ?? 2;
      while (running.size < limit && !stopping) {
        const job = await claim().catch((e) => {
          console.error("[worker] could not claim a job:", e.message);
          return undefined;
        });
        if (!job) break;
        console.log(`[worker] job ${job.id} (${job.type}) started`);
        const p = runJob(job)
          .then((ok) => console.log(`[worker] job ${job.id} ${ok ? "finished" : "failed"}`))
          .finally(() => {
            running.delete(job.id);
            nudge();
          });
        running.set(job.id, p);
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, 5000);
      });
      wake = null;
    }
  };

  // Everything the worker runs (and awaits) uses the worker's pool, also inside the API process.
  const done = runAsWorker(() => loop()).catch((err) => {
    console.error("[worker] stopped after an error:", err);
    if (!opts.embedded) process.exit(1);
  });

  return {
    stop: async () => {
      stopping = true;
      offNudge();
      wake?.();
      await Promise.race([done, new Promise((r) => setTimeout(r, 3000))]);
      status = null;
    },
  };
}
