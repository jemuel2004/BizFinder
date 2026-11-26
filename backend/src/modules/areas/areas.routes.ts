import { Router } from "express";
import type { AreaLevel } from "@bizfinder/shared/constants";
import type { AreaDetail, AreaRef } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { areaLevel, boundaryGeoJson, locatePoint } from "@/lib/geo";
import { queryTerms } from "@/lib/pois";
import { areaStats, categoryStats } from "@/lib/stats";
import { badRequest, handle, intList, notFound, num, psgc, queryRecord } from "@/utils/http";

export const areasRouter = Router();

const CHILD: Record<AreaLevel, AreaLevel | null> = { region: "province", province: "city", city: "barangay", barangay: null };

areasRouter.get("/areas", handle(async (req) => {
  const q = queryRecord(req);
  const level = (["region", "province", "city"] as const).find((l) => l === q.level) ?? "region";
  return { level, items: await areaStats(level, { parent: psgc(q.parent), categories: intList(q.cat) }) };
}));

/** Typeahead over regions, provinces, cities and barangays (with their parents for context). */
areasRouter.get("/areas/search", handle(async (req) => {
  const q = queryRecord(req).q?.trim() ?? "";
  if (q.length < 2) return { items: [] };
  const t = queryTerms(q).norm;
  const levels = (queryRecord(req).levels ?? "region,province,city,barangay").split(",");
  const items = await sql<{ code: string; name: string; level: AreaLevel; detail: string | null; s: number }[]>`
    SELECT * FROM (
      SELECT code, name, 'region' AS level, short_name AS detail, similarity(norm_name(name), ${t}) + 0.3 AS s FROM regions
       WHERE ${levels.includes("region")} AND (norm_name(name || ' ' || coalesce(short_name, '')) LIKE ${"%" + t + "%"} OR norm_name(name) % ${t})
      UNION ALL
      SELECT p.code, p.name, 'province', r.short_name, similarity(norm_name(p.name), ${t}) + 0.2 FROM provinces p JOIN regions r ON r.code = p.region_code
       WHERE ${levels.includes("province")} AND (norm_name(p.name) LIKE ${"%" + t + "%"} OR norm_name(p.name) % ${t})
      UNION ALL
      SELECT c.code, c.name, 'city', p.name, similarity(norm_name(c.name), ${t}) + 0.1 FROM cities c JOIN provinces p ON p.code = c.province_code
       WHERE ${levels.includes("city")} AND (norm_name(c.name) LIKE ${"%" + t + "%"} OR norm_name(c.name) % ${t})
      UNION ALL
      SELECT b.code, b.name, 'barangay', c.name, similarity(norm_name(b.name), ${t}) FROM barangays b JOIN cities c ON c.code = b.city_code
       WHERE ${levels.includes("barangay") && t.length >= 3} AND norm_name(b.name) LIKE ${t + "%"}
    ) a ORDER BY s DESC, length(name) LIMIT 12`;
  return { items: items.map(({ s: _s, ...i }) => ({ ...i, detail: i.detail?.replace(/^NCR .*/, "Metro Manila") ?? null })) };
}));

