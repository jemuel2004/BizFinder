/**
 * The import pipeline. One import job = one file:
 *
 *   1. read      stream the file (any supported format) → normalize, classify and
 *                validate each row in JavaScript → COPY valid rows into an
 *                UNLOGGED staging table; rejected rows go to a CSV error report
 *   2. locate    match every point to its barangay, city/municipality, province
 *                and region with point-in-polygon lookups on pre-cut boundary
 *                pieces, split across several database connections
 *   3. merge     compare with existing records from the same source by their
 *                source id: insert new, update changed (keeping fields staff
 *                corrected, with a field-level change history), skip unchanged
 *   4. dedupe    merge new records that are the same place as an existing one
 *
 * Archives are expanded into one job per file, so a ZIP of 30 CSVs imports in
 * parallel. Batches finish when all their jobs have, then refresh statistics.
 */
import fs from "node:fs";
import path from "node:path";
import { finished } from "node:stream/promises";
import { stringify } from "csv-stringify";
import { REJECT_REASONS, type ColumnMapping, type ImportFormat, type ImportStage, type RejectReason } from "@bizfinder/shared/constants";
import { sql, type Db } from "@/config/database";
import { audit } from "@/lib/audit";
import { mergeImportDuplicates } from "@/lib/duplicates";
import { emit } from "@/lib/events";
import { downloadFile, fileNameFromUrl } from "@/lib/fetch";
import { enqueueJob, queueStatsRefresh } from "@/lib/jobs/queue";
import { getSettings } from "@/lib/settings";
import { storage } from "@/lib/storage";
import { Classifier } from "./classifier";
import { CopyWriter } from "./copy";
import { detectFormat, extractArchive, importableFiles, readerFor } from "./formats";
import { createNormalizer, detectMapping, mappingIsUsable, STAGED_COLUMNS, type Rejection } from "./normalize";
import type { RawRecord } from "./readers/types";

/** A failure with a message meant for the person who ran the import. */
export class ImportError extends Error {}
class Cancelled extends Error {}

/** Command-line imports process jobs themselves, so files expanded from archives aren't queued for the worker. */
export const pipelineMode = { enqueueChildren: true };

type JobRow = {
  id: number; batch_id: number; parent_id: number | null; file_name: string; storage_key: string | null; source_url: string | null;
  format: ImportFormat | null; status: string; mapping: ColumnMapping | null; source_id: number; version_id: number | null;
  is_full_snapshot: boolean; created_by: string | null;
};

type Progress = { stage?: ImportStage; progress?: number; rowsRead?: number; rowsValid?: number; rejected?: number };

/** Throttled progress writes that also notice cancellation. */
function reporter(jobId: number) {
  let last = 0;
  return async (p: Progress, force = false) => {
    const now = Date.now();
    if (!force && now - last < 750) return;
    last = now;
    const [row] = await sql<{ status: string }[]>`
      UPDATE import_jobs SET stage = coalesce(${p.stage ?? null}, stage), progress = coalesce(${p.progress ?? null}::real, progress),
             rows_read = coalesce(${p.rowsRead ?? null}::int, rows_read), rows_valid = coalesce(${p.rowsValid ?? null}::int, rows_valid),
             rejected = coalesce(${p.rejected ?? null}::int, rejected)
       WHERE id = ${jobId} RETURNING status`;
    if (row?.status === "cancelled") throw new Cancelled();
  };
}

/** Runs a statement, printing its plan first when BIZFINDER_EXPLAIN=1 (for tuning large imports). */
async function explain(db: Db, query: string, params: unknown[]) {
  if (process.env.BIZFINDER_EXPLAIN === "1") {
    const plan = await db.unsafe(`EXPLAIN ${query}`, params as never[]);
    console.log(`[import] plan:\n${plan.map((r) => (r as Record<string, string>)["QUERY PLAN"]).join("\n")}`);
  }
  return db.unsafe(query, params as never[]);
}

