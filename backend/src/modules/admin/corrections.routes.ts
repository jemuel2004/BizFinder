import { Router } from "express";
import { z } from "zod";
import { EDITABLE_FIELDS, REPORT_KINDS } from "@bizfinder/shared/constants";
import type { Correction } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { permit, requireScope, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { findSamePlace } from "@/lib/duplicates";
import { emit } from "@/lib/events";
import { locatePoint } from "@/lib/geo";
import { queueStatsRefresh } from "@/lib/jobs/queue";
import { getPoiDetails } from "@/lib/pois";
import { badRequest, handle, int, intParam, notFound, parseBody, queryRecord, conflict } from "@/utils/http";
import { keywordsSql } from "./pois.routes";

export const correctionsRouter = Router();
const canReview = permit("corrections.review");

type Row = {
  id: number; poi_id: string | null; kind: Correction["kind"]; status: Correction["status"]; message: string | null; proposed: Record<string, unknown>;
  reporter_name: string | null; reporter_email: string | null; created_at: Date; reviewed_at: Date | null; reviewer: string | null; resolution_note: string | null;
};

async function load(rows: Row[]): Promise<Correction[]> {
  const pois = new Map((await getPoiDetails(rows.filter((r) => r.poi_id).map((r) => Number(r.poi_id)))).map((p) => [p.id, p]));
  return rows.map((r) => ({
    id: Number(r.id), kind: r.kind, status: r.status, message: r.message, proposed: r.proposed, reporterName: r.reporter_name,
    reporterEmail: r.reporter_email, createdAt: r.created_at.toISOString(), reviewedAt: r.reviewed_at?.toISOString() ?? null,
    reviewedBy: r.reviewer, resolutionNote: r.resolution_note, poi: r.poi_id ? (pois.get(Number(r.poi_id)) ?? null) : null,
  }));
}

const SELECT = sql`SELECT r.*, u.full_name AS reviewer FROM poi_reports r LEFT JOIN users u ON u.id = r.reviewed_by`;

correctionsRouter.get("/corrections", canReview, handle(async (req) => {
  const q = queryRecord(req);
  const status = ["pending", "approved", "rejected"].includes(q.status) ? q.status : "pending";
  const kind = (REPORT_KINDS as readonly string[]).includes(q.kind) ? q.kind : null;
  const limit = int(q.limit, 20, 1, 100);
  const page = int(q.page, 1, 1, 10_000);
  const where = sql`r.status = ${status} ${kind ? sql`AND r.kind = ${kind}` : sql``}`;
  const [rows, [{ n }], counts] = await Promise.all([
    sql<Row[]>`${SELECT} WHERE ${where} ORDER BY r.created_at ${status === "pending" ? sql`ASC` : sql`DESC`} LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM poi_reports r WHERE ${where}`,
    sql<{ status: string; n: number }[]>`SELECT status, count(*)::int AS n FROM poi_reports GROUP BY 1`,
  ]);
  return { items: await load(rows), total: n, page, pages: Math.max(1, Math.ceil(n / limit)), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) };
}));

correctionsRouter.get("/corrections/:id", canReview, handle(async (req) => {
  const [row] = await sql<Row[]>`${SELECT} WHERE r.id = ${intParam(req)}`;
  if (!row) throw notFound("That report doesn't exist.");
  return (await load([row]))[0];
}));

const approveSchema = z.object({
  changes: z.record(z.string(), z.unknown()).default({}),
  note: z.string().trim().min(3, "Say why the change is right (for the history)").max(500),
  lock: z.boolean().default(true),
  markVerified: z.boolean().default(false),
});

/**
 * Applies a correction (the reviewer may adjust the proposed values first),
 * records the reason in the record's history, and locks the corrected fields so
 * a newer dataset doesn't overwrite them. Missing-place suggestions create a record.
 */
