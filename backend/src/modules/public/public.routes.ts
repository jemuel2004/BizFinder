import { Router } from "express";
import type { Meta, SiteBranding, Suggestion } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { onEvent } from "@/lib/events";
import { mediaUrl } from "@/lib/media";
import { queryTerms } from "@/lib/pois";
import { getPublicSettings, getSystemValue } from "@/lib/settings";
import { getTaxonomy } from "@/lib/taxonomy";
import { handle, queryRecord } from "@/utils/http";

export const publicRouter = Router();

let metaCache: { at: number; value: Meta } | null = null;
for (const e of ["pois_changed", "stats_refreshed", "settings_changed", "taxonomy_changed"] as const) onEvent(e, () => (metaCache = null));

/** Everything the public site needs on every page: settings, taxonomy with counts, regions and totals. */
export async function buildMeta(): Promise<Meta> {
  if (metaCache && Date.now() - metaCache.at < 60_000) return metaCache.value;
  const [settings, t, subCounts, catCounts, regions, totals, sources, refreshed] = await Promise.all([
    getPublicSettings(),
    getTaxonomy(),
    sql<{ subcategory_id: number; n: number }[]>`SELECT subcategory_id, count(*)::int AS n FROM pois WHERE status = 'active' GROUP BY 1`,
    sql<{ category_id: number; n: number }[]>`SELECT category_id, sum(total)::int AS n FROM stats_city_category GROUP BY 1`,
    sql<{ code: string; name: string; short_name: string | null; n: number }[]>`
      SELECT r.code, r.name, r.short_name, coalesce(s.n, 0)::int AS n FROM regions r
        LEFT JOIN (SELECT region_code, sum(total)::int AS n FROM stats_city_category GROUP BY 1) s ON s.region_code = r.code
       ORDER BY r.code`,
    sql<{ pois: number; cities: number; covered: number; provinces: number; regions: number; sources: number }[]>`
      SELECT (SELECT coalesce(sum(total), 0) FROM stats_city_category)::int AS pois, (SELECT count(*) FROM cities)::int AS cities,
             (SELECT count(DISTINCT city_code) FROM stats_city_category WHERE city_code <> '')::int AS covered,
             (SELECT count(*) FROM provinces)::int AS provinces, (SELECT count(*) FROM regions)::int AS regions,
             (SELECT count(DISTINCT source_id) FROM pois WHERE status = 'active')::int AS sources`,
    sql<{ name: string; attribution: string | null; license: string | null; url: string | null }[]>`
      SELECT s.name, s.attribution, s.license, s.homepage_url AS url FROM data_sources s
       WHERE EXISTS (SELECT 1 FROM pois p WHERE p.source_id = s.id AND p.status = 'active') ORDER BY s.id`,
    getSystemValue<string>("stats.refreshedAt"),
  ]);
  const logo = await getSystemValue<{ id: string }>("branding.logo");
  const subMap = new Map(subCounts.map((r) => [r.subcategory_id, r.n]));
  const catMap = new Map(catCounts.map((r) => [r.category_id, r.n]));
  const [last] = await sql<{ at: Date | null }[]>`SELECT max(finished_at) AS at FROM import_batches WHERE status IN ('completed', 'completed_with_errors')`;
  const value: Meta = {
    settings,
    categories: t.categories
      .filter((c) => c.isActive)
      .map((c) => ({
        ...c,
        count: catMap.get(c.id) ?? 0,
        subcategories: c.subcategories.filter((s) => s.isActive).map((s) => ({ ...s, count: subMap.get(s.id) ?? 0, synonyms: undefined })),
      })),
    regions: regions.map((r) => ({ code: r.code, name: r.name, shortName: r.short_name, count: r.n })),
    totals: { pois: totals[0].pois, cities: totals[0].cities, citiesCovered: totals[0].covered, provinces: totals[0].provinces, regions: totals[0].regions, sources: totals[0].sources },
    lastUpdated: last?.at?.toISOString() ?? refreshed?.value ?? null,
    sources,
    geographyLoaded: totals[0].cities > 0,
    branding: { logoUrl: mediaUrl(logo?.value.id), logoThumbUrl: mediaUrl(logo?.value.id, "thumb") },
  };
  metaCache = { at: Date.now(), value };
  return value;
}

