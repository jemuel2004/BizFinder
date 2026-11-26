import type { AreaLevel } from "@bizfinder/shared/constants";
import type { AreaRef } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { emit } from "@/lib/events";
import { queueStatsRefresh } from "@/lib/jobs/queue";

/** Which barangay, city/municipality, province and region a point falls in. */
export async function locatePoint(lat: number, lon: number) {
  const [r] = await sql<{ barangay_code: string | null; barangay: string | null; city_code: string | null; city: string | null; province_code: string | null; province: string | null; region_code: string | null; region: string | null }[]>`
    WITH pt AS (SELECT ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326) AS g),
    hit AS (
      SELECT (SELECT code FROM barangay_parts bp, pt WHERE ST_Intersects(bp.geom, pt.g) LIMIT 1) AS brgy,
             coalesce((SELECT code FROM city_parts cp, pt WHERE ST_Intersects(cp.geom, pt.g) LIMIT 1),
                      (SELECT code FROM city_parts cp, pt WHERE ST_DWithin(cp.geom, pt.g, 0.045) ORDER BY cp.geom <-> pt.g LIMIT 1)) AS city)
    SELECT b.code AS barangay_code, b.name AS barangay, c.code AS city_code, c.name AS city, pv.code AS province_code, pv.name AS province,
           r.code AS region_code, r.name AS region
      FROM hit
      LEFT JOIN barangays b ON b.code = hit.brgy
      LEFT JOIN cities c ON c.code = coalesce(b.city_code, hit.city)
      LEFT JOIN provinces pv ON pv.code = c.province_code
      LEFT JOIN regions r ON r.code = c.region_code`;
  const ref = (code: string | null, name: string | null, level: AreaLevel): AreaRef | null => (code && name ? { code, name, level } : null);
  return {
    barangay: ref(r?.barangay_code ?? null, r?.barangay ?? null, "barangay"),
    city: ref(r?.city_code ?? null, r?.city ?? null, "city"),
    province: ref(r?.province_code ?? null, r?.province ?? null, "province"),
    region: ref(r?.region_code ?? null, r?.region ?? null, "region"),
  };
}

/** The level of a PSGC code, found by looking it up (codes of districts and NCR cities don't follow one pattern). */
export async function areaLevel(code: string): Promise<AreaLevel | null> {
  const [r] = await sql<{ level: AreaLevel }[]>`
    SELECT 'region' AS level FROM regions WHERE code = ${code}
    UNION ALL SELECT 'province' FROM provinces WHERE code = ${code}
    UNION ALL SELECT 'city' FROM cities WHERE code = ${code}
    UNION ALL SELECT 'barangay' FROM barangays WHERE code = ${code}
    LIMIT 1`;
  return r?.level ?? null;
}

/** Re-matches every record to its areas (after boundaries are reloaded), in batches. */
export async function reassignAreas(progress: (share: number) => Promise<void> = async () => {}) {
  const [range] = await sql<{ lo: number; hi: number }[]>`SELECT coalesce(min(id), 0)::bigint AS lo, coalesce(max(id), 0)::bigint AS hi FROM pois`;
  const lo = Number(range.lo);
  const hi = Number(range.hi);
  const step = 20_000;
  let changed = 0;
  for (let start = lo; start <= hi; start += step) {
    const res = await sql`
      UPDATE pois p SET barangay_code = a.brgy, city_code = coalesce(b.city_code, a.city), province_code = c.province_code, region_code = c.region_code,
             issues = CASE WHEN coalesce(b.city_code, a.city) IS NULL THEN array_append(array_remove(p.issues, 'unassigned_area'), 'unassigned_area')
                           ELSE array_remove(p.issues, 'unassigned_area') END
        FROM (SELECT p2.id,
                     (SELECT bp.code FROM barangay_parts bp WHERE ST_Intersects(bp.geom, p2.geom) LIMIT 1) AS brgy,
                     coalesce((SELECT cp.code FROM city_parts cp WHERE ST_Intersects(cp.geom, p2.geom) LIMIT 1),
                              (SELECT cp.code FROM city_parts cp WHERE ST_DWithin(cp.geom, p2.geom, 0.045) ORDER BY cp.geom <-> p2.geom LIMIT 1)) AS city
                FROM pois p2 WHERE p2.id BETWEEN ${start} AND ${start + step - 1}) a
        LEFT JOIN barangays b ON b.code = a.brgy
        LEFT JOIN cities c ON c.code = coalesce(b.city_code, a.city)
       WHERE p.id = a.id AND (p.city_code IS DISTINCT FROM coalesce(b.city_code, a.city) OR p.barangay_code IS DISTINCT FROM a.brgy)`;
    changed += res.count;
    await progress(hi > lo ? (start - lo) / (hi - lo) : 1);
  }
  await queueStatsRefresh();
  await emit("pois_changed");
  return { changed };
}

export async function boundaryGeoJson(level: Exclude<AreaLevel, "barangay"> | "barangay", code: string, tolerance = 0.0005) {
  const table = { region: sql`regions`, province: sql`provinces`, city: sql`cities`, barangay: sql`barangays` }[level];
  const [r] = await sql<{ g: string | null }[]>`SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, ${tolerance}), 5) AS g FROM ${table} WHERE code = ${code}`;
  return r?.g ? JSON.parse(r.g) : null;
}
