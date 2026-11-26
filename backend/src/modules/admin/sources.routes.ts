import { Router } from "express";
import type { DataSource, DatasetVersion } from "@bizfinder/shared/types";
import { slugify } from "@bizfinder/shared/format";
import { sourceSchema } from "@bizfinder/shared/validation";
import { sql } from "@/config/database";
import { permit, permitAny, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createBatch } from "@/lib/imports/batches";
import { badRequest, conflict, handle, intParam, notFound, parseBody } from "@/utils/http";
import { listBatches } from "./imports.service";

export const sourcesRouter = Router();
const canManage = permit("sources.manage");

type Row = {
  id: number; slug: string; name: string; kind: DataSource["kind"]; homepage_url: string | null; license: string | null; attribution: string | null;
  description: string | null; update_url: string | null; is_authoritative: boolean; created_at: Date; records: number; last_import: Date | null; versions: number;
};

const SELECT = sql`
  SELECT s.*, (SELECT count(*) FROM pois p WHERE p.source_id = s.id AND p.status <> 'merged')::int AS records,
         (SELECT max(finished_at) FROM import_batches b WHERE b.source_id = s.id) AS last_import,
         (SELECT count(*) FROM dataset_versions v WHERE v.source_id = s.id)::int AS versions
    FROM data_sources s`;

const map = (r: Row): DataSource => ({
  id: r.id, slug: r.slug, name: r.name, kind: r.kind, homepageUrl: r.homepage_url, license: r.license, attribution: r.attribution,
  description: r.description, updateUrl: r.update_url, isAuthoritative: r.is_authoritative, recordCount: r.records,
  lastImportAt: r.last_import?.toISOString() ?? null, versionCount: r.versions, createdAt: r.created_at.toISOString(),
});

const mapVersion = (v: { id: number; source_id: number; label: string; is_full_snapshot: boolean; created_at: Date; batch_id: number | null; stats: Record<string, number> }): DatasetVersion => ({
  id: v.id, sourceId: v.source_id, label: v.label, isFullSnapshot: v.is_full_snapshot, createdAt: v.created_at.toISOString(), batchId: v.batch_id,
  stats: { inserted: v.stats.inserted ?? 0, updated: v.stats.updated ?? 0, unchanged: v.stats.unchanged ?? 0, missing: v.stats.missing ?? 0, rejected: v.stats.rejected ?? 0, duplicates: v.stats.duplicates ?? 0 },
});

// The list of sources (names and licences) also fills the source filters on Places and Imports.
sourcesRouter.get("/sources", permitAny("sources.view", "pois.viewAll", "imports.manage"), handle(async () => ({ items: (await sql<Row[]>`${SELECT} ORDER BY s.id`).map(map) })));

sourcesRouter.get("/sources/:id", permit("sources.view"), handle(async (req) => {
  const id = intParam(req);
  const [row] = await sql<Row[]>`${SELECT} WHERE s.id = ${id}`;
  if (!row) throw notFound("That source doesn't exist.");
  const versions = await sql<Parameters<typeof mapVersion>[0][]>`SELECT * FROM dataset_versions WHERE source_id = ${id} ORDER BY id DESC LIMIT 50`;
  const [presence] = await sql<{ current: number; missing: number }[]>`
    SELECT count(*) FILTER (WHERE presence = 'current')::int AS current, count(*) FILTER (WHERE presence = 'missing')::int AS missing
      FROM pois WHERE source_id = ${id} AND status = 'active'`;
  return { source: map(row), versions: versions.map(mapVersion), batches: await listBatches(20, 0, id), presence };
}));

sourcesRouter.post("/sources", canManage, handle(async (req) => {
  const user = await requireUser();
  const b = parseBody(sourceSchema, req);
  const base = slugify(b.name, 60);
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM data_sources WHERE slug = ${base} OR slug LIKE ${base + "-%"}`;
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO data_sources (slug, name, kind, homepage_url, license, attribution, description, update_url, is_authoritative, created_by)
    VALUES (${n ? `${base}-${n + 1}` : base}, ${b.name}, ${b.kind}, ${b.homepageUrl}, ${b.license}, ${b.attribution}, ${b.description}, ${b.updateUrl}, ${b.isAuthoritative}, ${user.id})
    RETURNING id`;
  await audit("source.created", { type: "source", id: row.id }, `Added data source “${b.name}”`);
  return { ok: true, id: row.id };
}));

sourcesRouter.patch("/sources/:id", canManage, handle(async (req) => {
  const id = intParam(req);
  const b = parseBody(sourceSchema, req);
  const res = await sql`
    UPDATE data_sources SET name = ${b.name}, kind = ${b.kind}, homepage_url = ${b.homepageUrl}, license = ${b.license}, attribution = ${b.attribution},
           description = ${b.description}, update_url = ${b.updateUrl}, is_authoritative = ${b.isAuthoritative}, updated_at = now()
     WHERE id = ${id}`;
  if (!res.count) throw notFound();
  await audit("source.updated", { type: "source", id }, `Updated data source “${b.name}”`);
  return { ok: true };
}));

sourcesRouter.delete("/sources/:id", canManage, handle(async (req) => {
  const id = intParam(req);
  const [r] = await sql<{ n: number; slug: string }[]>`SELECT (SELECT count(*) FROM pois WHERE source_id = ${id})::int AS n, slug FROM data_sources WHERE id = ${id}`;
  if (!r) throw notFound();
  if (r.n > 0) throw conflict(`This source still has ${r.n.toLocaleString()} records. Delete or move them first.`);
  if (r.slug === "manual" || r.slug === "uploaded-files") throw badRequest("This built-in source can't be deleted.");
  await sql`DELETE FROM data_sources WHERE id = ${id}`;
  await audit("source.deleted", { type: "source", id }, "Deleted a data source");
  return { ok: true };
}));

/** Imports the newest snapshot from the source's update link (as a full snapshot, to detect removed places). */
sourcesRouter.post("/sources/:id/refresh", permit("imports.manage"), handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const [s] = await sql<{ name: string; update_url: string | null }[]>`SELECT name, update_url FROM data_sources WHERE id = ${id}`;
  if (!s) throw notFound();
  if (!s.update_url) throw badRequest("Add an update link to this source first.");
  const result = await createBatch({ sourceId: id, urls: [s.update_url], isFullSnapshot: true, createdBy: user.id, label: `${s.name} · update` });
  await audit("import.started", { type: "import_batch", id: result.batchId }, `Started an update of “${s.name}” from its link`);
  return result;
}));

/** What changed in one dataset version: new, modified and potentially removed records. */
sourcesRouter.get("/versions/:id", permit("sources.view"), handle(async (req) => {
  const id = intParam(req);
  const [v] = await sql<Parameters<typeof mapVersion>[0][]>`SELECT * FROM dataset_versions WHERE id = ${id}`;
  if (!v) throw notFound();
  const [counts] = await sql<{ new: number; modified: number; missing: number }[]>`
    SELECT (SELECT count(*) FROM pois WHERE first_version_id = ${id})::int AS new,
           (SELECT count(DISTINCT c.poi_id) FROM poi_changes c JOIN import_jobs j ON j.id = c.import_job_id
              JOIN import_batches b ON b.id = j.batch_id WHERE b.version_id = ${id})::int AS modified,
           (SELECT count(*) FROM pois WHERE source_id = ${v.source_id} AND presence = 'missing' AND status = 'active')::int AS missing`;
  return { version: mapVersion(v), counts };
}));
