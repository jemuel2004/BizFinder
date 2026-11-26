import { Router } from "express";
import { friendlyPlaceName, HERO_CHIPS } from "@bizfinder/shared/constants";
import type { DotGrid, HeroMap, InsightsOverview } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { onEvent } from "@/lib/events";
import { areaStats, categoryStats, completenessBuckets, overallTotals } from "@/lib/stats";
import { getTaxonomy } from "@/lib/taxonomy";
import { handle, intList, psgc, queryRecord } from "@/utils/http";

/** Public analytics: distribution, coverage and density of the records in the directory. */
export const insightsRouter = Router();

const cache = new Map<string, { at: number; value: unknown }>();
for (const e of ["pois_changed", "stats_refreshed", "settings_changed"] as const) onEvent(e, () => cache.clear());

/** Caches a computation; requests that arrive while it runs share the same result. */
async function memo<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as Promise<T>;
  const value = fn();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => {
    if (cache.get(key)?.value === value) cache.set(key, { at: 0, value });
  });
  return value;
}

insightsRouter.get("/insights/overview", handle(async () =>
  memo("overview", 5 * 60_000, async (): Promise<InsightsOverview> => {
    const [totals, byRegion, byCategory, cities, completeness, t, last] = await Promise.all([
      overallTotals(),
      areaStats("region"),
      categoryStats(),
      areaStats("city"),
      completenessBuckets(),
      getTaxonomy(),
      sql<{ at: Date | null }[]>`SELECT max(finished_at) AS at FROM import_batches WHERE status IN ('completed', 'completed_with_errors')`,
    ]);
    return {
      totals: {
        pois: totals.pois, categories: t.categories.filter((c) => c.isActive).length, citiesCovered: totals.cities_covered,
        cities: totals.cities, verified: totals.verified, withContact: totals.with_contact, withHours: totals.with_hours,
      },
      byRegion,
      byCategory,
      topCities: cities.slice(0, 12),
      leastCovered: cities.filter((c) => c.coverage === "limited" || c.coverage === "none").sort((a, b) => (a.density ?? 0) - (b.density ?? 0)).slice(0, 15),
      completeness,
      lastUpdated: last[0]?.at?.toISOString() ?? null,
    };
  }),
));

insightsRouter.get("/insights/distribution", handle(async (req) => {
  const q = queryRecord(req);
  const level = (["region", "province", "city"] as const).find((l) => l === q.level) ?? "region";
  const cats = intList(q.cat);
  return memo(`dist:${level}:${q.parent ?? ""}:${cats.join(",")}`, 5 * 60_000, async () => ({
    level,
    items: await areaStats(level, { parent: psgc(q.parent), categories: cats }),
    categories: await categoryStats(null),
  }));
}));

insightsRouter.get("/insights/coverage", handle(async (req) => {
  const q = queryRecord(req);
  const cats = intList(q.cat);
  return memo(`coverage:${q.parent ?? ""}:${cats.join(",")}`, 5 * 60_000, async () => {
    const items = await areaStats("city", { parent: psgc(q.parent), categories: cats });
    const counts = { none: 0, limited: 0, typical: 0, high: 0 };
    for (const i of items) counts[i.coverage]++;
    return { counts, items: items.filter((i) => i.coverage === "none" || i.coverage === "limited").sort((a, b) => (a.density ?? 0) - (b.density ?? 0)).slice(0, 200) };
  });
}));

/** A dot grid of the whole country for the home page: one dot per ~9 km cell with records. */
insightsRouter.get("/insights/dotmap", handle(async (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  return memo("dotmap", 60 * 60_000, async (): Promise<DotGrid> => {
    const cell = 0.08;
    const rows = await sql<{ x: number; y: number; n: number }[]>`
      SELECT round((floor(ST_X(geom) / ${cell}) * ${cell} + ${cell / 2})::numeric, 3)::float8 AS x,
             round((floor(ST_Y(geom) / ${cell}) * ${cell} + ${cell / 2})::numeric, 3)::float8 AS y, count(*)::int AS n
        FROM pois WHERE status = 'active' GROUP BY 1, 2`;
    return { cell, points: rows.map((r) => [r.x, r.y, r.n]), max: rows.reduce((m, r) => Math.max(m, r.n), 0) };
  });
}));

/** Kinds of places used for the home map's "live" pings (well known and easy to picture). */
const PING_KINDS = ["hospital", "school", "college", "university", "bank", "restaurant", "fast-food", "cafe", "hotel", "resort", "mall",
  "supermarket", "market", "town-hall", "police", "fire-station", "church", "mosque", "pharmacy", "museum", "heritage", "airport", "seaport", "bus-terminal"];

