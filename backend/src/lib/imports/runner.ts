import { formatNumber } from "@bizfinder/shared/format";
import { sql } from "@/config/database";
import { sleep } from "@/lib/fetch";
import { pipelineMode, runImportJob } from "./pipeline";

/**
 * Runs every job of a batch in this process (used by the command-line
 * importers, so a first data load doesn't need the worker running).
 */
export async function runBatchInline(batchId: number, opts: { concurrency?: number; log?: (line: string) => void } = {}) {
  pipelineMode.enqueueChildren = false;
  const log = opts.log ?? console.log;
  const concurrency = opts.concurrency ?? 2;
  const inFlight = new Map<number, Promise<void>>();
  const started = new Set<number>();
  const printed = new Map<number, string>();

  const report = async () => {
    const jobs = await sql<{ id: number; file_name: string; status: string; stage: string; progress: number; rows_read: number; inserted: number; updated: number; rejected: number }[]>`
      SELECT id, file_name, status, stage, progress, rows_read, inserted, updated, rejected FROM import_jobs WHERE batch_id = ${batchId} ORDER BY id`;
    for (const j of jobs) {
      if (j.status === "queued") continue;
      const line =
        j.status === "completed"
          ? `✓ ${j.file_name}: ${formatNumber(j.rows_read)} rows → ${formatNumber(j.inserted)} new, ${formatNumber(j.updated)} updated, ${formatNumber(j.rejected)} rejected`
          : j.status === "expanded"
            ? `• ${j.file_name}: archive expanded`
            : `… ${j.file_name}: ${j.stage} ${Math.round(j.progress * 100)}%${j.rows_read ? ` (${formatNumber(j.rows_read)} rows)` : ""}`;
      if (printed.get(j.id) !== line) {
        printed.set(j.id, line);
        log(`  ${line}`);
      }
    }
  };

  while (true) {
    const queued = await sql<{ id: number }[]>`SELECT id FROM import_jobs WHERE batch_id = ${batchId} AND status = 'queued' ORDER BY id`;
    for (const j of queued) {
      if (inFlight.size >= concurrency) break;
      if (started.has(j.id)) continue;
      started.add(j.id);
      const p = runImportJob(j.id).finally(() => inFlight.delete(j.id));
      inFlight.set(j.id, p);
    }
    if (!inFlight.size && !queued.filter((j) => !started.has(j.id)).length) break;
    await Promise.race([...inFlight.values(), sleep(2000)]);
    await report();
  }
  await report();
  const [batch] = await sql<{ status: string; totals: Record<string, number> }[]>`SELECT status, totals FROM import_batches WHERE id = ${batchId}`;
  return batch;
}
