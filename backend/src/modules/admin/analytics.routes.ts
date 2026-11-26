import { Router, type Response } from "express";
import { stringify } from "csv-stringify";
import ExcelJS from "exceljs";
import { COVERAGE_CAVEAT } from "@bizfinder/shared/constants";
import type { ReportTable } from "@bizfinder/shared/types";
import { sql, type Fragment } from "@/config/database";
import { permit } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { areaLevel } from "@/lib/geo";
import { provinceLabel } from "@/lib/pois";
import { getSettings } from "@/lib/settings";
import { areaStats } from "@/lib/stats";
import { getTaxonomy } from "@/lib/taxonomy";
import { handle, int, intList, notFound, psgc, queryRecord } from "@/utils/http";

export const analyticsRouter = Router();
const canView = permit("analytics.view");

analyticsRouter.get("/analytics/distribution", canView, handle(async (req) => {
  const q = queryRecord(req);
  const level = (["region", "province", "city"] as const).find((l) => l === q.level) ?? "region";
  return { level, items: await areaStats(level, { parent: psgc(q.parent), categories: intList(q.cat) }) };
}));

/** Side-by-side category counts for up to 8 areas of any level. */
analyticsRouter.get("/analytics/compare", canView, handle(async (req) => {
  const q = queryRecord(req);
  const codes = (q.areas ?? "").split(",").map((c) => psgc(c)).filter(Boolean).slice(0, 8) as string[];
  const t = await getTaxonomy();
  const areas = [];
  for (const code of codes) {
    const level = await areaLevel(code);
    if (!level || level === "barangay") continue;
    const table = { region: sql`regions`, province: sql`provinces`, city: sql`cities` }[level];
    const col = { region: sql`region_code`, province: sql`province_code`, city: sql`city_code` }[level];
    const [a] = await sql<{ name: string; area_km2: number | null; population: number | null }[]>`SELECT name, area_km2::float8, population::float8 FROM ${table} WHERE code = ${code}`;
    const rows = await sql<{ category_id: number; n: number }[]>`SELECT category_id, sum(total)::int AS n FROM stats_city_category WHERE ${col} = ${code} GROUP BY 1`;
    const total = rows.reduce((s, r) => s + r.n, 0);
    areas.push({ code, level, name: level === "province" ? a.name.replace(/^NCR /, "Metro Manila – ") : a.name, total, areaKm2: a.area_km2, population: a.population, byCategory: Object.fromEntries(rows.map((r) => [r.category_id, r.n])) });
  }
  return { areas, categories: t.categories.filter((c) => c.isActive).map((c) => ({ id: c.id, name: c.name, short: c.short, color: c.color })) };
}));

analyticsRouter.get("/analytics/timeline", canView, handle(async (req) => {
  const months = int(queryRecord(req).months, 12, 1, 60);
  const rows = await sql<{ month: string; source: string; n: number }[]>`
    SELECT to_char(date_trunc('month', p.created_at AT TIME ZONE 'Asia/Manila'), 'YYYY-MM') AS month, coalesce(s.name, 'Unknown') AS source, count(*)::int AS n
      FROM pois p LEFT JOIN data_sources s ON s.id = p.source_id
     WHERE p.created_at > now() - make_interval(months => ${months}) GROUP BY 1, 2 ORDER BY 1`;
  return { items: rows };
}));

// --- Statistical reports -------------------------------------------------------------

export const REPORT_TYPES = {
  "category-distribution": "Records by category",
  "regional-summary": "Regional summary",
  "provincial-summary": "Provincial summary",
  "top-municipalities": "Cities and municipalities with the most records",
  "category-comparison": "Category comparison across areas",
  "data-quality": "Data completeness and quality",
  coverage: "Geographic coverage",
  imports: "Dataset imports",
} as const;
type ReportType = keyof typeof REPORT_TYPES;

type Filters = { area: string | null; areaLevel: string | null; cats: number[]; from: string | null; to: string | null; limit: number };