/** Runs fn over 1..total split into `parts` ranges, concurrently (each on its own connection). */
async function inRanges(total: number, parts: number, fn: (lo: number, hi: number) => Promise<unknown>) {
  const n = Math.max(1, Math.min(parts, Math.ceil(total / 5000)));
  const size = Math.ceil(total / n);
  await Promise.all(Array.from({ length: n }, (_, i) => fn(i * size + 1, (i + 1) * size)));
}

export async function runImportJob(importJobId: number) {
  const [job] = await sql<JobRow[]>`
    SELECT j.id, j.batch_id, j.parent_id, j.file_name, j.storage_key, j.source_url, j.format, j.status, j.mapping,
           b.source_id, b.version_id, b.is_full_snapshot, b.created_by
      FROM import_jobs j JOIN import_batches b ON b.id = j.batch_id
     WHERE j.id = ${importJobId}`;
  if (!job || job.status !== "queued") return;
  await sql`UPDATE import_batches SET status = 'running', started_at = coalesce(started_at, now()) WHERE id = ${job.batch_id} AND status = 'queued'`;
  await sql`UPDATE import_jobs SET status = 'reading', stage = 'reading', started_at = now(), progress = 0, error_message = NULL WHERE id = ${job.id} AND status = 'queued'`;

  const report = reporter(job.id);
  const started = Date.now();
  const timings: Record<string, number> = {};
  let lapStart = Date.now();
  const lap = (name: string) => {
    timings[name] = Date.now() - lapStart;
    lapStart = Date.now();
  };
  const table = `staging.j${job.id}`;

  try {
    let key = job.storage_key;
    if (!key && job.source_url) {
      key = await download(job, report);
      lap("download");
    }
    if (!key || !storage.exists(key)) throw new ImportError("The file is no longer available. Upload it again.");
    const file = storage.path(key);
    const format = job.format ?? detectFormat(job.file_name, file);
    if (!format) {
      throw new ImportError(
        /\.xls$/i.test(job.file_name)
          ? "Old Excel files (.xls) can't be read. Open the file in Excel and save it as .xlsx or CSV."
          : `“${job.file_name}” isn't a format BizFinder can read. Use CSV, Excel (.xlsx), JSON, GeoJSON, KML/KMZ, a zipped Shapefile, GeoPackage or OpenStreetMap XML.`,
      );
    }
    await sql`UPDATE import_jobs SET format = ${format}, file_size = ${fs.statSync(file).size} WHERE id = ${job.id}`;
    if (format === "zip") {
      await expand(job, file);
      return;
    }
    await processFile(job, file, format, report, table, lap, timings, started);
  } catch (err) {
    await sql.unsafe(`DROP TABLE IF EXISTS ${table}`).catch(() => {});
    if (err instanceof Cancelled) {
      await sql`UPDATE import_jobs SET finished_at = now(), stage = 'done' WHERE id = ${job.id}`;
    } else {
      const message = err instanceof ImportError ? err.message : `The import stopped because of an unexpected error: ${(err as Error).message}`;
      if (!(err instanceof ImportError)) console.error(`[import] job ${job.id} failed`, err);
      await sql`
        UPDATE import_jobs SET status = 'failed', error_message = ${message}, finished_at = now(), stage = 'done',
               timings = ${sql.json({ ...timings, total: Date.now() - started })}
         WHERE id = ${job.id} AND status <> 'cancelled'`;
    }
  } finally {
    await finalizeBatchIfDone(job.batch_id).catch((e) => console.error("[import] finalize failed", e));
  }
}

async function download(job: JobRow, report: ReturnType<typeof reporter>) {
  await sql`UPDATE import_jobs SET status = 'downloading', stage = 'downloading' WHERE id = ${job.id} AND status <> 'cancelled'`;
  const name = /^https?:/i.test(job.file_name) ? fileNameFromUrl(job.source_url!, "download") : job.file_name.replace(/[^\w.-]+/g, "_");
  const key = `imports/${job.batch_id}/${job.id}/${name}`;
  storage.ensureDir(key);
  let lastReport = 0;
  try {
    await downloadFile(job.source_url!, storage.path(key), {
      onProgress: (bytes, total) => {
        if (Date.now() - lastReport < 1000) return;
        lastReport = Date.now();
        void report({ progress: total ? bytes / total : 0 }).catch(() => {});
      },
    });
  } catch (err) {
    throw new ImportError(`The file couldn't be downloaded: ${(err as Error).message}`);
  }
  await sql`
    UPDATE import_jobs SET storage_key = ${key}, file_name = ${name}, file_size = ${storage.size(key)}, status = 'reading', stage = 'reading', progress = 0
     WHERE id = ${job.id} AND status <> 'cancelled'`;
  return key;
}