correctionsRouter.post("/corrections/:id/approve", canReview, handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const { changes, note, lock, markVerified } = parseBody(approveSchema, req);
  const [r] = await sql<Row[]>`${SELECT} WHERE r.id = ${id}`;
  if (!r) throw notFound();
  if (r.status !== "pending") throw badRequest("This report was already reviewed.");
  const proposed = { ...r.proposed, ...changes };
  const values: Record<string, unknown> = {};
  for (const f of EDITABLE_FIELDS) {
    if (f === "location" || f === "subcategory_id" || proposed[f] === undefined) continue;
    const v = proposed[f];
    values[f] = v === null || v === "" ? null : String(v).trim().slice(0, f === "description" ? 2000 : 400);
  }
  const loc = proposed.location as { lat: number; lon: number } | undefined;
  const subId = proposed.subcategory_id ? Number(proposed.subcategory_id) : null;

  let poiId = r.poi_id ? Number(r.poi_id) : null;
  if (!poiId) {
    // A missing place: create it.
    if (!values.name || !loc || !subId) throw badRequest("A new place needs a name, a category and a map location.");
    const same = await findSamePlace({ name: values.name as string, subcategoryId: subId, lat: loc.lat, lon: loc.lon });
    if (same) throw conflict(`“${same.name}” is already in the directory at this spot (#${same.id}). Open that record instead of adding it again.`, "duplicate");
    const area = await locatePoint(loc.lat, loc.lon);
    const codes = { barangay: area.barangay?.code ?? null, city: area.city?.code ?? null, province: area.province?.code ?? null, region: area.region?.code ?? null };
    const { kw, category_id } = await keywordsSql(sql, subId, codes);
    requireScope(user, { categoryId: category_id, regionCode: codes.region });
    const [src] = await sql<{ id: number }[]>`SELECT id FROM data_sources WHERE slug = 'manual'`;
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO pois (slug, name, alt_name, category_id, subcategory_id, description, street, house_number, address_full, postcode, phone, email, website,
                        opening_hours, barangay_code, city_code, province_code, region_code, keywords, geom, source_id, origin, verification,
                        verified_at, verified_by, created_by, locked_fields)
      VALUES (make_slug(${values.name as string}), ${values.name as string}, ${(values.alt_name as string) ?? null}, ${category_id}, ${subId},
              ${(values.description as string) ?? null}, ${(values.street as string) ?? null}, ${(values.house_number as string) ?? null},
              ${(values.address_full as string) ?? null}, ${(values.postcode as string) ?? null}, ${(values.phone as string) ?? null},
              ${(values.email as string) ?? null}, ${(values.website as string) ?? null}, ${(values.opening_hours as string) ?? null},
              ${codes.barangay}, ${codes.city}, ${codes.province}, ${codes.region}, ${kw}, ST_SetSRID(ST_MakePoint(${loc.lon}, ${loc.lat}), 4326),
              ${src?.id ?? null}, 'manual', ${markVerified ? "verified" : "unverified"}, ${markVerified ? new Date() : null}, ${markVerified ? user.id : null},
              ${user.id}, ${lock ? Object.keys(values).concat("subcategory_id", "location") : []})
      RETURNING id`;
    poiId = Number(row.id);
    await sql`INSERT INTO poi_changes (poi_id, action, reason, user_id, correction_id) VALUES (${poiId}, 'created', ${note}, ${user.id}, ${id})`;
    await sql`UPDATE poi_reports SET status = 'approved', reviewed_by = ${user.id}, reviewed_at = now(), resolution_note = ${note}, result_poi_id = ${poiId} WHERE id = ${id}`;
    await audit("correction.approved", { type: "poi", id: poiId }, `Added “${values.name}” from a visitor suggestion`, { reportId: id });
  } else {
    const [cur] = await sql<Record<string, unknown>[]>`SELECT *, ST_Y(geom) AS lat, ST_X(geom) AS lon FROM pois WHERE id = ${poiId}`;
    if (!cur) throw notFound("The place in this report no longer exists.");
    requireScope(user, { categoryId: cur.category_id as number, regionCode: cur.region_code as string });
    const diff: Record<string, [unknown, unknown]> = {};
    for (const [k, v] of Object.entries(values)) if ((cur[k] ?? null) !== v) diff[k] = [cur[k] ?? null, v];
    let codes: { barangay: string | null; city: string | null; province: string | null; region: string | null } | null = null;
    if (loc) {
      const area = await locatePoint(loc.lat, loc.lon);
      codes = { barangay: area.barangay?.code ?? null, city: area.city?.code ?? null, province: area.province?.code ?? null, region: area.region?.code ?? null };
      diff.location = [`${Number(cur.lat).toFixed(6)}, ${Number(cur.lon).toFixed(6)}`, `${loc.lat.toFixed(6)}, ${loc.lon.toFixed(6)}`];
    }
    if (subId && subId !== cur.subcategory_id) diff.subcategory_id = [cur.subcategory_id, subId];
    const closing = r.kind === "closed";
    if (closing) diff.status = [cur.status, "archived"];
    const kwInfo = await keywordsSql(sql, subId ?? (cur.subcategory_id as number), codes ?? { barangay: cur.barangay_code as string, city: cur.city_code as string, province: cur.province_code as string });
    const locked = lock ? [...new Set([...(cur.locked_fields as string[]), ...Object.keys(diff).filter((k) => k !== "status")])] : (cur.locked_fields as string[]);
    await sql.begin(async (tx) => {
      if (Object.keys(values).length) await tx`UPDATE pois SET ${tx(values, ...Object.keys(values))} WHERE id = ${poiId}`;
      await tx`
        UPDATE pois SET slug = make_slug(name), subcategory_id = ${subId ?? (cur.subcategory_id as number)}, category_id = ${kwInfo.category_id},
               keywords = ${kwInfo.kw}, locked_fields = ${locked}, updated_at = now(), updated_by = ${user.id},
               ${codes ? tx`geom = ST_SetSRID(ST_MakePoint(${loc!.lon}, ${loc!.lat}), 4326), barangay_code = ${codes.barangay}, city_code = ${codes.city},
                           province_code = ${codes.province}, region_code = ${codes.region},` : tx``}
               ${closing ? tx`status = 'archived',` : tx``}
               ${markVerified ? tx`verification = 'verified', verified_at = now(), verified_by = ${user.id},` : tx``}
               issues = array_remove(issues, 'reported')
         WHERE id = ${poiId}`;
      await tx`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id, correction_id) VALUES (${poiId}, 'correction', ${note}, ${tx.json(diff as never)}, ${user.id}, ${id})`;
      await tx`UPDATE poi_reports SET status = 'approved', reviewed_by = ${user.id}, reviewed_at = now(), resolution_note = ${note} WHERE id = ${id}`;
      const [{ open }] = await tx<{ open: number }[]>`SELECT count(*)::int AS open FROM poi_reports WHERE poi_id = ${poiId} AND status = 'pending'`;
      if (open > 0) await tx`UPDATE pois SET issues = array_append(issues, 'reported') WHERE id = ${poiId}`;
      else if (!markVerified) await tx`UPDATE pois SET verification = 'unverified' WHERE id = ${poiId} AND verification = 'needs_review'`;
    });
    await audit("correction.approved", { type: "poi", id: poiId }, `Approved a correction to “${cur.name}” (${Object.keys(diff).join(", ") || "no field changes"})`, { reportId: id, diff });
  }
  await queueStatsRefresh();
  await emit("pois_changed");
  await emit("corrections_changed");
  return { ok: true, poiId };
}));

correctionsRouter.post("/corrections/:id/reject", canReview, handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const { note } = parseBody(z.object({ note: z.string().trim().min(3, "Say why the report was rejected").max(500) }), req);
  const [r] = await sql<{ poi_id: string | null }[]>`
    UPDATE poi_reports SET status = 'rejected', reviewed_by = ${user.id}, reviewed_at = now(), resolution_note = ${note}
     WHERE id = ${id} AND status = 'pending' RETURNING poi_id`;
  if (!r) throw badRequest("This report was already reviewed.");
  if (r.poi_id) {
    await sql`
      UPDATE pois SET issues = array_remove(issues, 'reported'),
             verification = CASE WHEN verification = 'needs_review' THEN 'unverified' ELSE verification END
       WHERE id = ${r.poi_id} AND NOT EXISTS (SELECT 1 FROM poi_reports WHERE poi_id = ${r.poi_id} AND status = 'pending')`;
  }
  await audit("correction.rejected", { type: "poi_report", id }, "Rejected a correction report", { note });
  await emit("corrections_changed");
  return { ok: true };
}));