function poiWhere(f: Filters): Fragment {
  const col = f.areaLevel ? { region: sql`p.region_code`, province: sql`p.province_code`, city: sql`p.city_code`, barangay: sql`p.barangay_code` }[f.areaLevel as "region"] : null;
  return sql`p.status = 'active'
    ${col && f.area ? sql`AND ${col} = ${f.area}` : sql``}
    ${f.cats.length ? sql`AND p.category_id = ANY(${f.cats})` : sql``}
    ${f.from ? sql`AND p.created_at >= ${f.from}::date` : sql``}
    ${f.to ? sql`AND p.created_at < ${f.to}::date + 1` : sql``}`;
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

async function buildReport(type: ReportType, f: Filters): Promise<ReportTable> {
  const t = await getTaxonomy();
  const where = poiWhere(f);
  const base = { title: REPORT_TYPES[type], generatedAt: new Date().toISOString(), filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, String(v)])) };

  if (type === "category-distribution") {
    const rows = await sql<{ id: number; total: number; verified: number; contact: number; avg: number | null }[]>`
      SELECT p.category_id AS id, count(*)::int AS total, count(*) FILTER (WHERE p.verification = 'verified')::int AS verified,
             count(*) FILTER (WHERE p.phone IS NOT NULL OR p.website IS NOT NULL OR p.email IS NOT NULL)::int AS contact, round(avg(p.completeness))::int AS avg
        FROM pois p WHERE ${where} GROUP BY 1`;
    const total = rows.reduce((s, r) => s + r.total, 0);
    return {
      ...base, description: "How the records are spread across categories.",
      columns: [{ key: "category", label: "Category" }, { key: "records", label: "Records", numeric: true }, { key: "share", label: "Share", percent: true }, { key: "verified", label: "Verified", numeric: true }, { key: "contact", label: "With contact details", numeric: true }, { key: "completeness", label: "Avg. completeness (%)", numeric: true }],
      rows: t.categories.map((c) => {
        const r = rows.find((x) => x.id === c.id);
        return { category: c.name, records: r?.total ?? 0, share: pct(r?.total ?? 0, total), verified: r?.verified ?? 0, contact: r?.contact ?? 0, completeness: r?.avg ?? null, color: c.color };
      }).sort((a, b) => b.records - a.records),
      chart: { labelKey: "category", valueKey: "records", colorKey: "color" },
    };
  }

  if (type === "regional-summary" || type === "provincial-summary") {
    const level = type === "regional-summary" ? "region" : "province";
    const table = level === "region" ? sql`regions` : sql`provinces`;
    const col = level === "region" ? sql`p.region_code` : sql`p.province_code`;
    const parent = level === "province" && f.areaLevel === "region" && f.area ? sql`AND a.region_code = ${f.area}` : sql``;
    const rows = await sql<{ code: string; name: string; area_km2: number | null; population: number | null; total: number; verified: number; avg: number | null }[]>`
      SELECT a.code, a.name, a.area_km2::float8, a.population::float8, coalesce(x.total, 0)::int AS total, coalesce(x.verified, 0)::int AS verified, x.avg
        FROM ${table} a
        LEFT JOIN (SELECT ${col} AS code, count(*) AS total, count(*) FILTER (WHERE p.verification = 'verified') AS verified, round(avg(p.completeness))::int AS avg
                     FROM pois p WHERE ${poiWhere({ ...f, area: level === "province" && f.areaLevel === "region" ? null : f.area })} GROUP BY 1) x ON x.code = a.code
       WHERE TRUE ${parent} ORDER BY total DESC`;
    const total = rows.reduce((s, r) => s + r.total, 0);
    return {
      ...base, description: `Records per ${level}, with density per 100 km² and per 10,000 residents where population is known.`,
      columns: [{ key: "area", label: level === "region" ? "Region" : "Province" }, { key: "records", label: "Records", numeric: true }, { key: "share", label: "Share", percent: true }, { key: "density", label: "Per 100 km²", numeric: true }, { key: "per10k", label: "Per 10,000 residents", numeric: true }, { key: "verified", label: "Verified (%)", numeric: true }, { key: "completeness", label: "Avg. completeness (%)", numeric: true }],
      rows: rows.map((r) => ({
        area: level === "province" ? r.name.replace(/^NCR /, "Metro Manila – ") : r.name, records: r.total, share: pct(r.total, total),
        density: r.area_km2 ? Math.round((r.total / r.area_km2) * 10000) / 100 : null, per10k: r.population ? Math.round((r.total / r.population) * 1_000_000) / 100 : null,
        verified: pct(r.verified, r.total), completeness: r.avg,
      })),
      chart: { labelKey: "area", valueKey: "records" },
    };
  }

  if (type === "top-municipalities") {
    const rows = await sql<{ name: string; province: string; total: number; area_km2: number | null; kind: string | null }[]>`
      SELECT c.name, pv.name AS province, c.kind, c.area_km2::float8, count(*)::int AS total
        FROM pois p JOIN cities c ON c.code = p.city_code JOIN provinces pv ON pv.code = c.province_code
       WHERE ${where} GROUP BY c.code, c.name, pv.name, c.kind, c.area_km2 ORDER BY total DESC LIMIT ${f.limit}`;
    return {
      ...base, description: `The ${f.limit} cities and municipalities with the most records for the chosen filters.`,
      columns: [{ key: "rank", label: "#", numeric: true }, { key: "city", label: "City / municipality" }, { key: "province", label: "Province" }, { key: "kind", label: "Type" }, { key: "records", label: "Records", numeric: true }, { key: "density", label: "Per 100 km²", numeric: true }],
      rows: rows.map((r, i) => ({ rank: i + 1, city: r.name, province: provinceLabel(r.province), kind: r.kind, records: r.total, density: r.area_km2 ? Math.round((r.total / r.area_km2) * 10000) / 100 : null })),
      chart: { labelKey: "city", valueKey: "records" },
    };
  }

  if (type === "category-comparison") {
    const cats = (f.cats.length ? f.cats : t.categories.filter((c) => c.isActive).map((c) => c.id)).slice(0, 16);
    const byRegion = !(f.areaLevel === "region" && f.area);
    const table = byRegion ? sql`regions` : sql`provinces`;
    const col = byRegion ? sql`p.region_code` : sql`p.province_code`;
    const rows = await sql<{ code: string; name: string; category_id: number; n: number }[]>`
      SELECT a.code, a.name, p.category_id, count(*)::int AS n
        FROM ${table} a JOIN pois p ON ${col} = a.code
       WHERE ${poiWhere({ ...f, cats })} ${byRegion ? sql`` : sql`AND a.region_code = ${f.area}`}
       GROUP BY 1, 2, 3`;
    const areas = [...new Map(rows.map((r) => [r.code, r.name])).entries()];
    const columns: ReportTable["columns"] = [{ key: "area", label: byRegion ? "Region" : "Province" }, ...cats.map((id) => ({ key: `c${id}`, label: t.byId.get(id)?.short ?? String(id), numeric: true })), { key: "total", label: "Total", numeric: true }];
    return {
      ...base, description: "Records per category in each area, to compare their mix of establishments.",
      columns,
      rows: areas.map(([code, name]) => {
        const row: Record<string, string | number> = { area: name.replace(/^NCR /, "Metro Manila – ") };
        let total = 0;
        for (const id of cats) {
          const n = rows.find((r) => r.code === code && r.category_id === id)?.n ?? 0;
          row[`c${id}`] = n;
          total += n;
        }
        row.total = total;
        return row;
      }).sort((a, b) => Number(b.total) - Number(a.total)),
    };
  }

  if (type === "data-quality") {
    const s = await getSettings();
    const rows = await sql<{ id: number; total: number; avg: number; phone: number; website: number; hours: number; address: number; incomplete: number; dupes: number }[]>`
      SELECT p.category_id AS id, count(*)::int AS total, round(avg(p.completeness))::int AS avg,
             count(*) FILTER (WHERE p.phone IS NOT NULL)::int AS phone, count(*) FILTER (WHERE p.website IS NOT NULL)::int AS website,
             count(*) FILTER (WHERE p.opening_hours IS NOT NULL)::int AS hours, count(*) FILTER (WHERE coalesce(p.street, p.address_full) IS NOT NULL)::int AS address,
             count(*) FILTER (WHERE p.completeness < ${s["quality.incompleteBelow"]})::int AS incomplete,
             count(*) FILTER (WHERE 'possible_duplicate' = ANY(p.issues))::int AS dupes
        FROM pois p WHERE ${where} GROUP BY 1`;
    return {
      ...base, description: `Completeness and quality by category. Records under ${s["quality.incompleteBelow"]}% completeness count as incomplete.`,
      columns: [{ key: "category", label: "Category" }, { key: "records", label: "Records", numeric: true }, { key: "completeness", label: "Avg. completeness (%)", numeric: true }, { key: "phone", label: "Phone (%)", numeric: true }, { key: "website", label: "Website (%)", numeric: true }, { key: "hours", label: "Hours (%)", numeric: true }, { key: "address", label: "Street address (%)", numeric: true }, { key: "incomplete", label: "Incomplete", numeric: true }, { key: "duplicates", label: "Possible duplicates", numeric: true }],
      rows: rows.map((r) => ({ category: t.byId.get(r.id)?.name ?? "Unclassified", records: r.total, completeness: r.avg, phone: pct(r.phone, r.total), website: pct(r.website, r.total), hours: pct(r.hours, r.total), address: pct(r.address, r.total), incomplete: r.incomplete, duplicates: r.dupes })).sort((a, b) => b.records - a.records),
      chart: { labelKey: "category", valueKey: "completeness" },
    };
  }

  if (type === "coverage") {
    const parent = f.areaLevel === "region" || f.areaLevel === "province" ? f.area : null;
    const items = await areaStats("city", { parent, categories: f.cats });
    const counts = { none: 0, limited: 0, typical: 0, high: 0 };
    for (const i of items) counts[i.coverage]++;
    return {
      ...base, description: `${COVERAGE_CAVEAT} ${counts.none} areas have no records and ${counts.limited} have limited coverage, compared with the median area.`,
      columns: [{ key: "city", label: "City / municipality" }, { key: "province", label: "Province" }, { key: "records", label: "Records", numeric: true }, { key: "density", label: "Per 100 km²", numeric: true }, { key: "coverage", label: "Coverage" }],
      rows: items.filter((i) => i.coverage === "none" || i.coverage === "limited").sort((a, b) => (a.density ?? 0) - (b.density ?? 0)).slice(0, f.limit * 10)
        .map((i) => ({ city: i.name, province: i.parentName, records: i.count, density: i.density, coverage: i.coverage === "none" ? "No records" : "Limited" })),
    };
  }

  // imports
  const rows = await sql<{ id: number; label: string; source: string | null; status: string; finished_at: Date | null; totals: Record<string, number>; files: number }[]>`
    SELECT b.id, b.label, s.name AS source, b.status, b.finished_at, b.totals,
           (SELECT count(*) FROM import_jobs j WHERE j.batch_id = b.id AND j.status <> 'expanded')::int AS files
      FROM import_batches b LEFT JOIN data_sources s ON s.id = b.source_id
     WHERE TRUE ${f.from ? sql`AND b.created_at >= ${f.from}::date` : sql``} ${f.to ? sql`AND b.created_at < ${f.to}::date + 1` : sql``}
     ORDER BY b.id DESC LIMIT 500`;
  return {
    ...base, description: "Every dataset import with its results.",
    columns: [{ key: "id", label: "#", numeric: true }, { key: "label", label: "Import" }, { key: "source", label: "Source" }, { key: "status", label: "Status" }, { key: "files", label: "Files", numeric: true }, { key: "inserted", label: "New", numeric: true }, { key: "updated", label: "Updated", numeric: true }, { key: "unchanged", label: "Unchanged", numeric: true }, { key: "duplicates", label: "Duplicates", numeric: true }, { key: "rejected", label: "Rejected", numeric: true }, { key: "finished", label: "Finished" }],
    rows: rows.map((r) => ({ id: r.id, label: r.label, source: r.source, status: r.status.replace(/_/g, " "), files: r.files, inserted: r.totals.inserted ?? 0, updated: r.totals.updated ?? 0, unchanged: r.totals.unchanged ?? 0, duplicates: r.totals.duplicates ?? 0, rejected: r.totals.rejected ?? 0, finished: r.finished_at?.toISOString().slice(0, 16).replace("T", " ") ?? "" })),
  };
}

