import { sql } from "@/config/database";
import { onEvent } from "@/lib/events";
import { whereFor, type PoiFilters } from "@/lib/pois";

/**
 * Mapbox Vector Tiles rendered by PostGIS (ST_AsMVT).
 *
 *  pois   below the grouping zoom, points are aggregated on a grid of about
 *         8×8 cells per tile, each cell carrying its count and most common
 *         category; above it, individual places with id, name and category.
 *  heat   a finer 32×32 grid of counts for the density heatmap.
 *  areas  region/province/city/barangay polygons with record counts and
 *         density for choropleth maps, simplified to the zoom level.
 */
export async function renderPoiTile(z: number, x: number, y: number, f: PoiFilters, groupUntil: number): Promise<Buffer> {
  const { where } = await whereFor(f, false);
  if (z <= groupUntil) {
    // About 85 px per cell on screen (512 px tiles), so neighbouring bubbles don't overlap.
    const cell = 360 / 2 ** z / 6;
    const [row] = await sql<{ mvt: Buffer | null }[]>`
      WITH b AS (SELECT ST_TileEnvelope(${z}, ${x}, ${y}) AS env, ST_Transform(ST_TileEnvelope(${z}, ${x}, ${y}), 4326) AS env4326),
      cells AS (
        SELECT count(*)::int AS n, min(p.id) AS id, mode() WITHIN GROUP (ORDER BY p.category_id) AS cat,
               min(p.name) AS name, ST_Centroid(ST_Collect(p.geom)) AS g
          FROM pois p, b
         WHERE p.geom && b.env4326 AND ${where}
         GROUP BY floor(ST_X(p.geom) / ${cell}), floor(ST_Y(p.geom) / ${cell}))
      SELECT ST_AsMVT(t, 'pois', 4096, 'geom') AS mvt
        FROM (SELECT c.n AS count, CASE WHEN c.n = 1 THEN c.id END AS id, c.cat, CASE WHEN c.n = 1 THEN c.name END AS name,
                     ST_AsMVTGeom(ST_Transform(c.g, 3857), b.env, 4096, 64, true) AS geom
                FROM cells c, b) t
       WHERE t.geom IS NOT NULL`;
    return row?.mvt ?? Buffer.alloc(0);
  }
  const [row] = await sql<{ mvt: Buffer | null }[]>`
    WITH b AS (SELECT ST_TileEnvelope(${z}, ${x}, ${y}) AS env, ST_Transform(ST_TileEnvelope(${z}, ${x}, ${y}), 4326) AS env4326)
    SELECT ST_AsMVT(t, 'pois', 4096, 'geom') AS mvt
      FROM (SELECT 1 AS count, p.id, p.category_id AS cat, p.name, ST_AsMVTGeom(ST_Transform(p.geom, 3857), b.env, 4096, 64, true) AS geom
              FROM pois p, b
             WHERE p.geom && b.env4326 AND ${where}
             LIMIT 6000) t
     WHERE t.geom IS NOT NULL`;
  return row?.mvt ?? Buffer.alloc(0);
}

export async function renderHeatTile(z: number, x: number, y: number, f: PoiFilters): Promise<Buffer> {
  const { where } = await whereFor(f, false);
  const cell = 360 / 2 ** z / 32;
  const [row] = await sql<{ mvt: Buffer | null }[]>`
    WITH b AS (SELECT ST_TileEnvelope(${z}, ${x}, ${y}) AS env, ST_Transform(ST_TileEnvelope(${z}, ${x}, ${y}), 4326) AS env4326),
    cells AS (
      SELECT count(*)::int AS n, ST_Centroid(ST_Collect(p.geom)) AS g
        FROM pois p, b WHERE p.geom && b.env4326 AND ${where}
       GROUP BY floor(ST_X(p.geom) / ${cell}), floor(ST_Y(p.geom) / ${cell}))
    SELECT ST_AsMVT(t, 'heat', 4096, 'geom') AS mvt
      FROM (SELECT c.n AS count, ST_AsMVTGeom(ST_Transform(c.g, 3857), b.env, 4096, 32, true) AS geom FROM cells c, b) t
     WHERE t.geom IS NOT NULL`;
  return row?.mvt ?? Buffer.alloc(0);
}

const LEVELS = {
  region: { table: "regions", code: "region_code" },
  province: { table: "provinces", code: "province_code" },
  city: { table: "cities", code: "city_code" },
  barangay: { table: "barangays", code: "barangay_code" },
} as const;
export type TileLevel = keyof typeof LEVELS;

export async function renderAreaTile(level: TileLevel, z: number, x: number, y: number, categoryId: number | null): Promise<Buffer> {
  const { table, code } = LEVELS[level];
  const tolerance = (360 / (256 * 2 ** z)) * 0.8;
  // Barangay counts come from the records themselves; the other levels from the statistics view.
  const counts =
    level === "barangay"
      ? sql`SELECT p.barangay_code AS code, count(*)::int AS n FROM pois p, b
             WHERE p.status = 'active' AND p.geom && b.env4326 ${categoryId ? sql`AND p.category_id = ${categoryId}` : sql``}
             GROUP BY 1`
      : sql`SELECT ${sql(code)} AS code, sum(total)::int AS n FROM stats_city_category
             WHERE ${sql(code)} <> '' ${categoryId ? sql`AND category_id = ${categoryId}` : sql``} GROUP BY 1`;
  const [row] = await sql<{ mvt: Buffer | null }[]>`
    WITH b AS (SELECT ST_TileEnvelope(${z}, ${x}, ${y}) AS env, ST_Transform(ST_TileEnvelope(${z}, ${x}, ${y}), 4326) AS env4326),
    counts AS (${counts})
    SELECT ST_AsMVT(t, 'areas', 4096, 'geom') AS mvt
      FROM (SELECT a.code, a.name, coalesce(c.n, 0) AS count, ${level === "barangay" ? sql`NULL::float8` : sql`a.area_km2::float8`} AS area_km2,
                   ${level === "barangay" ? sql`NULL::float8` : sql`CASE WHEN a.area_km2 > 0 THEN round((coalesce(c.n, 0) / a.area_km2 * 100)::numeric, 2)::float8 END`} AS density,
                   ST_AsMVTGeom(ST_Transform(ST_SimplifyPreserveTopology(a.geom, ${tolerance}), 3857), b.env, 4096, 16, true) AS geom
              FROM ${sql(table)} a CROSS JOIN b LEFT JOIN counts c ON c.code = a.code
             WHERE a.geom && b.env4326) t
     WHERE t.geom IS NOT NULL`;
  return row?.mvt ?? Buffer.alloc(0);
}

// --- In-process tile cache ------------------------------------------------------

type Entry = { at: number; buf: Buffer };
const TTL = 15 * 60_000;
const MAX_BYTES = 96 * 1024 * 1024;
const cache = new Map<string, Entry>();
let bytes = 0;

export function getCachedTile(key: string) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    bytes -= hit.buf.length;
    return null;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit.buf;
}

export function setCachedTile(key: string, buf: Buffer) {
  const old = cache.get(key);
  if (old) bytes -= old.buf.length;
  cache.set(key, { at: Date.now(), buf });
  bytes += buf.length;
  while (bytes > MAX_BYTES && cache.size) {
    const [k, v] = cache.entries().next().value!;
    cache.delete(k);
    bytes -= v.buf.length;
  }
}

export function clearTileCache() {
  cache.clear();
  bytes = 0;
}

onEvent("pois_changed", clearTileCache);
onEvent("stats_refreshed", clearTileCache);
onEvent("settings_changed", clearTileCache);
onEvent("taxonomy_changed", clearTileCache);
