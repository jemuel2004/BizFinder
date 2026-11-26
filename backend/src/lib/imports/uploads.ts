import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { IMPORT_EXTENSIONS } from "@bizfinder/shared/constants";
import { formatBytes } from "@bizfinder/shared/format";
import { sql } from "@/config/database";
import { getSettings } from "@/lib/settings";
import { storage } from "@/lib/storage";
import { badRequest, conflict, notFound } from "@/utils/http";

/**
 * Resumable, parallel chunked uploads. The browser splits each file into
 * pieces (4 MB by default, under the 4.5 MB request limit of serverless hosts),
 * sends several at once, retries failed pieces and can resume after a dropped
 * connection by asking which pieces already arrived.
 */
export type UploadRow = { id: string; file_name: string; size: number; chunk_size: number; chunk_count: number; received: number[]; storage_key: string; status: string; created_by: string | null };

export async function createUpload(fileName: string, size: number, userId: string) {
  const settings = await getSettings();
  const name = path.basename(fileName).replace(/[^\w.\- ()[\]]+/g, "_").slice(0, 200) || "upload";
  const ext = path.extname(name).toLowerCase();
  if (!IMPORT_EXTENSIONS.includes(ext)) {
    throw badRequest(ext === ".xls" ? "Save old Excel files (.xls) as .xlsx or CSV first." : `${ext || "This"} files can't be imported. Use CSV, Excel, JSON, GeoJSON, KML, Shapefile, GeoPackage, OSM or ZIP.`);
  }
  const max = settings["imports.maxFileSizeMb"] * 1024 * 1024;
  if (!Number.isFinite(size) || size <= 0) throw badRequest("The file is empty.");
  if (size > max) throw badRequest(`“${name}” is ${formatBytes(size)}; the largest file allowed is ${formatBytes(max)} (Settings → Imports).`);
  const chunkSize = settings["imports.chunkSizeMb"] * 1024 * 1024;
  const chunkCount = Math.max(1, Math.ceil(size / chunkSize));
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO uploads (file_name, size, chunk_size, chunk_count, storage_key, created_by)
    VALUES (${name}, ${size}, ${chunkSize}, ${chunkCount}, 'pending', ${userId}) RETURNING id`;
  const key = `uploads/${row.id}.part`;
  storage.ensureDir(key);
  fs.writeFileSync(storage.path(key), "");
  await sql`UPDATE uploads SET storage_key = ${key} WHERE id = ${row.id}`;
  return { id: row.id, chunkSize, chunkCount, parallel: settings["imports.parallelUploads"] };
}

async function load(id: string) {
  const [u] = await sql<UploadRow[]>`SELECT id, file_name, size::float8 AS size, chunk_size, chunk_count, received, storage_key, status, created_by FROM uploads WHERE id = ${id}`;
  if (!u) throw notFound("This upload doesn't exist or has expired.");
  return u;
}

export async function writeChunk(id: string, index: number, body: Readable) {
  const u = await load(id);
  if (u.status !== "uploading") throw conflict("This upload is already complete.");
  if (!Number.isInteger(index) || index < 0 || index >= u.chunk_count) throw badRequest("Invalid piece number.");
  const start = index * u.chunk_size;
  const expected = index < u.chunk_count - 1 ? u.chunk_size : u.size - start;
  let bytes = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _e, cb) {
      bytes += chunk.length;
      if (bytes > expected) return cb(badRequest("This piece is larger than expected."));
      cb(null, chunk);
    },
  });
  await pipeline(body, meter, fs.createWriteStream(storage.path(u.storage_key), { flags: "r+", start }));
  if (bytes !== expected) throw badRequest(`This piece arrived incomplete (${bytes} of ${expected} bytes). It will be sent again.`);
  await sql`UPDATE uploads SET received = array_append(received, ${index}) WHERE id = ${id} AND NOT (${index} = ANY(received))`;
  return { received: index };
}

export async function uploadStatus(id: string) {
  const u = await load(id);
  return { id: u.id, fileName: u.file_name, size: u.size, chunkSize: u.chunk_size, chunkCount: u.chunk_count, received: u.received, status: u.status };
}

export async function completeUpload(id: string) {
  const u = await load(id);
  if (u.status === "complete") return { id, fileName: u.file_name, size: u.size };
  const missing = Array.from({ length: u.chunk_count }, (_, i) => i).filter((i) => !u.received.includes(i));
  if (missing.length) throw conflict(`${missing.length} piece(s) of “${u.file_name}” haven't arrived yet.`, "incomplete_upload");
  const actual = storage.size(u.storage_key);
  if (actual !== u.size) throw conflict(`“${u.file_name}” arrived with a different size (${actual} of ${u.size} bytes). Upload it again.`);
  await sql`UPDATE uploads SET status = 'complete', completed_at = now() WHERE id = ${id}`;
  return { id, fileName: u.file_name, size: u.size };
}

export async function discardUpload(id: string) {
  const u = await load(id);
  if (u.status === "used") return;
  await storage.remove(u.storage_key).catch(() => {});
  await sql`DELETE FROM uploads WHERE id = ${id}`;
}

/** Removes abandoned uploads and old import files (worker maintenance). */
export async function cleanupUploads() {
  const settings = await getSettings();
  const stale = await sql<{ id: string; storage_key: string }[]>`
    SELECT id, storage_key FROM uploads WHERE status IN ('uploading', 'complete') AND created_at < now() - interval '2 days'`;
  for (const s of stale) {
    await storage.remove(s.storage_key).catch(() => {});
    await sql`DELETE FROM uploads WHERE id = ${s.id}`;
  }
  const days = settings["imports.errorReportDays"];
  const old = await sql<{ id: number }[]>`
    SELECT id FROM import_batches WHERE finished_at < now() - make_interval(days => ${days}) AND options->>'filesRemoved' IS NULL`;
  for (const b of old) {
    await storage.remove(`imports/${b.id}`).catch(() => {});
    await sql`UPDATE import_jobs SET error_report_key = NULL WHERE batch_id = ${b.id}`;
    await sql`UPDATE import_batches SET options = options || '{"filesRemoved": true}' WHERE id = ${b.id}`;
  }
  return { uploads: stale.length, batches: old.length };
}