/**
 * The home page map: places grouped into ~9 km cells (each with its main region), how many places
 * of each quick-search chip fall in every cell, and a sample of real places for the "live" pings.
 */
insightsRouter.get("/insights/heromap", handle(async (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=900");
  return memo("heromap", 60 * 60_000, async (): Promise<HeroMap> => {
    const cell = 0.08;
    const t = await getTaxonomy();
    const [cells, regions, pings] = await Promise.all([
      sql<{ ix: number; iy: number; n: number; region: string | null }[]>`
        SELECT floor(ST_X(geom) / ${cell})::int AS ix, floor(ST_Y(geom) / ${cell})::int AS iy, count(*)::int AS n,
               mode() WITHIN GROUP (ORDER BY region_code) AS region
          FROM pois WHERE status = 'active' GROUP BY 1, 2`,
      sql<{ code: string; name: string }[]>`SELECT code, name FROM regions ORDER BY code`,
      sql<{ name: string; kind: string; city: string | null; lon: number; lat: number; color: string; icon: string }[]>`
        SELECT p.name, sc.name AS kind, c.name AS city, ST_X(p.geom) AS lon, ST_Y(p.geom) AS lat, k.color, k.icon
          FROM pois p TABLESAMPLE SYSTEM (3)
          JOIN subcategories sc ON sc.id = p.subcategory_id
          JOIN categories k ON k.id = p.category_id
          LEFT JOIN cities c ON c.code = p.city_code
         WHERE p.status = 'active' AND sc.slug = ANY(${PING_KINDS}) AND p.city_code IS NOT NULL AND length(p.name) BETWEEN 4 AND 40
         LIMIT 600`,
    ]);
    const regionIndex = new Map(regions.map((r, i) => [r.code, i]));
    const index = new Map<string, number>();
    const regionTotals: number[] = regions.map(() => 0);
    const points: HeroMap["points"] = cells.map((c, i) => {
      index.set(`${c.ix}:${c.iy}`, i);
      const ri = c.region ? (regionIndex.get(c.region) ?? -1) : -1;
      if (ri >= 0) regionTotals[ri] += c.n;
      return [Number(((c.ix + 0.5) * cell).toFixed(3)), Number(((c.iy + 0.5) * cell).toFixed(3)), c.n, ri];
    });

    const chips: HeroMap["chips"] = {};
    await Promise.all(HERO_CHIPS.map(async (chip) => {
      const subIds = t.categories.flatMap((c) => c.subcategories).filter((s) => chip.subs?.includes(s.slug)).map((s) => s.id);
      const catIds = t.categories.filter((c) => chip.cats?.includes(c.slug)).map((c) => c.id);
      const rows = await sql<{ ix: number; iy: number; n: number }[]>`
        SELECT floor(ST_X(geom) / ${cell})::int AS ix, floor(ST_Y(geom) / ${cell})::int AS iy, count(*)::int AS n
          FROM pois WHERE status = 'active' AND (subcategory_id = ANY(${subIds}::int[]) OR category_id = ANY(${catIds}::int[]))
         GROUP BY 1, 2`;
      const list: [number, number][] = [];
      let total = 0;
      for (const r of rows) {
        const i = index.get(`${r.ix}:${r.iy}`);
        if (i !== undefined) list.push([i, r.n]);
        total += r.n;
      }
      chips[chip.key] = { total, cells: list };
    }));

    // A varied sample: at most two places per town, in random order.
    const perTown = new Map<string, number>();
    const sample = pings
      .map((p) => ({ p, r: Math.random() }))
      .sort((a, b) => a.r - b.r)
      .map(({ p }) => p)
      .filter((p) => {
        const n = perTown.get(p.city ?? "") ?? 0;
        perTown.set(p.city ?? "", n + 1);
        return n < 2;
      })
      .slice(0, 60);

    return {
      cell,
      points,
      max: cells.reduce((m, c) => Math.max(m, c.n), 0),
      regions: regions.map((r, i) => ({ code: r.code, name: r.name, count: regionTotals[i] })),
      chips,
      pings: sample.map((p) => ({
        name: p.name, kind: p.kind, place: friendlyPlaceName(p.city), lon: Number(p.lon.toFixed(5)), lat: Number(p.lat.toFixed(5)), color: p.color, icon: p.icon,
      })),
    };
  });
}));