/** Expands an archive into child jobs, one per readable file (Shapefile parts stay together). */
async function expand(job: JobRow, file: string) {
  const dirKey = `imports/${job.batch_id}/${job.id}/files`;
  const dir = storage.path(`${dirKey}/.keep`).replace(/[\\/]\.keep$/, "");
  fs.mkdirSync(dir, { recursive: true });
  const files = importableFiles(await extractArchive(file, dir));
  if (!files.length) throw new ImportError("This archive doesn't contain any file BizFinder can read.");
  const toKey = (abs: string) => path.relative(storage.root, abs).split(path.sep).join("/");
  await sql.begin(async (tx) => {
    for (const f of files) {
      const name = path.relative(dir, f).split(path.sep).join("/");
      const [child] = await tx<{ id: number }[]>`
        INSERT INTO import_jobs (batch_id, parent_id, file_name, file_size, storage_key)
        VALUES (${job.batch_id}, ${job.id}, ${name}, ${fs.statSync(f).size}, ${toKey(f)}) RETURNING id`;
      if (pipelineMode.enqueueChildren) await enqueueJob("import", { importJobId: child.id }, null, tx);
    }
    await tx`
      UPDATE import_jobs SET status = 'expanded', stage = 'done', progress = 1, finished_at = now(),
             warnings = ${tx.json([`Contains ${files.length} file${files.length === 1 ? "" : "s"}, each imported on its own.`])}
       WHERE id = ${job.id}`;
  });
}

