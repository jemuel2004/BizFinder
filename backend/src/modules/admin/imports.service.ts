import type { ImportBatch, ImportJob } from "@bizfinder/shared/types";
import { sql } from "@/config/database";

type JobRow = {
  id: number; batch_id: number; parent_id: number | null; file_name: string; file_size: number | null; format: string | null; status: string;
  stage: string; progress: number; rows_read: number; rows_valid: number; inserted: number; updated: number; unchanged: number; duplicates: number;
  rejected: number; reject_reasons: Record<string, number>; warnings: string[]; error_message: string | null; error_report_key: string | null;
  detected_columns: string[] | null; mapping: Record<string, string> | null; sample_errors: ImportJob["sampleErrors"]; timings: Record<string, number>;
  created_at: Date; started_at: Date | null; finished_at: Date | null;
};

export const mapJob = (j: JobRow): ImportJob => ({
  id: j.id, batchId: j.batch_id, parentId: j.parent_id, fileName: j.file_name, fileSize: j.file_size === null ? null : Number(j.file_size),
  format: j.format as ImportJob["format"], status: j.status as ImportJob["status"], stage: j.stage as ImportJob["stage"], progress: j.progress,
  rowsRead: j.rows_read, rowsValid: j.rows_valid, inserted: j.inserted, updated: j.updated, unchanged: j.unchanged, duplicates: j.duplicates,
  rejected: j.rejected, rejectReasons: j.reject_reasons ?? {}, warnings: j.warnings ?? [], errorMessage: j.error_message,
  hasErrorReport: !!j.error_report_key, detectedColumns: j.detected_columns, mapping: j.mapping, sampleErrors: j.sample_errors ?? [],
  timings: j.timings ?? {}, createdAt: j.created_at.toISOString(), startedAt: j.started_at?.toISOString() ?? null, finishedAt: j.finished_at?.toISOString() ?? null,
});

type BatchRow = {
  id: number; label: string; status: string; source_id: number | null; source_name: string | null; version_id: number | null;
  is_full_snapshot: boolean; created_by: string | null; created_at: Date; started_at: Date | null; finished_at: Date | null;
  totals: Record<string, number>; missing_count: number | null; jobs: number; done: number; live: Record<string, number> | null;
};

const BATCH_SELECT = sql`
  SELECT b.id, b.label, b.status, b.source_id, s.name AS source_name, b.version_id, b.is_full_snapshot, u.full_name AS created_by,
         b.created_at, b.started_at, b.finished_at, b.totals, b.missing_count,
         (SELECT count(*) FROM import_jobs j WHERE j.batch_id = b.id AND j.status <> 'expanded')::int AS jobs,
         (SELECT count(*) FROM import_jobs j WHERE j.batch_id = b.id AND j.status IN ('completed', 'failed', 'cancelled', 'needs_mapping'))::int AS done,
         (SELECT jsonb_build_object('rowsRead', sum(rows_read), 'inserted', sum(inserted), 'updated', sum(updated), 'unchanged', sum(unchanged),
                                    'duplicates', sum(duplicates), 'rejected', sum(rejected))
            FROM import_jobs j WHERE j.batch_id = b.id AND j.status <> 'expanded') AS live
    FROM import_batches b
    LEFT JOIN data_sources s ON s.id = b.source_id
    LEFT JOIN users u ON u.id = b.created_by`;

const mapBatch = (b: BatchRow): ImportBatch => {
  const t = b.status === "running" || b.status === "queued" || !b.totals?.rowsRead ? b.live ?? {} : b.totals;
  return {
    id: b.id, label: b.label, status: b.status as ImportBatch["status"], source: b.source_id ? { id: b.source_id, name: b.source_name ?? "" } : null,
    versionId: b.version_id, isFullSnapshot: b.is_full_snapshot, createdBy: b.created_by, createdAt: b.created_at.toISOString(),
    startedAt: b.started_at?.toISOString() ?? null, finishedAt: b.finished_at?.toISOString() ?? null,
    totals: { rowsRead: Number(t.rowsRead ?? 0), inserted: Number(t.inserted ?? 0), updated: Number(t.updated ?? 0), unchanged: Number(t.unchanged ?? 0), duplicates: Number(t.duplicates ?? 0), rejected: Number(t.rejected ?? 0) },
    jobCount: b.jobs, jobsDone: b.done, missingCount: b.missing_count,
  };
};

export async function listBatches(limit: number, offset = 0, sourceId: number | null = null) {
  const rows = await sql<BatchRow[]>`${BATCH_SELECT} ${sourceId ? sql`WHERE b.source_id = ${sourceId}` : sql``} ORDER BY b.id DESC LIMIT ${limit} OFFSET ${offset}`;
  return rows.map(mapBatch);
}

export async function getBatch(id: number): Promise<ImportBatch | null> {
  const [row] = await sql<BatchRow[]>`${BATCH_SELECT} WHERE b.id = ${id}`;
  if (!row) return null;
  const jobs = await sql<JobRow[]>`SELECT * FROM import_jobs WHERE batch_id = ${id} ORDER BY id`;
  return { ...mapBatch(row), jobs: jobs.map(mapJob) };
}

export async function getJob(id: number) {
  const [row] = await sql<JobRow[]>`SELECT * FROM import_jobs WHERE id = ${id}`;
  return row ? { job: mapJob(row), errorReportKey: row.error_report_key } : null;
}
