import { sql, type Db } from "@/config/database";
import { nudgeWorker } from "./signal";

export type JobType = "import" | "refresh_stats" | "duplicate_scan" | "reassign_areas" | "reclassify";

/** Queues background work for the worker process and wakes it immediately. */
export async function enqueueJob(type: JobType, payload: Record<string, unknown>, createdBy: string | null = null, db: Db = sql) {
  const [job] = await db<{ id: number }[]>`
    INSERT INTO jobs (type, payload, created_by) VALUES (${type}, ${db.json(payload as never)}, ${createdBy}) RETURNING id`;
  await db`SELECT pg_notify('bizfinder_jobs', ${String(job.id)})`;
  // A worker in this process (WORKER=embedded) is woken directly; others get the NOTIFY.
  setTimeout(nudgeWorker, 50);
  return Number(job.id);
}

/** Queues a statistics refresh unless one is already waiting. */
export async function queueStatsRefresh(db: Db = sql) {
  const [pending] = await db`SELECT 1 FROM jobs WHERE type = 'refresh_stats' AND status = 'queued' LIMIT 1`;
  if (!pending) await enqueueJob("refresh_stats", {}, null, db);
}