async function processFile(
  job: JobRow, file: string, format: ImportFormat, report: ReturnType<typeof reporter>, table: string,
  lap: (n: string) => void, timings: Record<string, number>, started: number,
) {
  const settings = await getSettings();
  const classifier = await Classifier.load();
  if (!classifier.ready) throw new ImportError("There are no categories yet. Run `npm run db:seed` first.");

  const warnings: string[] = [];
  const rejectCounts: Partial<Record<RejectReason, number>> = {};
  const samples: { row: number; reason: string; name: string | null }[] = [];
  let fileProgress = 0;
  const iterator = readerFor(format, file, {
    progress: (done, total) => (fileProgress = total > 0 ? Math.min(1, done / total) : 0),
    warn: (m) => warnings.length < 20 && warnings.push(m),
  })[Symbol.asyncIterator]();

  // Peek at the first records to work out the column mapping.
  const head: RawRecord[] = [];
  try {
    while (head.length < 300) {
      const r = await iterator.next();
      if (r.done) break;
      head.push(r.value);
    }
  } catch (err) {
    throw new ImportError(`The file couldn't be read: ${(err as Error).message}`);
  }
  if (!head.length) throw new ImportError("No records were found in this file.");
  const headers = [...new Set(head.flatMap((r) => Object.keys(r.props)))].filter((h) => !h.startsWith("_"));
  const hasGeometry = head.some((r) => r.point);
  const mapping: ColumnMapping = job.mapping ?? detectMapping(headers);
  const usable = mappingIsUsable(mapping, hasGeometry, headers);
  if (!usable.ok) {
    await sql`
      UPDATE import_jobs SET status = 'needs_mapping', stage = 'done', progress = 0, finished_at = now(),
             detected_columns = ${headers.slice(0, 300)}, mapping = ${sql.json(mapping as never)},
             error_message = ${usable.hasLocation ? "Choose which column holds the place names, then run the file again." : "Choose the latitude and longitude columns (or one coordinates column), then run the file again."}
       WHERE id = ${job.id} AND status <> 'cancelled'`;
    return;
  }
  await sql`UPDATE import_jobs SET detected_columns = ${headers.slice(0, 300)}, mapping = ${sql.json(mapping as never)} WHERE id = ${job.id}`;
  const isTabular = format === "csv" || format === "tsv" || format === "xlsx" || (format === "json" && !hasGeometry);
  const normalizer = createNormalizer({ mapping, classifier, skipUnnamed: settings["imports.skipUnnamed"], isTabular });

  // Error report (CSV), written as rows are rejected.
  const errKey = `imports/${job.batch_id}/${job.id}/errors.csv`;
  storage.ensureDir(errKey);
  const errOut = fs.createWriteStream(storage.path(errKey));
  const errCsv = stringify({ header: true, columns: ["row", "reason", "name", "detail"], bom: true });
  errCsv.pipe(errOut);
  let rejected = 0;
  const reject = (r: Rejection) => {
    rejected++;
    rejectCounts[r.reason] = (rejectCounts[r.reason] ?? 0) + 1;
    if (samples.length < 50) samples.push({ row: r.row, reason: r.reason, name: r.name });
    errCsv.write([r.row, REJECT_REASONS[r.reason], r.name ?? "", r.detail ?? ""]);
  };

  // Staging table + COPY
  await sql.unsafe(`DROP TABLE IF EXISTS ${table}`);
  await sql.unsafe(`
    CREATE UNLOGGED TABLE ${table} (
      seq int NOT NULL, row_no int NOT NULL, source_ref text, name text NOT NULL, alt_name text, subcategory_id int, category_id smallint,
      category_hint text, description text, street text, house_number text, address_full text, postcode text, phone text, email text,
      website text, opening_hours text, source_url text, source_updated_at timestamptz, tags jsonb, geom geometry, srid int,
      content_hash text, unclassified boolean, city_code text, barangay_code text, province_code text, region_code text,
      reject text, poi_id bigint, action text)`);
  const columns = ["seq", ...STAGED_COLUMNS];
  const copy = new CopyWriter(await sql`COPY ${sql(table)} (${sql(columns)}) FROM STDIN`.writable());

  let rowsRead = 0;
  let valid = 0;
  let projected = false;
  const handle = async (rec: RawRecord) => {
    rowsRead++;
    const res = normalizer.normalize(rec);
    if (!res.ok) reject(res.rejection);
    else {
      valid++;
      if (res.row.srid !== 4326) projected = true;
      await copy.write([valid, ...STAGED_COLUMNS.map((c) => res.row[c])]);
    }
    if (rowsRead % 2000 === 0) await report({ progress: 0.02 + fileProgress * 0.58, rowsRead, rowsValid: valid, rejected });
  };
  try {
    for (const r of head) await handle(r);
    for (let r = await iterator.next(); !r.done; r = await iterator.next()) await handle(r.value);
    await copy.end();
  } catch (err) {
    errCsv.end();
    if (err instanceof Cancelled || err instanceof ImportError) throw err;
    throw new ImportError(`The file couldn't be read near row ${rowsRead + 1}: ${(err as Error).message}`);
  }
  if (normalizer.swapped) warnings.push(`${normalizer.swapped.toLocaleString()} rows had latitude and longitude swapped; they were corrected.`);
  lap("read");
  await report({ stage: "locating", progress: 0.6, rowsRead, rowsValid: valid, rejected }, true);
  await sql`UPDATE import_jobs SET status = 'processing' WHERE id = ${job.id} AND status <> 'cancelled'`;

  // --- Locate -----------------------------------------------------------------
  await sql.unsafe(`CREATE UNIQUE INDEX ON ${table} (seq)`);
  await sql.unsafe(`CREATE INDEX ON ${table} (source_ref)`);
  await sql.unsafe(`ANALYZE ${table}`);
  if (projected) {
    await sql.unsafe(`UPDATE ${table} SET geom = ST_Transform(geom, 4326) WHERE ST_SRID(geom) <> 4326`);
    await sql.unsafe(`UPDATE ${table} SET reject = 'outside_philippines' WHERE reject IS NULL AND NOT (geom && ST_MakeEnvelope(114, 4.2, 127, 21.5, 4326))`);
  }
  const [{ parts }] = await sql<{ parts: number }[]>`SELECT count(*)::int AS parts FROM city_parts`;
  if (parts > 0 && valid > 0) {
    let done = 0;
    await inRanges(valid, 4, async (lo, hi) => {
      await sql.unsafe(
        `UPDATE ${table} s SET city_code = a.city, barangay_code = a.brgy
           FROM (SELECT s2.seq,
                        (SELECT cp.code FROM city_parts cp WHERE ST_Intersects(cp.geom, s2.geom) LIMIT 1) AS city,
                        (SELECT bp.code FROM barangay_parts bp WHERE ST_Intersects(bp.geom, s2.geom) LIMIT 1) AS brgy
                   FROM ${table} s2 WHERE s2.reject IS NULL AND s2.seq BETWEEN $1 AND $2) a
          WHERE a.seq = s.seq`,
        [lo, hi],
      );
      done++;
      await report({ progress: 0.6 + 0.12 * (done / 4) }, true);
    });
    await sql.unsafe(`UPDATE ${table} s SET city_code = b.city_code FROM barangays b WHERE b.code = s.barangay_code AND b.city_code IS DISTINCT FROM s.city_code`);
    // Coastal points just outside the simplified boundaries go to the nearest municipality within ~5 km.
    await sql.unsafe(`
      UPDATE ${table} s SET city_code = (SELECT cp.code FROM city_parts cp WHERE ST_DWithin(cp.geom, s.geom, 0.045) ORDER BY cp.geom <-> s.geom LIMIT 1)
       WHERE s.reject IS NULL AND s.city_code IS NULL`);
    await sql.unsafe(`UPDATE ${table} s SET province_code = c.province_code, region_code = c.region_code FROM cities c WHERE c.code = s.city_code`);
    await sql.unsafe(`UPDATE ${table} SET reject = 'outside_philippines' WHERE reject IS NULL AND city_code IS NULL`);
  } else if (parts === 0) {
    warnings.push("Boundaries aren't loaded, so places weren't matched to barangays and cities. Run `npm run data:geo`, then reassign areas in Settings → Geography.");
  }
  lap("locate");

  // --- Merge ------------------------------------------------------------------
  await report({ stage: "merging", progress: 0.74 }, true);
  const repeated = await sql.unsafe(`
    UPDATE ${table} s SET reject = 'repeated'
      FROM (SELECT seq, row_number() OVER (PARTITION BY source_ref ORDER BY seq DESC) AS rn FROM ${table} WHERE reject IS NULL) d
     WHERE d.seq = s.seq AND d.rn > 1`);
  // Within one snapshot batch the first file to see a record owns it, so overlapping files
  // (the same OpenStreetMap object in two exports) don't overwrite each other back and forth.
  await sql.unsafe(
    `UPDATE ${table} s SET poi_id = m.id,
            action = CASE WHEN m.id IS NULL THEN 'insert'
                          WHEN m.status = 'merged' OR m.content_hash = s.content_hash OR m.seen THEN 'unchanged'
                          ELSE 'update' END
       FROM (SELECT s2.seq, p.id, p.status, p.content_hash,
                    EXISTS (SELECT 1 FROM import_seen x WHERE x.batch_id = $2 AND x.poi_id = p.id) AS seen
               FROM ${table} s2
               LEFT JOIN pois p ON p.source_id = $1 AND p.source_ref = s2.source_ref
              WHERE s2.reject IS NULL) m
      WHERE m.seq = s.seq`,
    [job.source_id, job.batch_id],
  );

  // Fresh statistics matter here: the table was analyzed while `action` was still empty, and
  // stale estimates lead the planner into nested loops over the whole staging table.
  await sql.unsafe(`ANALYZE ${table}`);
  const [plan] = await sql.unsafe<{ ins: number; upd: number; unchanged: number }[]>(
    `SELECT count(*) FILTER (WHERE action = 'insert')::int AS ins, count(*) FILTER (WHERE action = 'update')::int AS upd,
            count(*) FILTER (WHERE action = 'unchanged')::int AS unchanged
       FROM ${table} WHERE reject IS NULL`,
  );

  const lock = (f: string) => (settings["imports.overwriteLockedFields"] ? "false" : `'${f}' = ANY(p.locked_fields)`);
  const enriched = (action: string) => `(
    SELECT s.*, concat_ws(' ', sc.name, array_to_string(sc.synonyms, ' '), k.name, b.name, c.name, pv.name) AS kw
      FROM ${table} s
      LEFT JOIN subcategories sc ON sc.id = s.subcategory_id LEFT JOIN categories k ON k.id = s.category_id
      LEFT JOIN barangays b ON b.code = s.barangay_code LEFT JOIN cities c ON c.code = s.city_code
      LEFT JOIN provinces pv ON pv.code = s.province_code
     WHERE s.reject IS NULL AND s.action = '${action}')`;
  const fields = ["name", "alt_name", "description", "street", "house_number", "address_full", "postcode", "phone", "email", "website", "opening_hours"];
  const versionId = job.version_id;
  let inserted = 0;
  let updated = 0;
  await sql.begin(async (tx) => {
    // Bulk writes: let GIN indexes (name trigrams, full text) batch their updates.
    await tx.unsafe("SET LOCAL gin_pending_list_limit = 65536");
    await tx.unsafe("SET LOCAL synchronous_commit = off");
    if (plan.upd > 0) {
      // Field-level history first (old value vs what will be written, respecting locked fields)…
      const diff = [...fields, "subcategory_id"].map((f) => `'${f}', CASE WHEN NOT (${lock(f)}) AND p.${f} IS DISTINCT FROM s.${f} THEN jsonb_build_array(p.${f}, s.${f}) END`);
      diff.push(`'location', CASE WHEN NOT (${lock("location")}) AND NOT ST_Equals(p.geom, s.geom) THEN jsonb_build_array(ST_AsText(p.geom), ST_AsText(s.geom)) END`);
      await explain(tx, `INSERT INTO poi_changes (poi_id, action, import_job_id, changes)
         SELECT p.id, 'imported', $1, d.diff
           FROM ${table} s JOIN pois p ON p.id = s.poi_id
          CROSS JOIN LATERAL (SELECT jsonb_strip_nulls(jsonb_build_object(${diff.join(", ")})) AS diff) d
          WHERE s.reject IS NULL AND s.action = 'update' AND d.diff <> '{}'::jsonb`, [job.id]);
      // …then the update itself.
      const res = await explain(tx, `UPDATE pois p SET
           ${fields.map((f) => `${f} = CASE WHEN ${lock(f)} THEN p.${f} ELSE s.${f} END`).join(",\n           ")},
           slug = CASE WHEN ${lock("name")} THEN p.slug ELSE make_slug(s.name) END,
           subcategory_id = CASE WHEN ${lock("subcategory_id")} THEN p.subcategory_id ELSE s.subcategory_id END,
           category_id = CASE WHEN ${lock("subcategory_id")} THEN p.category_id ELSE s.category_id END,
           geom = CASE WHEN ${lock("location")} THEN p.geom ELSE s.geom END,
           barangay_code = CASE WHEN ${lock("location")} THEN p.barangay_code ELSE s.barangay_code END,
           city_code = CASE WHEN ${lock("location")} THEN p.city_code ELSE s.city_code END,
           province_code = CASE WHEN ${lock("location")} THEN p.province_code ELSE s.province_code END,
           region_code = CASE WHEN ${lock("location")} THEN p.region_code ELSE s.region_code END,
           keywords = CASE WHEN ${lock("location")} OR ${lock("subcategory_id")} THEN p.keywords ELSE s.kw END,
           category_hint = s.category_hint, tags = s.tags, source_url = s.source_url, source_updated_at = s.source_updated_at,
           content_hash = s.content_hash, last_version_id = $1, last_import_id = $2, presence = 'current',
           issues = array_cat(
             array_remove(array_remove(array_remove(p.issues, 'missing_in_latest'), 'unclassified'), 'unassigned_area'),
             array_remove(ARRAY[CASE WHEN s.unclassified THEN 'unclassified' END, CASE WHEN s.city_code IS NULL THEN 'unassigned_area' END], NULL)),
           updated_at = now()
           FROM ${enriched("update")} s
          WHERE p.id = s.poi_id`, [versionId, job.id]);
      updated = res.count;
    }
    if (plan.ins > 0) {
      const res = await explain(tx, `INSERT INTO pois (slug, name, alt_name, category_id, subcategory_id, category_hint, description, street, house_number, address_full,
                           postcode, barangay_code, city_code, province_code, region_code, keywords, phone, email, website, opening_hours,
                           geom, source_id, source_ref, source_url, source_updated_at, first_version_id, last_version_id,
                           first_import_id, last_import_id, tags, issues, content_hash)
         SELECT make_slug(s.name), s.name, s.alt_name, s.category_id, s.subcategory_id, s.category_hint, s.description, s.street,
                s.house_number, s.address_full, s.postcode, s.barangay_code, s.city_code, s.province_code, s.region_code, s.kw,
                s.phone, s.email, s.website, s.opening_hours, s.geom, $3, s.source_ref, s.source_url, s.source_updated_at, $1, $1, $2, $2,
                s.tags, array_remove(ARRAY[CASE WHEN s.unclassified THEN 'unclassified' END, CASE WHEN s.city_code IS NULL THEN 'unassigned_area' END], NULL),
                s.content_hash
           FROM ${enriched("insert")} s
         ON CONFLICT (source_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING`, [versionId, job.id, job.source_id]);
      inserted = res.count;
    }
  });
  const unchanged = plan.unchanged;
  if (job.is_full_snapshot) {
    await sql.unsafe(`INSERT INTO import_seen (batch_id, poi_id) SELECT $1, poi_id FROM ${table} WHERE reject IS NULL AND poi_id IS NOT NULL`, [job.batch_id]);
    await sql`INSERT INTO import_seen (batch_id, poi_id) SELECT ${job.batch_id}, id FROM pois WHERE first_import_id = ${job.id}`;
  }
  lap("merge");

  // After a large write the planner's picture of `pois` is stale (it may still think the table
  // is small); refresh it so the duplicate search below keeps using the spatial index.
  if (inserted + updated > 5000) await sql`ANALYZE pois`;

  // --- Duplicates: one place, one record ----------------------------------------
  // New records that are the same place as an existing one (or as each other) are merged
  // automatically; the more complete record is kept. See lib/duplicates.ts for the rules.
  await report({ stage: "duplicates", progress: 0.88 }, true);
  const mergedDuplicates = inserted > 0 ? await mergeImportDuplicates(job.id) : 0;
  lap("duplicates");

  // --- Report -----------------------------------------------------------------
  await report({ stage: "finishing", progress: 0.97 }, true);
  const sqlRejects = await sql.unsafe<{ row_no: number; reject: RejectReason; name: string }[]>(
    `SELECT row_no, reject, name FROM ${table} WHERE reject IS NOT NULL AND reject <> 'repeated' ORDER BY row_no`,
  );
  for (const r of sqlRejects) reject({ row: r.row_no, reason: r.reject, name: r.name });
  errCsv.end();
  await finished(errOut);
  const hasReport = rejected > 0;
  if (!hasReport) await storage.remove(errKey);
  await sql.unsafe(`DROP TABLE IF EXISTS ${table}`);
  lap("finish");

  await sql`
    UPDATE import_jobs SET
      status = 'completed', stage = 'done', progress = 1, finished_at = now(),
      rows_read = ${rowsRead}, rows_valid = ${valid - sqlRejects.length - repeated.count}, inserted = ${inserted}, updated = ${updated},
      unchanged = ${unchanged}, duplicates = ${repeated.count + mergedDuplicates}, rejected = ${rejected},
      reject_reasons = ${sql.json(rejectCounts as never)}, warnings = ${sql.json(warnings)}, sample_errors = ${sql.json(samples)},
      error_report_key = ${hasReport ? errKey : null}, timings = ${sql.json({ ...timings, total: Date.now() - started })}
    WHERE id = ${job.id} AND status <> 'cancelled'`;
}

