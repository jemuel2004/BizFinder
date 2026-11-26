import { PassThrough } from "node:stream";
import type { Response } from "express";
import { stringify } from "csv-stringify";
import ExcelJS from "exceljs";
import { sql } from "@/config/database";
import { provinceLabel, whereFor, type PoiFilters } from "@/lib/pois";
import { getSettings } from "@/lib/settings";
import { getTaxonomy } from "@/lib/taxonomy";

export type ExportFormat = "csv" | "xlsx" | "geojson";

type Row = {
  id: string; name: string; alt_name: string | null; category_id: number | null; sub_name: string | null; street: string | null;
  house_number: string | null; address_full: string | null; postcode: string | null; barangay: string | null; city: string | null;
  province: string | null; region: string | null; barangay_code: string | null; city_code: string | null; province_code: string | null;
  region_code: string | null; lat: number; lon: number; phone: string | null; email: string | null; website: string | null;
  opening_hours: string | null; verification: string; completeness: number; source_name: string | null; source_license: string | null;
  source_ref: string | null; source_url: string | null; source_updated_at: Date | null; updated_at: Date; tags: Record<string, string>;
};

const COLUMNS = [
  ["id", "BizFinder ID"], ["name", "Name"], ["alt_name", "Other name"], ["category", "Category"], ["subcategory", "Subcategory"],
  ["street", "Street"], ["house_number", "House number"], ["address_full", "Full address"], ["postcode", "ZIP code"],
  ["barangay", "Barangay"], ["city", "City / municipality"], ["province", "Province"], ["region", "Region"],
  ["barangay_psgc", "Barangay PSGC"], ["city_psgc", "City PSGC"], ["province_psgc", "Province PSGC"], ["region_psgc", "Region PSGC"],
  ["latitude", "Latitude"], ["longitude", "Longitude"], ["phone", "Phone"], ["email", "Email"], ["website", "Website"],
  ["opening_hours", "Opening hours"], ["verification", "Verification"], ["completeness", "Completeness (%)"],
  ["source", "Source"], ["license", "License"], ["source_ref", "Source record ID"], ["source_url", "Source link"],
  ["source_updated_at", "Updated in source"], ["updated_at", "Last updated in BizFinder"],
] as const;

/**
 * Streams records matching the filters as CSV, Excel or GeoJSON, reading the
 * database with a cursor so even very large exports use little memory. Every
 * file carries the source and license of each row plus the attribution text.
 */
export async function streamExport(res: Response, format: ExportFormat, f: PoiFilters, opts: { staff: boolean; limit: number; fileBase: string }) {
  const settings = await getSettings();
  const t = await getTaxonomy();
  const includeTags = opts.staff && settings["exports.includeTags"];
  const attribution = settings["exports.attribution"];
  const { where } = await whereFor(f, opts.staff);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${opts.fileBase}-${stamp}.${format}`;
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.setHeader("Cache-Control", "no-store");

  const cursor = sql<Row[]>`
    SELECT p.id, p.name, p.alt_name, p.category_id, sc.name AS sub_name, p.street, p.house_number, p.address_full, p.postcode,
           b.name AS barangay, c.name AS city, pv.name AS province, r.name AS region, p.barangay_code, p.city_code, p.province_code,
           p.region_code, ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon, p.phone, p.email, p.website, p.opening_hours, p.verification,
           p.completeness, s.name AS source_name, s.license AS source_license, p.source_ref, p.source_url, p.source_updated_at,
           p.updated_at, ${includeTags ? sql`p.tags` : sql`'{}'::jsonb AS tags`}
      FROM pois p
      LEFT JOIN subcategories sc ON sc.id = p.subcategory_id
      LEFT JOIN barangays b ON b.code = p.barangay_code LEFT JOIN cities c ON c.code = p.city_code
      LEFT JOIN provinces pv ON pv.code = p.province_code LEFT JOIN regions r ON r.code = p.region_code
      LEFT JOIN data_sources s ON s.id = p.source_id
     WHERE ${where}
     ORDER BY p.region_code, p.city_code, p.name_norm
     LIMIT ${opts.limit}`.cursor(2000);

  const flat = (r: Row) => ({
    id: Number(r.id), name: r.name, alt_name: r.alt_name, category: t.byId.get(r.category_id ?? 0)?.name ?? null, subcategory: r.sub_name,
    street: r.street, house_number: r.house_number, address_full: r.address_full, postcode: r.postcode, barangay: r.barangay, city: r.city,
    province: provinceLabel(r.province) === "Metro Manila" ? r.province!.replace(/^NCR /, "Metro Manila – ") : r.province, region: r.region,
    barangay_psgc: r.barangay_code, city_psgc: r.city_code, province_psgc: r.province_code, region_psgc: r.region_code,
    latitude: Math.round(r.lat * 1e7) / 1e7, longitude: Math.round(r.lon * 1e7) / 1e7, phone: r.phone, email: r.email, website: r.website,
    opening_hours: r.opening_hours, verification: r.verification, completeness: r.completeness, source: r.source_name, license: r.source_license,
    source_ref: r.source_ref, source_url: r.source_url, source_updated_at: r.source_updated_at?.toISOString() ?? null,
    updated_at: r.updated_at.toISOString(), ...(includeTags ? { attributes: JSON.stringify(r.tags) } : {}),
  });

  let count = 0;
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    const csv = stringify({ header: true, bom: true, columns: [...COLUMNS.map(([key, header]) => ({ key, header })), ...(includeTags ? [{ key: "attributes", header: "Original attributes" }] : [])] });
    csv.pipe(res);
    for await (const rows of cursor) for (const r of rows) {
      if (!csv.write(flat(r))) await new Promise((ok) => csv.once("drain", ok));
      count++;
    }
    csv.write({ id: null, name: `# ${attribution}` });
    csv.end();
  } else if (format === "geojson") {
    res.setHeader("Content-Type", "application/geo+json; charset=utf-8");
    res.write(`{"type":"FeatureCollection","name":${JSON.stringify(opts.fileBase)},"attribution":${JSON.stringify(attribution)},"features":[\n`);
    for await (const rows of cursor) {
      let chunk = "";
      for (const r of rows) {
        const { latitude, longitude, ...props } = flat(r);
        chunk += `${count++ ? ",\n" : ""}${JSON.stringify({ type: "Feature", geometry: { type: "Point", coordinates: [longitude, latitude] }, properties: props })}`;
      }
      if (!res.write(chunk)) await new Promise((ok) => res.once("drain", ok));
    }
    res.end("\n]}\n");
  } else {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const pass = new PassThrough();
    pass.pipe(res);
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: pass, useStyles: true });
    const ws = wb.addWorksheet("Places", { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = [...COLUMNS.map(([key, header]) => ({ key, header, width: Math.max(12, header.length + 2) })), ...(includeTags ? [{ key: "attributes", header: "Original attributes", width: 40 }] : [])];
    ws.getRow(1).font = { bold: true };
    for await (const rows of cursor) for (const r of rows) {
      ws.addRow(flat(r)).commit();
      count++;
    }
    ws.commit();
    const about = wb.addWorksheet("About");
    about.addRow(["BizFinder export", stamp]).commit();
    about.addRow(["Records", count]).commit();
    about.addRow(["Attribution", attribution]).commit();
    about.commit();
    await wb.commit();
  }
  return count;
}
