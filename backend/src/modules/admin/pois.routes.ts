import { Router } from "express";
import { z } from "zod";
import { SORTS, type SortKey } from "@bizfinder/shared/constants";
import type { ChangeEntry } from "@bizfinder/shared/types";
import { poiInputSchema, verifySchema, type PoiInput } from "@bizfinder/shared/validation";
import { sql, type Db } from "@/config/database";
import { permit, requirePermission, requireScope, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { findSamePlace } from "@/lib/duplicates";
import { locatePoint } from "@/lib/geo";
import { queueStatsRefresh } from "@/lib/jobs/queue";
import { retireMedia, imageBody, mediaUrl, processImage, saveMedia } from "@/lib/media";
import { getPoiDetail, readFilters, searchPois } from "@/lib/pois";
import { badRequest, conflict, forbidden, handle, int, intParam, notFound, parseBody, queryRecord } from "@/utils/http";
import { imageUpload } from "../media/media.routes";

export const poisAdminRouter = Router();

/** Columns an edit can change, mapped from the form fields. */
const FIELD_MAP: [keyof PoiInput, string][] = [
  ["name", "name"], ["altName", "alt_name"], ["subcategoryId", "subcategory_id"], ["description", "description"], ["street", "street"],
  ["houseNumber", "house_number"], ["addressFull", "address_full"], ["postcode", "postcode"], ["phone", "phone"], ["email", "email"],
  ["website", "website"], ["openingHours", "opening_hours"],
];

export async function keywordsSql(db: Db, subcategoryId: number, codes: { barangay: string | null; city: string | null; province: string | null }) {
  const [r] = await db<{ kw: string; category_id: number }[]>`
    SELECT concat_ws(' ', sc.name, array_to_string(sc.synonyms, ' '), k.name,
                     (SELECT name FROM barangays WHERE code = ${codes.barangay}), (SELECT name FROM cities WHERE code = ${codes.city}),
                     (SELECT name FROM provinces WHERE code = ${codes.province})) AS kw, sc.category_id
      FROM subcategories sc JOIN categories k ON k.id = sc.category_id WHERE sc.id = ${subcategoryId}`;
  if (!r) throw badRequest("Choose a valid category.");
  return r;
}

async function changed() {
  await queueStatsRefresh();
  await emit("pois_changed");
}

poisAdminRouter.get("/pois", permit("pois.viewAll"), handle(async (req) => {
  const q = queryRecord(req);
  const sort = (SORTS as readonly string[]).includes(q.sort) ? (q.sort as SortKey) : "recent";
  return searchPois(readFilters(q, true), sort, int(q.page, 1, 1, 10_000), int(q.limit, 50, 1, 200), true);
}));

poisAdminRouter.get("/pois/:id", permit("pois.viewAll"), handle(async (req) => {
  const id = intParam(req);
  const poi = await getPoiDetail(id);
  if (!poi) throw notFound("That record doesn't exist.");
  const [history, reports, pairs] = await Promise.all([
    sql<{ id: number; action: string; reason: string | null; changes: ChangeEntry["changes"]; user: string | null; import_job_id: number | null; correction_id: number | null; created_at: Date }[]>`
      SELECT c.id, c.action, c.reason, c.changes, u.full_name AS user, c.import_job_id, c.correction_id, c.created_at
        FROM poi_changes c LEFT JOIN users u ON u.id = c.user_id WHERE c.poi_id = ${id} ORDER BY c.created_at DESC, c.id DESC LIMIT 100`,
    sql<{ id: number; kind: string; status: string; message: string | null; created_at: Date }[]>`
      SELECT id, kind, status, message, created_at FROM poi_reports WHERE poi_id = ${id} ORDER BY created_at DESC LIMIT 20`,
    sql<{ id: number; other: number; score: number; distance_m: number; status: string }[]>`
      SELECT id, CASE WHEN poi_a = ${id} THEN poi_b ELSE poi_a END AS other, score, distance_m, status
        FROM duplicate_pairs WHERE (poi_a = ${id} OR poi_b = ${id}) ORDER BY status = 'pending' DESC, score DESC LIMIT 10`,
  ]);
  return {
    poi,
    history: history.map((h): ChangeEntry => ({ id: Number(h.id), action: h.action, reason: h.reason, changes: h.changes, user: h.user, importJobId: h.import_job_id, correctionId: h.correction_id ? Number(h.correction_id) : null, createdAt: h.created_at.toISOString() })),
    reports: reports.map((r) => ({ id: Number(r.id), kind: r.kind, status: r.status, message: r.message, createdAt: r.created_at.toISOString() })),
    duplicates: pairs.map((p) => ({ id: Number(p.id), otherId: Number(p.other), score: p.score, distanceM: p.distance_m, status: p.status })),
  };
}));

poisAdminRouter.post("/pois", permit("pois.edit"), handle(async (req) => {
  const user = await requireUser();
  const input = parseBody(poiInputSchema, req);
  const same = await findSamePlace({ name: input.name, subcategoryId: input.subcategoryId, lat: input.lat, lon: input.lon });
  if (same) throw conflict(`“${same.name}” is already in the directory at this spot (#${same.id}). Open that record instead of adding it again.`, "duplicate");
  const area = await locatePoint(input.lat, input.lon);
  const codes = { barangay: area.barangay?.code ?? null, city: area.city?.code ?? null, province: area.province?.code ?? null, region: area.region?.code ?? null };
  const { kw, category_id } = await keywordsSql(sql, input.subcategoryId, codes);
  requireScope(user, { categoryId: category_id, regionCode: codes.region });
  const [src] = await sql<{ id: number }[]>`SELECT id FROM data_sources WHERE slug = 'manual'`;
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO pois (slug, name, alt_name, category_id, subcategory_id, description, street, house_number, address_full, postcode,
                      barangay_code, city_code, province_code, region_code, keywords, phone, email, website, opening_hours, geom,
                      source_id, origin, status, verification, verified_at, verified_by, created_by, updated_by, issues)
    VALUES (make_slug(${input.name}), ${input.name}, ${input.altName}, ${category_id}, ${input.subcategoryId}, ${input.description},
            ${input.street}, ${input.houseNumber}, ${input.addressFull}, ${input.postcode}, ${codes.barangay}, ${codes.city},
            ${codes.province}, ${codes.region}, ${kw}, ${input.phone}, ${input.email}, ${input.website}, ${input.openingHours},
            ST_SetSRID(ST_MakePoint(${input.lon}, ${input.lat}), 4326), ${src?.id ?? null}, 'manual', ${input.status ?? "active"},
            'verified', now(), ${user.id}, ${user.id}, ${user.id}, ${codes.city ? [] : ["unassigned_area"]})
    RETURNING id`;
  const id = Number(row.id);
  await sql`INSERT INTO poi_changes (poi_id, action, reason, user_id) VALUES (${id}, 'created', ${input.reason ?? "Added by staff"}, ${user.id})`;
  await audit("poi.created", { type: "poi", id }, `Added “${input.name}”`);
  await changed();
  return { ok: true, id };
}));

poisAdminRouter.patch("/pois/:id", permit("pois.edit"), handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const input = parseBody(poiInputSchema, req);
  const [cur] = await sql<Record<string, unknown>[]>`SELECT *, ST_Y(geom) AS lat, ST_X(geom) AS lon FROM pois WHERE id = ${id}`;
  if (!cur) throw notFound("That record doesn't exist.");
  requireScope(user, { categoryId: cur.category_id as number, regionCode: cur.region_code as string });

  const changes: Record<string, [unknown, unknown]> = {};
  const values: Record<string, unknown> = {};
  for (const [field, column] of FIELD_MAP) {
    const next = input[field] ?? null;
    if ((cur[column] ?? null) !== next) {
      changes[column] = [cur[column] ?? null, next];
      values[column] = next;
    }
  }
  const moved = Math.abs(Number(cur.lat) - input.lat) > 1e-7 || Math.abs(Number(cur.lon) - input.lon) > 1e-7;
  let codes = { barangay: cur.barangay_code as string | null, city: cur.city_code as string | null, province: cur.province_code as string | null, region: cur.region_code as string | null };
  if (moved) {
    const area = await locatePoint(input.lat, input.lon);
    codes = { barangay: area.barangay?.code ?? null, city: area.city?.code ?? null, province: area.province?.code ?? null, region: area.region?.code ?? null };
    changes.location = [`${Number(cur.lat).toFixed(6)}, ${Number(cur.lon).toFixed(6)}`, `${input.lat.toFixed(6)}, ${input.lon.toFixed(6)}`];
  }
  if (input.status && input.status !== cur.status) changes.status = [cur.status, input.status];
  if (!Object.keys(changes).length) return { ok: true, id, changed: [] };

  const { kw, category_id } = await keywordsSql(sql, input.subcategoryId, codes);
  if (category_id !== cur.category_id) requireScope(user, { categoryId: category_id, regionCode: codes.region });
  const locked = [...new Set([...(cur.locked_fields as string[]), ...Object.keys(changes).filter((k) => k !== "status")])];
  await sql.begin(async (tx) => {
    if (Object.keys(values).length) await tx`UPDATE pois SET ${tx(values, ...Object.keys(values))} WHERE id = ${id}`;
    await tx`
      UPDATE pois SET slug = make_slug(name), category_id = ${category_id}, keywords = ${kw}, locked_fields = ${locked},
             status = ${input.status ?? (cur.status as string)}, updated_at = now(), updated_by = ${user.id},
             ${moved ? tx`geom = ST_SetSRID(ST_MakePoint(${input.lon}, ${input.lat}), 4326), barangay_code = ${codes.barangay}, city_code = ${codes.city},
                       province_code = ${codes.province}, region_code = ${codes.region},` : tx``}
             issues = array_remove(issues, 'unclassified')
       WHERE id = ${id}`;
    await tx`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id) VALUES (${id}, 'updated', ${input.reason}, ${tx.json(changes as never)}, ${user.id})`;
  });
  await audit("poi.updated", { type: "poi", id }, `Edited “${input.name}” (${Object.keys(changes).join(", ")})`, { changes });
  await changed();
  return { ok: true, id, changed: Object.keys(changes) };
}));

poisAdminRouter.post("/pois/:id/verify", permit("pois.verify"), handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const { verification, note } = parseBody(verifySchema, req);
  const [cur] = await sql<{ verification: string; category_id: number | null; region_code: string | null; name: string }[]>`SELECT verification, category_id, region_code, name FROM pois WHERE id = ${id}`;
  if (!cur) throw notFound();
  requireScope(user, { categoryId: cur.category_id, regionCode: cur.region_code });
  await sql`
    UPDATE pois SET verification = ${verification}, verification_note = ${note},
           verified_at = ${verification === "verified" ? sql`now()` : sql`verified_at`}, verified_by = ${verification === "verified" ? user.id : null},
           issues = CASE WHEN ${verification === "verified"} THEN array_remove(issues, 'reported') ELSE issues END, updated_at = now(), updated_by = ${user.id}
     WHERE id = ${id}`;
  await sql`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id) VALUES (${id}, 'verified', ${note}, ${sql.json({ verification: [cur.verification, verification] })}, ${user.id})`;
  await audit("poi.verified", { type: "poi", id }, `Marked “${cur.name}” as ${verification.replace("_", " ")}`, { note });
  await changed();
  return { ok: true };
}));

const bulkSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(5000),
  action: z.enum(["verify", "needs_review", "unverify", "hide", "activate", "archive", "delete", "recategorize"]),
  subcategoryId: z.number().int().positive().optional(),
  reason: z.string().trim().max(500).optional(),
});

// Reviewers may verify in bulk; changing status or category, or deleting, needs the editing permissions.
poisAdminRouter.post("/pois/bulk", permit("pois.verify"), handle(async (req) => {
  const user = await requireUser();
  const { ids, action, subcategoryId, reason } = parseBody(bulkSchema, req);
  if (action === "delete") await requirePermission("pois.delete");
  else if (action !== "verify" && action !== "needs_review" && action !== "unverify") await requirePermission("pois.edit");
  // Staff limited to categories or regions only touch records inside them.
  const scoped = await sql<{ id: string }[]>`
    SELECT id FROM pois WHERE id = ANY(${ids})
       ${user.categoryScope.length ? sql`AND category_id = ANY(${user.categoryScope})` : sql``}
       ${user.regionScope.length ? sql`AND region_code = ANY(${user.regionScope})` : sql``}`;
  const allowed = scoped.map((r) => Number(r.id));
  if (!allowed.length) throw forbidden("None of these records are in the categories or regions you manage.");
  let affected = 0;
  await sql.begin(async (tx) => {
    let res;
    switch (action) {
      case "verify":
      case "needs_review":
      case "unverify": {
        const v = action === "verify" ? "verified" : action === "needs_review" ? "needs_review" : "unverified";
        res = await tx`UPDATE pois SET verification = ${v}, verified_at = ${v === "verified" ? tx`now()` : tx`NULL`}, verified_by = ${v === "verified" ? user.id : null}, updated_at = now(), updated_by = ${user.id} WHERE id = ANY(${allowed})`;
        await tx`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id) SELECT unnest(${allowed}::bigint[]), 'verified', ${reason ?? null}, ${tx.json({ verification: [null, v] })}, ${user.id}`;
        break;
      }
      case "hide":
      case "activate":
      case "archive": {
        const status = action === "hide" ? "hidden" : action === "archive" ? "archived" : "active";
        res = await tx`UPDATE pois SET status = ${status}, updated_at = now(), updated_by = ${user.id} WHERE id = ANY(${allowed}) AND status <> 'merged'`;
        await tx`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id) SELECT unnest(${allowed}::bigint[]), 'status', ${reason ?? null}, ${tx.json({ status: [null, status] })}, ${user.id}`;
        break;
      }
      case "recategorize": {
        if (!subcategoryId) throw badRequest("Choose the new category.");
        const [sc] = await tx<{ category_id: number }[]>`SELECT category_id FROM subcategories WHERE id = ${subcategoryId}`;
        if (!sc) throw badRequest("Choose a valid category.");
        if (user.categoryScope.length && !user.categoryScope.includes(sc.category_id)) throw forbidden("You can't move records into that category.");
        res = await tx`
          UPDATE pois SET subcategory_id = ${subcategoryId}, category_id = ${sc.category_id}, locked_fields = array_append(array_remove(locked_fields, 'subcategory_id'), 'subcategory_id'),
                 issues = array_remove(issues, 'unclassified'), updated_at = now(), updated_by = ${user.id}
           WHERE id = ANY(${allowed})`;
        await tx`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id) SELECT unnest(${allowed}::bigint[]), 'updated', ${reason ?? null}, ${tx.json({ subcategory_id: [null, subcategoryId] })}, ${user.id}`;
        break;
      }
      case "delete":
        res = await tx`DELETE FROM pois WHERE id = ANY(${allowed})`;
        break;
    }
    affected = res?.count ?? 0;
  });
  await audit(`poi.bulk_${action}`, { type: "poi" }, `${action.replace("_", " ")} on ${affected} record(s)`, { ids: allowed.slice(0, 200), reason });
  await changed();
  return { ok: true, affected, skipped: ids.length - allowed.length };
}));

poisAdminRouter.delete("/pois/:id", permit("pois.delete"), handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const [cur] = await sql<{ name: string; category_id: number | null; region_code: string | null }[]>`SELECT name, category_id, region_code FROM pois WHERE id = ${id}`;
  if (!cur) throw notFound();
  requireScope(user, { categoryId: cur.category_id, regionCode: cur.region_code });
  await sql`DELETE FROM pois WHERE id = ${id}`;
  await audit("poi.deleted", { type: "poi", id }, `Deleted “${cur.name}”`);
  await changed();
  return { ok: true };
}));

// --- Photo ---------------------------------------------------------------------------

/** Sets the place's photo: the browser sends the cropped picture; it is stored at 1920 px and 720 px (WebP). */
poisAdminRouter.put("/pois/:id/photo", permit("pois.edit"), imageUpload, handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const [poi] = await sql<{ category_id: number | null; region_code: string | null; name: string }[]>`SELECT category_id, region_code, name FROM pois WHERE id = ${id}`;
  if (!poi) throw notFound("This place no longer exists.");
  requireScope(user, { categoryId: poi.category_id, regionCode: poi.region_code });
  const img = await processImage(imageBody(req.body), "place_photo");
  const mediaId = await sql.begin(async (tx) => {
    const m = await saveMedia(tx, "place_photo", img, user.id);
    const [prev] = await tx<{ photo_id: string | null }[]>`SELECT photo_id FROM pois WHERE id = ${id} FOR UPDATE`;
    await tx`UPDATE pois SET photo_id = ${m}, updated_at = now(), updated_by = ${user.id} WHERE id = ${id}`;
    await tx`INSERT INTO poi_changes (poi_id, action, reason, changes, user_id) VALUES (${id}, 'updated', 'New photo', ${tx.json({ photo: [prev?.photo_id ? "previous photo" : null, "new photo"] })}, ${user.id})`;
    await retireMedia(tx, prev?.photo_id);
    return m;
  });
  await audit("poi.photo_changed", { type: "poi", id }, `Uploaded a photo of ${poi.name}`);
  return { photoUrl: mediaUrl(mediaId), photoThumbUrl: mediaUrl(mediaId, "thumb") };
}));

poisAdminRouter.delete("/pois/:id/photo", permit("pois.edit"), handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const [poi] = await sql<{ category_id: number | null; region_code: string | null; name: string }[]>`SELECT category_id, region_code, name FROM pois WHERE id = ${id}`;
  if (!poi) throw notFound("This place no longer exists.");
  requireScope(user, { categoryId: poi.category_id, regionCode: poi.region_code });
  await sql.begin(async (tx) => {
    const [prev] = await tx<{ photo_id: string | null }[]>`SELECT photo_id FROM pois WHERE id = ${id} FOR UPDATE`;
    await tx`UPDATE pois SET photo_id = NULL, updated_at = now(), updated_by = ${user.id} WHERE id = ${id}`;
    await retireMedia(tx, prev?.photo_id);
  });
  await audit("poi.photo_removed", { type: "poi", id }, `Removed the photo of ${poi.name}`);
  return { photoUrl: null, photoThumbUrl: null };
}));