areasRouter.get("/areas/:code", handle(async (req): Promise<AreaDetail> => {
  const code = psgc(String(req.params.code));
  if (!code) throw notFound("Area not found.");
  const level = await areaLevel(code);
  if (!level) throw notFound("Area not found.");
  const table = { region: sql`regions`, province: sql`provinces`, city: sql`cities`, barangay: sql`barangays` }[level];
  const [a] = await sql<{ name: string; kind: string | null; area_km2: number | null; population: number | null; population_year: number | null; bbox: string | null; cx: number | null; cy: number | null; region_code: string | null; province_code: string | null; city_code: string | null }[]>`
    SELECT name, ${level === "barangay" || level === "region" ? sql`NULL::text` : sql`kind`} AS kind,
           ${level === "barangay" ? sql`NULL::float8` : sql`area_km2::float8`} AS area_km2,
           ${level === "barangay" ? sql`NULL::float8` : sql`population::float8`} AS population,
           ${level === "region" || level === "province" ? sql`population_year` : sql`NULL::int`} AS population_year,
           ST_AsText(ST_Envelope(geom)) AS bbox, ST_X(centroid) AS cx, ST_Y(centroid) AS cy,
           ${level === "province" || level === "city" ? sql`region_code` : sql`NULL::text`} AS region_code,
           ${level === "city" ? sql`province_code` : sql`NULL::text`} AS province_code,
           ${level === "barangay" ? sql`city_code` : sql`NULL::text`} AS city_code
      FROM ${table} WHERE code = ${code}`;

  // Breadcrumb
  const parents: AreaRef[] = [];
  let cityCode = a.city_code;
  let provinceCode = a.province_code;
  let regionCode = a.region_code;
  if (cityCode) {
    const [c] = await sql<{ name: string; province_code: string; region_code: string }[]>`SELECT name, province_code, region_code FROM cities WHERE code = ${cityCode}`;
    parents.unshift({ code: cityCode, name: c.name, level: "city" });
    provinceCode = c.province_code;
    regionCode = c.region_code;
  }
  if (provinceCode) {
    const [p] = await sql<{ name: string; region_code: string }[]>`SELECT name, region_code FROM provinces WHERE code = ${provinceCode}`;
    parents.unshift({ code: provinceCode, name: p.name, level: "province" });
    regionCode = p.region_code;
  }
  if (regionCode) {
    const [r] = await sql<{ name: string }[]>`SELECT name FROM regions WHERE code = ${regionCode}`;
    parents.unshift({ code: regionCode, name: r.name, level: "region" });
  }

  // Count, rank and coverage among siblings
  let count = 0;
  let rank: number | null = null;
  let siblings: number | null = null;
  let coverage: AreaDetail["coverage"] = "typical";
  let density: number | null = null;
  let per10k: number | null = null;
  if (level === "barangay") {
    [{ count }] = await sql<{ count: number }[]>`SELECT count(*)::int AS count FROM pois WHERE status = 'active' AND barangay_code = ${code}`;
    coverage = count === 0 ? "none" : "typical";
  } else {
    const parent = level === "province" ? regionCode : level === "city" ? provinceCode : null;
    const list = await areaStats(level, { parent });
    const idx = list.findIndex((x) => x.code === code);
    const self = list[idx];
    count = self?.count ?? 0;
    rank = idx >= 0 ? idx + 1 : null;
    siblings = list.length;
    coverage = self?.coverage ?? "none";
    density = self?.density ?? null;
    per10k = self?.per10k ?? null;
  }

  const childLevel = CHILD[level];
  let children: AreaDetail["children"] = [];
  if (childLevel === "province" || childLevel === "city") children = await areaStats(childLevel, { parent: code });
  else if (childLevel === "barangay") {
    const rows = await sql<{ code: string; name: string; n: number }[]>`
      SELECT b.code, b.name, count(p.id)::int AS n FROM barangays b
        LEFT JOIN pois p ON p.barangay_code = b.code AND p.status = 'active'
       WHERE b.city_code = ${code} GROUP BY b.code, b.name ORDER BY n DESC, b.name`;
    const total = rows.reduce((s, r) => s + r.n, 0);
    children = rows.map((r) => ({ code: r.code, name: r.name, level: "barangay", parentName: a.name, count: r.n, areaKm2: null, density: null, population: null, per10k: null, share: total ? r.n / total : 0, coverage: r.n ? "typical" : "none" }));
  }

  const column = { region: sql`region_code`, province: sql`province_code`, city: sql`city_code`, barangay: sql`barangay_code` }[level];
  const topSubs = await sql<{ id: number; name: string; category_id: number; n: number }[]>`
    SELECT s.id, s.name, s.category_id, count(*)::int AS n FROM pois p JOIN subcategories s ON s.id = p.subcategory_id
     WHERE p.status = 'active' AND p.${column} = ${code} GROUP BY s.id ORDER BY n DESC LIMIT 10`;

  const nums = a.bbox?.match(/-?\d+(\.\d+)?/g)?.map(Number);
  const bbox: AreaDetail["bbox"] = nums && nums.length >= 8 ? [Math.min(nums[0], nums[4]), Math.min(nums[1], nums[5]), Math.max(nums[0], nums[4]), Math.max(nums[1], nums[5])] : null;
  return {
    code, name: a.name, level, kind: a.kind, parents, areaKm2: a.area_km2, population: a.population, populationYear: a.population_year,
    count, density, per10k, rankInParent: rank, siblings, coverage, bbox, center: a.cx !== null && a.cy !== null ? [a.cx, a.cy] : null,
    categories: await categoryStats({ level, code }),
    topSubcategories: topSubs.map((s) => ({ id: s.id, name: s.name, categoryId: s.category_id, count: s.n })),
    children, childLevel,
  };
}));

areasRouter.get("/areas/:code/boundary", handle(async (req, res) => {
  const code = psgc(String(req.params.code));
  const level = code ? await areaLevel(code) : null;
  if (!code || !level) throw notFound("Area not found.");
  const geometry = await boundaryGeoJson(level, code, level === "region" ? 0.005 : level === "province" ? 0.002 : 0.0005);
  res.setHeader("Cache-Control", "public, max-age=86400");
  return { type: "Feature", properties: { code, level }, geometry };
}));

areasRouter.get("/geo/locate", handle(async (req) => {
  const q = queryRecord(req);
  const lat = num(q.lat);
  const lon = num(q.lon);
  if (lat === null || lon === null) throw badRequest("lat and lon are required.");
  return locatePoint(lat, lon);
}));

/** Geodesic distance between two points (WGS 84 ellipsoid, PostGIS geography). */
areasRouter.get("/geo/distance", handle(async (req) => {
  const q = queryRecord(req);
  const parse = (s: string | undefined) => {
    const [lat, lon] = (s ?? "").split(",").map(Number);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  };
  const a = parse(q.from);
  const b = parse(q.to);
  if (!a || !b) throw badRequest("Use from=lat,lon&to=lat,lon.");
  const [r] = await sql<{ m: number; az: number | null }[]>`
    SELECT ST_Distance(ST_MakePoint(${a.lon}, ${a.lat})::geography, ST_MakePoint(${b.lon}, ${b.lat})::geography) AS m,
           degrees(ST_Azimuth(ST_MakePoint(${a.lon}, ${a.lat})::geography, ST_MakePoint(${b.lon}, ${b.lat})::geography)) AS az`;
  return { meters: Math.round(r.m), kilometers: Math.round(r.m / 10) / 100, bearing: r.az === null ? null : Math.round(r.az) };
}));
