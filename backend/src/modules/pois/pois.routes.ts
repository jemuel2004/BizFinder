import { Router } from "express";
import { EDITABLE_FIELDS, PH_BOUNDS, SORTS, type SortKey } from "@bizfinder/shared/constants";
import type { NearbyResult } from "@bizfinder/shared/types";
import { reportSchema } from "@bizfinder/shared/validation";
import { sql } from "@/config/database";
import { getCurrentUser } from "@/lib/auth";
import { emit } from "@/lib/events";
import { locatePoint } from "@/lib/geo";
import { placePhoto } from "@/lib/photos";
import { getPoiDetail, isPublic, pointSql, readFilters, searchPois, SUMMARY_COLUMNS, SUMMARY_JOINS, toSummaries, whereFor, type SummaryRow } from "@/lib/pois";
import { requestIp } from "@/lib/request";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/middleware";
import { badRequest, forbidden, handle, int, intParam, notFound, num, parseBody, queryRecord } from "@/utils/http";

export const poisRouter = Router();

poisRouter.get("/pois", handle(async (req) => {
  const q = queryRecord(req);
  const s = await getSettings();
  const sort = (SORTS as readonly string[]).includes(q.sort) ? (q.sort as SortKey) : (s["directory.defaultSort"] as SortKey);
  const pageSize = int(q.limit, s["directory.pageSize"], 1, 100);
  return searchPois(readFilters(q), sort, int(q.page, 1, 1, 10_000), pageSize);
}));

/** Places near a point, nearest first, with counts per category inside the radius. */
poisRouter.get("/pois/nearby", handle(async (req): Promise<NearbyResult> => {
  const q = queryRecord(req);
  const s = await getSettings();
  const lat = num(q.lat);
  const lon = num(q.lon);
  if (lat === null || lon === null || lat < PH_BOUNDS.minLat - 1 || lat > PH_BOUNDS.maxLat + 1 || lon < PH_BOUNDS.minLon - 1 || lon > PH_BOUNDS.maxLon + 1) {
    throw badRequest("Choose a location inside the Philippines.");
  }
  const maxM = s["map.nearbyMaxRadiusKm"] * 1000;
  const radius = Math.min(maxM, Math.max(100, num(q.radius) ?? s["map.nearbyDefaultRadiusKm"] * 1000));
  const limit = int(q.limit, 60, 1, 200);
  const f = readFilters({ ...q, radius: String(radius) });
  const { where } = await whereFor(f, false);
  const { where: whereAll } = await whereFor({ ...f, categories: [], subcategories: [] }, false);
  const pt = pointSql(lat, lon);
  const [rows, byCategory, area] = await Promise.all([
    sql<SummaryRow[]>`
      SELECT * FROM (
        SELECT ${SUMMARY_COLUMNS}, ST_Distance(p.geom::geography, ${pt}::geography) AS distance_m
          FROM pois p ${SUMMARY_JOINS}
         WHERE ${where}
         ORDER BY p.geom <-> ${pt}
         LIMIT ${limit * 2}) x
      ORDER BY distance_m LIMIT ${limit}`,
    sql<{ category_id: number; n: number }[]>`SELECT p.category_id, count(*)::int AS n FROM pois p WHERE ${whereAll} GROUP BY 1 ORDER BY 2 DESC`,
    locatePoint(lat, lon),
  ]);
  return {
    center: { lat, lon },
    radiusM: radius,
    items: await toSummaries(rows),
    byCategory: byCategory.map((r) => ({ categoryId: r.category_id, count: r.n })),
    total: byCategory.filter((r) => !f.categories.length || f.categories.includes(r.category_id)).reduce((a, r) => a + r.n, 0),
    area,
  };
}));

poisRouter.get("/pois/:id", handle(async (req) => {
  const poi = await getPoiDetail(intParam(req));
  if (!poi) throw notFound("This place isn't in the directory.");
  if (poi.status === "merged" && poi.mergedInto) return { mergedInto: poi.mergedInto };
  if (!(await isPublic(poi)) && !(await getCurrentUser())) throw notFound("This place isn't in the directory.");
  return poi;
}));

/** Other places around one place: the same category first, then anything nearby. */
/** The best photo of a place (staff upload, or a matching Wikimedia Commons photo); null when there is none. */
poisRouter.get("/pois/:id/photo", handle(async (req, res) => {
  const photo = await placePhoto(intParam(req));
  res.setHeader("Cache-Control", photo ? "public, max-age=3600" : "public, max-age=600");
  return { photo };
}));