publicRouter.get("/meta", handle(async (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=30");
  return buildMeta();
}));

/** The site's name, tagline, announcement and logo, always current: open pages refetch it when settings change. */
publicRouter.get("/meta/brand", handle(async (_req, res): Promise<SiteBranding> => {
  res.setHeader("Cache-Control", "no-store");
  const [s, logo] = await Promise.all([getPublicSettings(), getSystemValue<{ id: string }>("branding.logo")]);
  return {
    siteName: s["site.name"],
    tagline: s["site.tagline"],
    announcement: s["site.announcement"],
    logoUrl: mediaUrl(logo?.value.id),
    logoThumbUrl: mediaUrl(logo?.value.id, "thumb"),
  };
}));

/** Typeahead for the search box: places, categories and areas. */
publicRouter.get("/search/suggest", handle(async (req) => {
  const q = queryRecord(req).q?.trim() ?? "";
  if (q.length < 2) return { items: [] as Suggestion[] };
  const t = queryTerms(q);
  if (!t.words.length) return { items: [] };
  const like = `${t.norm}%`;
  const [pois, areas, tax] = await Promise.all([
    sql<{ id: string; slug: string; name: string; category_id: number | null; city: string | null; province: string | null }[]>`
      SELECT p.id, p.slug, p.name, p.category_id, c.name AS city, pv.name AS province
        FROM pois p LEFT JOIN cities c ON c.code = p.city_code LEFT JOIN provinces pv ON pv.code = p.province_code
       WHERE p.status = 'active' AND (p.name_norm LIKE ${like} OR p.search @@ to_tsquery('simple', ${t.tsquery}))
       ORDER BY (p.name_norm LIKE ${like}) DESC, similarity(p.name_norm, ${t.norm}) DESC, p.completeness DESC
       LIMIT 6`,
    sql<{ code: string; name: string; level: "region" | "province" | "city"; detail: string | null }[]>`
      SELECT * FROM (
        SELECT code, name, 'city' AS level, (SELECT name FROM provinces WHERE code = c.province_code) AS detail, similarity(norm_name(name), ${t.norm}) AS s
          FROM cities c WHERE norm_name(name) % ${t.norm} OR norm_name(name) LIKE ${"%" + t.norm + "%"}
        UNION ALL
        SELECT code, name, 'province', (SELECT short_name FROM regions WHERE code = p.region_code), similarity(norm_name(name), ${t.norm})
          FROM provinces p WHERE norm_name(name) % ${t.norm} OR norm_name(name) LIKE ${"%" + t.norm + "%"}
        UNION ALL
        SELECT code, name, 'region', short_name, similarity(norm_name(name), ${t.norm})
          FROM regions WHERE norm_name(name) % ${t.norm} OR norm_name(name || ' ' || coalesce(short_name, '')) LIKE ${"%" + t.norm + "%"}
      ) a ORDER BY s DESC LIMIT 4`,
    getTaxonomy(),
  ]);
  const subs: Suggestion[] = [];
  for (const c of tax.categories) {
    for (const s of c.subcategories) {
      const hay = [s.name, ...(s.synonyms ?? [])].map((x) => queryTerms(x).norm);
      if (hay.some((h) => h.startsWith(t.norm) || h.includes(` ${t.norm}`))) subs.push({ kind: "subcategory", id: s.id, categoryId: c.id, name: s.name, detail: c.name, color: c.color });
      if (subs.length >= 3) break;
    }
    if (subs.length >= 3) break;
  }
  const items: Suggestion[] = [
    ...subs,
    ...pois.map((p): Suggestion => ({
      kind: "poi", id: Number(p.id), slug: p.slug, name: p.name,
      detail: [p.city, p.province?.replace(/^NCR .*/, "Metro Manila")].filter(Boolean).join(", "),
      color: tax.byId.get(p.category_id ?? 0)?.color ?? null,
    })),
    ...areas.map((a): Suggestion => ({ kind: "area", code: a.code, level: a.level, name: a.name, detail: a.detail?.replace(/^NCR .*/, "Metro Manila") ?? "" })),
  ];
  return { items };
}));
