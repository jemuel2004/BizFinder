import fs from "node:fs";
import path from "node:path";
import { slugify } from "@bizfinder/shared/format";
import type { ColumnMapping, SourceKind } from "@bizfinder/shared/constants";
import { sql, type Tx } from "@/config/database";
import { fileNameFromUrl } from "@/lib/fetch";
import { enqueueJob } from "@/lib/jobs/queue";
import { storage } from "@/lib/storage";
import { badRequest } from "@/utils/http";
import { finalizeBatchIfDone } from "./pipeline";

export type NewSource = { name: string; kind: SourceKind; license?: string | null; attribution?: string | null; homepageUrl?: string | null; updateUrl?: string | null };

export type BatchInput = {
  label?: string | null;
  sourceId?: number | null;
  newSource?: NewSource | null;
  isFullSnapshot?: boolean;
  uploadIds?: string[];
  urls?: string[];
  localFiles?: string[];
  mapping?: ColumnMapping | null;
  createdBy: string | null;
  /** False when a command-line import runs the jobs itself instead of the worker. */
  enqueue?: boolean;
};

const SHAPEFILE_PARTS = new Set([".shp", ".dbf", ".prj", ".cpg", ".shx"]);

export async function ensureSource(tx: Tx, input: Pick<BatchInput, "sourceId" | "newSource" | "createdBy">) {
  if (input.sourceId) {
    const [s] = await tx<{ id: number; name: string }[]>`SELECT id, name FROM data_sources WHERE id = ${input.sourceId}`;
    if (!s) throw badRequest("That data source doesn't exist.");
    return s;
  }
  if (input.newSource?.name) {
    const base = slugify(input.newSource.name, 60);
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM data_sources WHERE slug = ${base} OR slug LIKE ${base + "-%"}`;
    const [s] = await tx<{ id: number; name: string }[]>`
      INSERT INTO data_sources (slug, name, kind, license, attribution, homepage_url, update_url, created_by)
      VALUES (${n ? `${base}-${n + 1}` : base}, ${input.newSource.name.trim()}, ${input.newSource.kind}, ${input.newSource.license ?? null},
              ${input.newSource.attribution ?? null}, ${input.newSource.homepageUrl ?? null}, ${input.newSource.updateUrl ?? null}, ${input.createdBy})
      RETURNING id, name`;
    return s;
  }
  const [s] = await tx<{ id: number; name: string }[]>`
    INSERT INTO data_sources (slug, name, kind, description)
    VALUES ('uploaded-files', 'Uploaded files', 'other', 'Files imported without choosing a data source.')
    ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id, name`;
  return s;
}

/**
 * Creates an import batch: a dataset version for the source, and one import
 * job per file. Shapefile parts uploaded separately (.shp, .dbf, .prj…) are
 * grouped into one job by name. Jobs start right away in the worker.
 */
export async function createBatch(input: BatchInput) {
  const uploads = input.uploadIds?.length
    ? await sql<{ id: string; file_name: string; size: number; storage_key: string; status: string }[]>`
        SELECT id, file_name, size::float8 AS size, storage_key, status FROM uploads WHERE id = ANY(${input.uploadIds})`
    : [];
  if (input.uploadIds?.length && uploads.length !== input.uploadIds.length) throw badRequest("Some uploads have expired. Add the files again.");
  const notReady = uploads.find((u) => u.status !== "complete");
  if (notReady) throw badRequest(`“${notReady.file_name}” hasn't finished uploading.`);
  const urls = (input.urls ?? []).map((u) => u.trim()).filter(Boolean);
  for (const u of urls) if (!/^https?:\/\/\S+$/i.test(u)) throw badRequest(`“${u}” isn't a web address (it must start with https://).`);
  const locals = input.localFiles ?? [];
  if (!uploads.length && !urls.length && !locals.length) throw badRequest("Add at least one file or link to import.");

  // Group Shapefile parts by base name; everything else is its own job.
  type Item = { name: string; parts: { from: string; name: string; move: boolean }[]; size: number } | { name: string; url: string };
  const items: Item[] = [];
  const shp = new Map<string, { name: string; parts: { from: string; name: string; move: boolean }[]; size: number }>();
  const files = [
    ...uploads.map((u) => ({ from: storage.path(u.storage_key), name: u.file_name, size: u.size, move: true })),
    ...locals.map((f) => ({ from: path.resolve(f), name: path.basename(f), size: fs.statSync(f).size, move: false })),
  ];
  for (const f of files) {
    const ext = path.extname(f.name).toLowerCase();
    if (SHAPEFILE_PARTS.has(ext)) {
      const base = f.name.slice(0, -ext.length).toLowerCase();
      const g = shp.get(base) ?? { name: "", parts: [], size: 0 };
      g.parts.push({ from: f.from, name: f.name, move: f.move });
      g.size += f.size;
      if (ext === ".shp") g.name = f.name;
      shp.set(base, g);
    } else items.push({ name: f.name, parts: [{ from: f.from, name: f.name, move: f.move }], size: f.size });
  }
  for (const [base, g] of shp) {
    if (!g.name) throw badRequest(`The Shapefile parts for “${base}” are missing the .shp file.`);
    items.push(g);
  }
  for (const url of urls) items.push({ name: fileNameFromUrl(url, "download"), url });

  return sql.begin(async (tx) => {
    const source = await ensureSource(tx, input);
    const label = (input.label?.trim() || `${source.name} · ${new Date().toLocaleDateString("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" })}`).slice(0, 160);
    const [version] = await tx<{ id: number }[]>`
      INSERT INTO dataset_versions (source_id, label, is_full_snapshot, created_by)
      VALUES (${source.id}, ${label}, ${!!input.isFullSnapshot}, ${input.createdBy}) RETURNING id`;
    const [batch] = await tx<{ id: number }[]>`
      INSERT INTO import_batches (label, source_id, version_id, is_full_snapshot, created_by, options)
      VALUES (${label}, ${source.id}, ${version.id}, ${!!input.isFullSnapshot}, ${input.createdBy}, ${tx.json({ files: items.length })})
      RETURNING id`;
    await tx`UPDATE dataset_versions SET batch_id = ${batch.id} WHERE id = ${version.id}`;

    const jobIds: number[] = [];
    for (const item of items) {
      const [job] = await tx<{ id: number }[]>`
        INSERT INTO import_jobs (batch_id, file_name, file_size, source_url, mapping)
        VALUES (${batch.id}, ${item.name}, ${"size" in item ? item.size : null}, ${"url" in item ? item.url : null},
                ${input.mapping ? tx.json(input.mapping as never) : null})
        RETURNING id`;
      if ("parts" in item) {
        const dir = `imports/${batch.id}/${job.id}`;
        let mainKey = "";
        for (const part of item.parts) {
          const key = `${dir}/${part.name}`;
          storage.ensureDir(key);
          if (part.move) fs.renameSync(part.from, storage.path(key));
          else fs.copyFileSync(part.from, storage.path(key));
          if (part.name === item.name) mainKey = key;
        }
        await tx`UPDATE import_jobs SET storage_key = ${mainKey} WHERE id = ${job.id}`;
      }
      jobIds.push(job.id);
      if (input.enqueue !== false) await enqueueJob("import", { importJobId: job.id }, input.createdBy, tx);
    }
    if (uploads.length) await tx`UPDATE uploads SET status = 'used' WHERE id = ANY(${uploads.map((u) => u.id)})`;
    return { batchId: batch.id, jobIds, sourceId: source.id, versionId: version.id, label };
  });
}

/** Runs a job again (after a failure, or with a column mapping chosen by staff). */
export async function retryJob(jobId: number, mapping: ColumnMapping | null, userId: string | null) {
  const [job] = await sql<{ id: number; batch_id: number; status: string }[]>`SELECT id, batch_id, status FROM import_jobs WHERE id = ${jobId}`;
  if (!job) throw badRequest("That import doesn't exist.");
  if (!["failed", "needs_mapping", "cancelled", "completed"].includes(job.status)) throw badRequest("This file is still being processed.");
  await sql.begin(async (tx) => {
    await tx`
      UPDATE import_jobs SET status = 'queued', stage = 'queued', progress = 0, error_message = NULL, finished_at = NULL, started_at = NULL,
             mapping = ${mapping ? tx.json(mapping as never) : tx`mapping`}, inserted = 0, updated = 0, unchanged = 0, duplicates = 0,
             rejected = 0, rows_read = 0, rows_valid = 0, reject_reasons = '{}', sample_errors = '[]', warnings = '[]'
       WHERE id = ${jobId}`;
    await tx`UPDATE import_batches SET status = 'running', finished_at = NULL WHERE id = ${job.batch_id}`;
    await enqueueJob("import", { importJobId: jobId }, userId, tx);
  });
}

/** Stops waiting and running files; a running file stops at its next progress check. */
export async function cancelBatch(batchId: number) {
  await sql`UPDATE import_jobs SET status = 'cancelled', finished_at = now() WHERE batch_id = ${batchId} AND status IN ('queued', 'downloading', 'reading', 'processing')`;
  await finalizeBatchIfDone(batchId);
}
