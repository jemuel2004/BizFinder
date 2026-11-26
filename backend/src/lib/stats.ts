import type { AreaLevel } from "@bizfinder/shared/constants";
import type { AreaStat, CategoryStat, CoverageLevel } from "@bizfinder/shared/types";
import { sql, type Fragment } from "@/config/database";
import { emit } from "@/lib/events";
import { provinceLabel } from "@/lib/pois";
import { getSettings, setSystemValue } from "@/lib/settings";
import { getTaxonomy } from "@/lib/taxonomy";

/** Recomputes the per-city, per-category counts (worker job after imports and edits). */
export async function refreshStats() {
  const started = Date.now();
  await sql`REFRESH MATERIALIZED VIEW CONCURRENTLY stats_city_category`;
  await setSystemValue("stats.refreshedAt", new Date().toISOString());
  await emit("stats_refreshed");
  return { ms: Date.now() - started };
}

type StatLevel = Exclude<AreaLevel, "barangay">;
const TABLE = { region: sql`regions`, province: sql`provinces`, city: sql`cities` } as const;
const CODE = { region: sql`region_code`, province: sql`province_code`, city: sql`city_code` } as const;

export function parentFilter(level: StatLevel, parent: string | null): { stats: Fragment; area: Fragment } {
  if (!parent) return { stats: sql``, area: sql`` };
  if (level === "province") return { stats: sql`AND region_code = ${parent}`, area: sql`AND a.region_code = ${parent}` };
  if (level === "city") {
    return parent.endsWith("00000") && parent.slice(2, 5) === "000"
      ? { stats: sql`AND region_code = ${parent}`, area: sql`AND a.region_code = ${parent}` }
      : { stats: sql`AND province_code = ${parent}`, area: sql`AND a.province_code = ${parent}` };
  }
  return { stats: sql``, area: sql`` };
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * Records per area with density and a coverage level. Coverage compares an
 * area's records per km² with the median area in the same list: it describes
 * how much is mapped in the dataset, not how many establishments exist.
 */
export async function areaStats(level: StatLevel, opts: { parent?: string | null; categories?: number[] } = {}): Promise<AreaStat[]> {
  const pf = parentFilter(level, opts.parent ?? null);
  const cat = opts.categories?.length ? sql`AND category_id = ANY(${opts.categories})` : sql``;
  const parentName =
    level === "region" ? sql`NULL::text` : level === "province" ? sql`(SELECT short_name FROM regions r WHERE r.code = a.region_code)` : sql`(SELECT name FROM provinces pv WHERE pv.code = a.province_code)`;
  const rows = await sql<{ code: string; name: string; parent_name: string | null; area_km2: number | null; population: number | null; n: number }[]>`
    SELECT a.code, a.name, ${parentName} AS parent_name, a.area_km2::float8 AS area_km2, a.population::float8 AS population, coalesce(s.n, 0)::int AS n
      FROM ${TABLE[level]} a
      LEFT JOIN (SELECT ${CODE[level]} AS code, sum(total)::int AS n FROM stats_city_category WHERE TRUE ${cat} ${pf.stats} GROUP BY 1) s ON s.code = a.code
     WHERE TRUE ${pf.area}`;
  const total = rows.reduce((s, r) => s + r.n, 0);
  const ratio = (await getSettings())["quality.lowCoverageRatio"];
  const densities = rows.filter((r) => r.area_km2 && r.n > 0).map((r) => r.n / r.area_km2!);
  const med = median(densities);
  return rows
    .map((r): AreaStat => {
      const density = r.area_km2 ? (r.n / r.area_km2) * 100 : null;
      let coverage: CoverageLevel = "typical";
      if (r.n === 0) coverage = "none";
      else if (density !== null && med > 0) coverage = density / 100 < med * ratio ? "limited" : density / 100 > med * 2 ? "high" : "typical";
      return {
        code: r.code,
        name: level === "province" ? r.name.replace(/^NCR /, "Metro Manila – ") : r.name,
        level,
        parentName: level === "city" ? provinceLabel(r.parent_name) : r.parent_name,
        count: r.n,
        areaKm2: r.area_km2,
        density: density === null ? null : Math.round(density * 100) / 100,
        population: r.population,
        per10k: r.population ? Math.round((r.n / r.population) * 10_000 * 100) / 100 : null,
        share: total ? r.n / total : 0,
        coverage,
      };
    })
    .sort((a, b) => b.count - a.count);
}

/** Records per category, optionally inside one area. */
export async function categoryStats(area: { level: AreaLevel; code: string } | null = null): Promise<CategoryStat[]> {
  const t = await getTaxonomy();
  let rows: { category_id: number; n: number }[];
  if (area?.level === "barangay") {
    rows = await sql`SELECT category_id, count(*)::int AS n FROM pois WHERE status = 'active' AND barangay_code = ${area.code} GROUP BY 1`;
  } else {
    const where = area ? sql`AND ${CODE[area.level as StatLevel]} = ${area.code}` : sql``;
    rows = await sql`SELECT category_id, sum(total)::int AS n FROM stats_city_category WHERE TRUE ${where} GROUP BY 1`;
  }
  const total = rows.reduce((s, r) => s + r.n, 0);
  return t.categories
    .map((c) => {
      const n = rows.find((r) => r.category_id === c.id)?.n ?? 0;
      return { categoryId: c.id, slug: c.slug, name: c.name, color: c.color, icon: c.icon, count: n, share: total ? n / total : 0 };
    })
    .sort((a, b) => b.count - a.count);
}

export async function overallTotals() {
  const [r] = await sql<{ pois: number; verified: number; with_contact: number; with_hours: number; cities_covered: number; cities: number }[]>`
    SELECT coalesce(sum(total), 0)::int AS pois, coalesce(sum(verified), 0)::int AS verified,
           coalesce(sum(with_contact), 0)::int AS with_contact, coalesce(sum(with_hours), 0)::int AS with_hours,
           (SELECT count(DISTINCT city_code) FROM stats_city_category WHERE city_code <> '')::int AS cities_covered,
           (SELECT count(*) FROM cities)::int AS cities
      FROM stats_city_category`;
  return r;
}

export async function completenessBuckets(where: Fragment = sql`p.status = 'active'`) {
  const rows = await sql<{ bucket: string; n: number }[]>`
    SELECT CASE WHEN completeness < 30 THEN '0–29' WHEN completeness < 45 THEN '30–44' WHEN completeness < 60 THEN '45–59'
                WHEN completeness < 75 THEN '60–74' ELSE '75–100' END AS bucket, count(*)::int AS n
      FROM pois p WHERE ${where} GROUP BY 1`;
  return ["0–29", "30–44", "45–59", "60–74", "75–100"].map((b) => ({ bucket: b, count: rows.find((r) => r.bucket === b)?.n ?? 0 }));
}