/** Closes a batch once none of its jobs is still waiting or running. */
export async function finalizeBatchIfDone(batchId: number) {
  const [batch] = await sql<{ id: number; source_id: number; version_id: number | null; is_full_snapshot: boolean; label: string; created_by: string | null }[]>`
    UPDATE import_batches SET status = 'finalizing'
     WHERE id = ${batchId} AND status IN ('queued', 'running')
       AND NOT EXISTS (SELECT 1 FROM import_jobs WHERE batch_id = ${batchId} AND status IN ('queued', 'downloading', 'reading', 'processing'))
    RETURNING id, source_id, version_id, is_full_snapshot, label, created_by`;
  if (!batch) return;

  const [t] = await sql<{ jobs: number; failed: number; mapping: number; cancelled: number; rows_read: number; inserted: number; updated: number; unchanged: number; duplicates: number; rejected: number }[]>`
    SELECT count(*)::int AS jobs,
           count(*) FILTER (WHERE status = 'failed')::int AS failed,
           count(*) FILTER (WHERE status = 'needs_mapping')::int AS mapping,
           count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
           coalesce(sum(rows_read), 0)::int AS rows_read, coalesce(sum(inserted), 0)::int AS inserted,
           coalesce(sum(updated), 0)::int AS updated, coalesce(sum(unchanged), 0)::int AS unchanged,
           coalesce(sum(duplicates), 0)::int AS duplicates, coalesce(sum(rejected), 0)::int AS rejected
      FROM import_jobs WHERE batch_id = ${batchId} AND status <> 'expanded'`;

  let missing: number | null = null;
  if (batch.is_full_snapshot && t.failed === 0 && t.mapping === 0 && t.cancelled === 0 && t.jobs > 0) {
    const flagged = await sql`
      UPDATE pois p SET presence = 'missing', issues = array_append(array_remove(p.issues, 'missing_in_latest'), 'missing_in_latest')
       WHERE p.source_id = ${batch.source_id} AND p.status = 'active' AND p.presence = 'current'
         AND NOT EXISTS (SELECT 1 FROM import_seen s WHERE s.batch_id = ${batchId} AND s.poi_id = p.id)`;
    await sql`
      UPDATE pois p SET presence = 'current', issues = array_remove(p.issues, 'missing_in_latest')
       WHERE p.source_id = ${batch.source_id} AND p.presence = 'missing'
         AND EXISTS (SELECT 1 FROM import_seen s WHERE s.batch_id = ${batchId} AND s.poi_id = p.id)`;
    missing = flagged.count;
  }
  await sql`DELETE FROM import_seen WHERE batch_id = ${batchId}`;

  const totals = { rowsRead: t.rows_read, inserted: t.inserted, updated: t.updated, unchanged: t.unchanged, duplicates: t.duplicates, rejected: t.rejected };
  const status =
    t.jobs > 0 && t.failed + t.cancelled === t.jobs
      ? t.cancelled === t.jobs ? "cancelled" : "failed"
      : t.failed || t.mapping || t.cancelled ? "completed_with_errors" : "completed";
  await sql`
    UPDATE import_batches SET status = ${status}, totals = ${sql.json(totals)}, missing_count = ${missing}, finished_at = now()
     WHERE id = ${batchId}`;
  if (batch.version_id) {
    await sql`UPDATE dataset_versions SET stats = ${sql.json({ ...totals, missing: missing ?? 0 })} WHERE id = ${batch.version_id}`;
  }
  if (t.inserted + t.updated > 0 || (missing ?? 0) > 0) {
    await queueStatsRefresh();
    await emit("pois_changed");
  }
  await audit(
    "import.finished",
    { type: "import_batch", id: batchId },
    `Import “${batch.label}” ${status.replace(/_/g, " ")}: ${t.inserted.toLocaleString()} new, ${t.updated.toLocaleString()} updated, ${t.rejected.toLocaleString()} rejected`,
    totals,
    { userId: batch.created_by },
  );
}