async function sendTable(res: Response, table: ReportTable, format: "csv" | "xlsx", name: string) {
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Disposition", `attachment; filename="bizfinder-${name}-${stamp}.${format}"`);
  const attribution = (await getSettings())["exports.attribution"];
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    const csv = stringify({ header: true, bom: true, columns: table.columns.map((c) => ({ key: c.key, header: c.label })) });
    csv.pipe(res);
    for (const r of table.rows) csv.write(r);
    csv.write({ [table.columns[0].key]: `# ${table.title} · generated ${stamp} · ${attribution}` });
    csv.end();
    return;
  }
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Report", { views: [{ state: "frozen", ySplit: 3 }] });
  ws.addRow([table.title]).font = { bold: true, size: 14 };
  ws.addRow([table.description]);
  ws.addRow(table.columns.map((c) => c.label)).font = { bold: true };
  for (const r of table.rows) ws.addRow(table.columns.map((c) => r[c.key] ?? null));
  ws.addRow([]);
  ws.addRow([`Generated ${stamp}. ${attribution}`]);
  ws.columns.forEach((col, i) => (col.width = Math.max(12, table.columns[i]?.label.length ?? 10) + 4));
  await wb.xlsx.write(res);
  res.end();
}

analyticsRouter.get("/reports", canView, handle(async () => ({ items: Object.entries(REPORT_TYPES).map(([key, title]) => ({ key, title })) })));

analyticsRouter.get("/reports/:type", canView, handle(async (req, res) => {
  const type = String(req.params.type) as ReportType;
  if (!(type in REPORT_TYPES)) throw notFound("Unknown report.");
  const q = queryRecord(req);
  const area = psgc(q.area);
  const filters: Filters = {
    area, areaLevel: area ? await areaLevel(area) : null, cats: intList(q.cat),
    from: /^\d{4}-\d{2}-\d{2}$/.test(q.from ?? "") ? q.from : null, to: /^\d{4}-\d{2}-\d{2}$/.test(q.to ?? "") ? q.to : null,
    limit: int(q.limit, 25, 5, 200),
  };
  const table = await buildReport(type, filters);
  if (q.format === "csv" || q.format === "xlsx") {
    await audit("report.downloaded", { type: "report", id: type }, `Downloaded the “${table.title}” report (${q.format.toUpperCase()})`, filters as never);
    await sendTable(res, table, q.format, type);
    return undefined;
  }
  return table;
}));