poisRouter.get("/pois/:id/nearby", handle(async (req) => {
  const id = intParam(req);
  const [p] = await sql<{ lat: number; lon: number; category_id: number | null }[]>`SELECT ST_Y(geom) AS lat, ST_X(geom) AS lon, category_id FROM pois WHERE id = ${id}`;
  if (!p) throw notFound();
  const pt = pointSql(p.lat, p.lon);
  const { where } = await whereFor(readFilters({ radius: "3000", lat: String(p.lat), lon: String(p.lon) }), false);
  const near = (extra: ReturnType<typeof sql>) => sql<SummaryRow[]>`
    SELECT ${SUMMARY_COLUMNS}, ST_Distance(p.geom::geography, ${pt}::geography) AS distance_m
      FROM pois p ${SUMMARY_JOINS}
     WHERE ${where} AND p.id <> ${id} ${extra}
     ORDER BY p.geom <-> ${pt} LIMIT 6`;
  const [same, others] = await Promise.all([
    p.category_id ? near(sql`AND p.category_id = ${p.category_id}`) : Promise.resolve([] as SummaryRow[]),
    near(p.category_id ? sql`AND p.category_id IS DISTINCT FROM ${p.category_id}` : sql``),
  ]);
  return { sameCategory: await toSummaries(same), others: await toSummaries(others) };
}));

// --- Visitor reports and suggestions -----------------------------------------------

const reportLimit = rateLimit({ windowMs: 10 * 60_000, max: 8, key: "reports" });

function cleanProposed(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const field of EDITABLE_FIELDS) {
    const v = raw[field];
    if (v === undefined || v === null || v === "") continue;
    if (field === "location") {
      const loc = v as { lat?: unknown; lon?: unknown };
      const lat = Number(loc.lat);
      const lon = Number(loc.lon);
      if (lat >= PH_BOUNDS.minLat && lat <= PH_BOUNDS.maxLat && lon >= PH_BOUNDS.minLon && lon <= PH_BOUNDS.maxLon) out.location = { lat, lon };
    } else if (field === "subcategory_id") {
      const n = Number(v);
      if (Number.isInteger(n) && n > 0) out.subcategory_id = n;
    } else out[field] = String(v).trim().slice(0, field === "description" ? 2000 : 400);
  }
  return out;
}

async function submitReport(req: Parameters<Parameters<typeof handle>[0]>[0], poiId: number | null) {
  const s = await getSettings();
  if (!s["corrections.enabled"]) throw forbidden("Reports are turned off right now.");
  const body = parseBody(reportSchema, req);
  if (body.website2) return { ok: true, id: 0 }; // honeypot
  if (s["corrections.requireEmail"] && !body.reporterEmail) throw badRequest("Please add your email address so we can follow up.");
  const proposed = cleanProposed(body.proposed);
  if (poiId === null) {
    if (!s["corrections.allowNewPlaces"]) throw forbidden("Suggestions of new places are turned off right now.");
    if (!proposed.name || !proposed.location) throw badRequest("Add the place's name and pin it on the map.");
  } else if (!body.message && !Object.keys(proposed).length && body.kind !== "closed" && body.kind !== "duplicate") {
    throw badRequest("Tell us what's wrong, or suggest the correct details.");
  }
  const [r] = await sql<{ id: number }[]>`
    INSERT INTO poi_reports (poi_id, kind, message, proposed, reporter_name, reporter_email, ip)
    VALUES (${poiId}, ${poiId === null ? "new_place" : body.kind}, ${body.message}, ${sql.json(proposed as never)}, ${body.reporterName},
            ${body.reporterEmail}, ${requestIp()})
    RETURNING id`;
  if (poiId !== null) {
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM poi_reports WHERE poi_id = ${poiId} AND status = 'pending'`;
    await sql`UPDATE pois SET issues = array_append(array_remove(issues, 'reported'), 'reported') WHERE id = ${poiId}`;
    if (n >= s["corrections.flagAfter"]) await sql`UPDATE pois SET verification = 'needs_review' WHERE id = ${poiId} AND verification <> 'flagged'`;
  }
  await emit("corrections_changed");
  return { ok: true, id: Number(r.id) };
}

poisRouter.post("/pois/:id/reports", reportLimit, handle(async (req) => {
  const id = intParam(req);
  const [p] = await sql`SELECT 1 FROM pois WHERE id = ${id} AND status = 'active'`;
  if (!p) throw notFound("This place isn't in the directory.");
  return submitReport(req, id);
}));

poisRouter.post("/suggestions", reportLimit, handle(async (req) => submitReport(req, null)));
