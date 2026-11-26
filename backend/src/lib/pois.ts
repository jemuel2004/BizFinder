import type { PoiStatus, SortKey, Verification } from "@bizfinder/shared/constants";
import type { AreaRef, Paged, PoiDetail, PoiSummary } from "@bizfinder/shared/types";
import { sql, type Fragment } from "@/config/database";
import { mediaUrl } from "@/lib/media";
import { getSettings } from "@/lib/settings";
import { categoryRef, getTaxonomy } from "@/lib/taxonomy";
import { int, intList, num, psgc } from "@/utils/http";

/** Filters shared by search, the map, exports and reports. */
export type PoiFilters = {
  q: string | null;
  categories: number[];
  subcategories: number[];
  region: string | null;
  province: string | null;
  city: string | null;
  barangay: string | null;
  has: ("phone" | "website" | "hours" | "email" | "address")[];
  verifiedOnly: boolean;
  near: { lat: number; lon: number; radiusM: number | null } | null;
  bbox: [number, number, number, number] | null;
  // Staff only
  statuses: PoiStatus[];
  verification: Verification[];
  issue: string | null;
  source: number | null;
  incomplete: boolean;
  createdFrom: string | null;
  createdTo: string | null;
  ids: number[];
};

const HAS = new Set(["phone", "website", "hours", "email", "address"]);
const STATUSES = new Set(["active", "hidden", "archived", "merged"]);
const VERIFS = new Set(["unverified", "verified", "needs_review", "flagged"]);
const date = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export function readFilters(q: Record<string, string>, staff = false): PoiFilters {
  const lat = num(q.lat);
  const lon = num(q.lon);
  const bbox = (q.bbox ?? "").split(",").map(Number);
  return {
    q: q.q?.trim().slice(0, 120) || null,
    categories: intList(q.cat ?? q.category),
    subcategories: intList(q.sub ?? q.subcategory),
    region: psgc(q.region),
    province: psgc(q.province),
    city: psgc(q.city),
    barangay: psgc(q.barangay),
    has: (q.has ?? "").split(",").filter((h) => HAS.has(h)) as PoiFilters["has"],
    verifiedOnly: q.verified === "1" || q.verified === "true",
    near: lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, radiusM: q.radius ? int(q.radius, 2000, 50, 200_000) : null } : null,
    bbox: bbox.length === 4 && bbox.every(Number.isFinite) ? (bbox as [number, number, number, number]) : null,
    statuses: staff ? ((q.status ?? "").split(",").filter((s) => STATUSES.has(s)) as PoiStatus[]) : [],
    verification: staff || q.verification ? ((q.verification ?? "").split(",").filter((s) => VERIFS.has(s)) as Verification[]) : [],
    issue: staff && q.issue && /^[a-z_]+$/.test(q.issue) ? q.issue : null,
    source: staff ? int(q.source, 0) || null : null,
    incomplete: staff && q.incomplete === "1",
    createdFrom: date(q.from),
    createdTo: date(q.to),
    ids: staff ? intList(q.ids) : [],
  };
}

/** Lowercase, accent-free words for the text query (same rules as norm_name in the database: apostrophes join, "Luke's" → "lukes"). */
export function queryTerms(q: string) {
  const norm = q.replace(/['’‘ʼ`´]/g, "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const words = norm.split(" ").filter(Boolean).slice(0, 8);
  return { norm, words, tsquery: words.map((w) => `${w}:*`).join(" & ") };
}

export const pointSql = (lat: number, lon: number) => sql`ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

/**
 * WHERE clause (starting with TRUE) for a `pois p` alias. Visitors only ever see listed records.
 * Returned inside an object: a postgres.js fragment is thenable, and returning one from an
 * async function would run it as a query.
 */
export async function whereFor(f: PoiFilters, staff: boolean): Promise<{ where: Fragment }> {
  const parts: Fragment[] = [];
  if (staff) {
    parts.push(f.statuses.length ? sql`AND p.status = ANY(${f.statuses})` : sql`AND p.status <> 'merged'`);
    if (f.issue) parts.push(sql`AND ${f.issue} = ANY(p.issues)`);
    if (f.source) parts.push(sql`AND p.source_id = ${f.source}`);
    if (f.incomplete) parts.push(sql`AND p.completeness < ${(await getSettings())["quality.incompleteBelow"]}`);
    if (f.ids.length) parts.push(sql`AND p.id = ANY(${f.ids})`);
  } else {
    const s = await getSettings();
    parts.push(sql`AND p.status = 'active'`);
    if (!s["directory.showUnverified"]) parts.push(sql`AND p.verification = 'verified'`);
    if (s["directory.minCompleteness"] > 0) parts.push(sql`AND p.completeness >= ${s["directory.minCompleteness"]}`);
  }
  if (f.verification.length) parts.push(sql`AND p.verification = ANY(${f.verification})`);
  if (f.verifiedOnly) parts.push(sql`AND p.verification = 'verified'`);
  if (f.categories.length) parts.push(sql`AND p.category_id = ANY(${f.categories})`);
  if (f.subcategories.length) parts.push(sql`AND p.subcategory_id = ANY(${f.subcategories})`);
  if (f.barangay) parts.push(sql`AND p.barangay_code = ${f.barangay}`);
  else if (f.city) parts.push(sql`AND p.city_code = ${f.city}`);
  else if (f.province) parts.push(sql`AND p.province_code = ${f.province}`);
  else if (f.region) parts.push(sql`AND p.region_code = ${f.region}`);
  for (const h of f.has) {
    if (h === "phone") parts.push(sql`AND p.phone IS NOT NULL`);
    if (h === "website") parts.push(sql`AND p.website IS NOT NULL`);
    if (h === "email") parts.push(sql`AND p.email IS NOT NULL`);
    if (h === "hours") parts.push(sql`AND p.opening_hours IS NOT NULL`);
    if (h === "address") parts.push(sql`AND coalesce(p.street, p.address_full) IS NOT NULL`);
  }
  if (f.createdFrom) parts.push(sql`AND p.created_at >= ${f.createdFrom}::date`);
  if (f.createdTo) parts.push(sql`AND p.created_at < ${f.createdTo}::date + 1`);
  if (f.bbox) parts.push(sql`AND p.geom && ST_MakeEnvelope(${f.bbox[0]}, ${f.bbox[1]}, ${f.bbox[2]}, ${f.bbox[3]}, 4326)`);
  if (f.near?.radiusM) {
    const pt = pointSql(f.near.lat, f.near.lon);
    parts.push(sql`AND ST_DWithin(p.geom, ${pt}, ${f.near.radiusM / 103_000}) AND ST_DWithin(p.geom::geography, ${pt}::geography, ${f.near.radiusM})`);
  }
  if (f.q) {
    const t = queryTerms(f.q);
    if (t.words.length) {
      parts.push(
        t.norm.length >= 4
          ? sql`AND (p.search @@ to_tsquery('simple', ${t.tsquery}) OR p.name_norm % ${t.norm})`
          : sql`AND p.search @@ to_tsquery('simple', ${t.tsquery})`,
      );
    }
  }
  return { where: sql`TRUE ${parts}` };
}

export const SUMMARY_COLUMNS = sql`
  p.id, p.slug, p.name, p.category_id, p.subcategory_id, sc.name AS sub_name, p.street, p.house_number, p.address_full,
  b.name AS barangay_name, c.name AS city_name, pv.name AS province_name, ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon,
  p.verification, p.completeness, p.phone, p.website, p.opening_hours, p.updated_at`;

export const SUMMARY_JOINS = sql`
  LEFT JOIN subcategories sc ON sc.id = p.subcategory_id
  LEFT JOIN barangays b ON b.code = p.barangay_code
  LEFT JOIN cities c ON c.code = p.city_code
  LEFT JOIN provinces pv ON pv.code = p.province_code`;

export type SummaryRow = {
  id: string | number; slug: string; name: string; category_id: number | null; subcategory_id: number | null; sub_name: string | null;
  street: string | null; house_number: string | null; address_full: string | null; barangay_name: string | null; city_name: string | null;
  province_name: string | null; lat: number; lon: number; verification: Verification; completeness: number; phone: string | null;
  website: string | null; opening_hours: string | null; updated_at: Date; distance_m?: number | null;
};

/** "NCR 2nd District (Makati)" reads as "Metro Manila" to visitors. */
export const provinceLabel = (name: string | null) => (name && /^NCR\b/.test(name) ? "Metro Manila" : name);

export function addressLine(r: { house_number: string | null; street: string | null; address_full: string | null; barangay_name: string | null }) {
  const street = [r.house_number, r.street].filter(Boolean).join(" ");
  const base = street || r.address_full || "";
  if (r.barangay_name && !base.toLowerCase().includes(r.barangay_name.toLowerCase())) {
    const brgy = /^(brgy|barangay|poblacion)/i.test(r.barangay_name) ? r.barangay_name : `Brgy. ${r.barangay_name}`;
    return base ? `${base}, ${brgy}` : brgy;
  }
  return base;
}

export async function toSummaries(rows: SummaryRow[]): Promise<PoiSummary[]> {
  const t = await getTaxonomy();
  return rows.map((r) => ({
    id: Number(r.id),
    slug: r.slug,
    name: r.name,
    category: categoryRef(t, r.category_id),
    subcategory: r.subcategory_id ? { id: r.subcategory_id, name: r.sub_name ?? "" } : null,
    address: addressLine(r),
    area: [r.city_name, provinceLabel(r.province_name)].filter(Boolean).join(", "),
    lat: r.lat,
    lon: r.lon,
    distanceM: r.distance_m === undefined || r.distance_m === null ? null : Math.round(r.distance_m),
    verification: r.verification,
    completeness: r.completeness,
    phone: r.phone,
    website: r.website,
    openingHours: r.opening_hours,
    updatedAt: r.updated_at.toISOString(),
  }));
}

const CAP = 10_000;

const singular = (w: string) => w.replace(/ies$/, "y").replace(/(ch|sh|x|ss)es$/, "$1").replace(/(?<![su])s$/, "");

/**
 * Subcategories and categories that the query names ("hospital", "banks", "pharmacy makati"). Places of that
 * type then rank above places that only carry the word in their name, such as a signpost called "Hospital".
 */
export async function queryIntent(words: string[]): Promise<{ subs: number[]; cats: number[] }> {
  const phrases = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= Math.min(words.length, i + 3); j++) {
      const p = words.slice(i, j);
      phrases.add(p.join(" "));
      phrases.add([...p.slice(0, -1), singular(p[p.length - 1])].join(" "));
    }
  }
  const named = (x: string) => phrases.has(queryTerms(x).norm);
  const tax = await getTaxonomy();
  const subs: number[] = [];
  const cats: number[] = [];
  for (const c of tax.categories) {
    if (!c.isActive) continue;
    if ([c.name, c.short, c.slug].some(named)) cats.push(c.id);
    for (const s of c.subcategories) if (s.isActive && [s.name, ...(s.synonyms ?? [])].some(named)) subs.push(s.id);
  }
  return { subs, cats };
}

/** Search with filters, sorting and pagination. Totals are capped at 10,000 to stay fast. */
export async function searchPois(f: PoiFilters, sort: SortKey, page: number, pageSize: number, staff = false): Promise<Paged<PoiSummary>> {
  const { where } = await whereFor(f, staff);
  const t = f.q ? queryTerms(f.q) : null;
  const pt = f.near ? pointSql(f.near.lat, f.near.lon) : null;
  const effective: SortKey = sort === "distance" && !pt ? "relevance" : sort;
  const intent = t?.words.length && effective === "relevance" ? await queryIntent(t.words) : { subs: [], cats: [] };
  const boosts: Fragment[] = [];
  if (intent.subs.length) boosts.push(sql`WHEN p.subcategory_id = ANY(${intent.subs}::int[]) THEN 6`);
  if (intent.cats.length) boosts.push(sql`WHEN p.category_id = ANY(${intent.cats}::int[]) THEN 4`);
  // Places matching every word (name, type or area) come before look-alike names found only by trigram similarity.
  const rank = t?.words.length
    ? sql`CASE WHEN p.search @@ to_tsquery('simple', ${t.tsquery}) THEN 4 ELSE 0 END
          + ts_rank_cd(p.search, to_tsquery('simple', ${t.tsquery}), 1) + similarity(p.name_norm, ${t.norm}) * 2
          + CASE WHEN p.name_norm = ${t.norm} THEN 3 WHEN p.name_norm LIKE ${t.norm + "%"} THEN 1 ELSE 0 END + p.completeness / 400.0
          ${boosts.length ? sql`+ CASE ${boosts} ELSE 0 END` : sql``}`
    : sql`p.completeness / 100.0 + CASE WHEN p.verification = 'verified' THEN 0.5 ELSE 0 END`;
  const order =
    effective === "distance" ? sql`p.geom <-> ${pt!}, p.id`
      : effective === "name" ? sql`p.name_norm, p.id`
        : effective === "recent" ? sql`p.updated_at DESC, p.id DESC`
          : effective === "complete" ? sql`p.completeness DESC, p.id`
            : sql`${rank} DESC, p.id`;
  const offset = (page - 1) * pageSize;
  if (offset >= CAP) return { items: [], total: CAP, totalCapped: true, page, pageSize, pages: Math.ceil(CAP / pageSize) };

  const [rows, [{ n }]] = await Promise.all([
    sql<SummaryRow[]>`
      SELECT ${SUMMARY_COLUMNS} ${pt ? sql`, ST_Distance(p.geom::geography, ${pt}::geography) AS distance_m` : sql``}
        FROM pois p ${SUMMARY_JOINS}
       WHERE ${where}
       ORDER BY ${order}
       LIMIT ${pageSize} OFFSET ${offset}`,
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT 1 FROM pois p WHERE ${where} LIMIT ${CAP + 1}) x`,
  ]);
  const total = Math.min(n, CAP);
  return { items: await toSummaries(rows), total, totalCapped: n > CAP, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

type DetailRow = SummaryRow & {
  alt_name: string | null; description: string | null; postcode: string | null; email: string | null; tags: Record<string, string>;
  barangay_code: string | null; city_code: string | null; province_code: string | null; region_code: string | null; region_name: string | null;
  source_id: number | null; source_name: string | null; source_kind: string | null; source_license: string | null; source_attribution: string | null;
  source_homepage: string | null; source_authoritative: boolean | null; source_ref: string | null; source_url: string | null;
  source_updated_at: Date | null; created_at: Date; verified_at: Date | null; verification_note: string | null; issues: string[];
  status: PoiStatus; origin: "import" | "manual"; locked_fields: string[]; merged_into: string | null; photo_id: string | null;
};

export async function getPoiDetails(ids: number[]): Promise<PoiDetail[]> {
  if (!ids.length) return [];
  const rows = await sql<DetailRow[]>`
    SELECT ${SUMMARY_COLUMNS}, p.alt_name, p.description, p.postcode, p.email, p.tags, p.barangay_code, p.city_code, p.province_code,
           p.region_code, r.name AS region_name, p.source_id, s.name AS source_name, s.kind AS source_kind, s.license AS source_license,
           s.attribution AS source_attribution, s.homepage_url AS source_homepage, s.is_authoritative AS source_authoritative,
           p.source_ref, p.source_url, p.source_updated_at, p.created_at, p.verified_at, p.verification_note, p.issues, p.status,
           p.origin, p.locked_fields, p.merged_into, p.photo_id
      FROM pois p ${SUMMARY_JOINS}
      LEFT JOIN regions r ON r.code = p.region_code
      LEFT JOIN data_sources s ON s.id = p.source_id
     WHERE p.id = ANY(${ids})`;
  const summaries = await toSummaries(rows);
  const area = (code: string | null, name: string | null, level: AreaRef["level"]): AreaRef | null => (code && name ? { code, name, level } : null);
  const byId = new Map(
    rows.map((r, i): [number, PoiDetail] => [
      Number(r.id),
      {
        ...summaries[i],
        altName: r.alt_name,
        description: r.description,
        street: r.street,
        houseNumber: r.house_number,
        addressFull: r.address_full,
        postcode: r.postcode,
        email: r.email,
        barangay: area(r.barangay_code, r.barangay_name, "barangay"),
        city: area(r.city_code, r.city_name, "city"),
        province: area(r.province_code, r.province_name, "province"),
        region: area(r.region_code, r.region_name, "region"),
        tags: r.tags ?? {},
        source: r.source_id
          ? { id: r.source_id, name: r.source_name!, kind: r.source_kind as never, license: r.source_license, attribution: r.source_attribution, homepageUrl: r.source_homepage, isAuthoritative: !!r.source_authoritative }
          : null,
        sourceRef: r.source_ref,
        sourceUrl: r.source_url,
        sourceUpdatedAt: r.source_updated_at?.toISOString() ?? null,
        createdAt: r.created_at.toISOString(),
        verifiedAt: r.verified_at?.toISOString() ?? null,
        verificationNote: r.verification_note,
        issues: r.issues as PoiDetail["issues"],
        status: r.status,
        origin: r.origin,
        lockedFields: r.locked_fields,
        photoUrl: mediaUrl(r.photo_id),
        photoThumbUrl: mediaUrl(r.photo_id, "thumb"),
        mergedInto: r.merged_into ? Number(r.merged_into) : null,
      },
    ]),
  );
  return ids.map((id) => byId.get(id)).filter(Boolean) as PoiDetail[];
}

export async function getPoiDetail(id: number) {
  return (await getPoiDetails([id]))[0] ?? null;
}

/** Whether visitors may see this record (same rules as the public WHERE clause). */
export async function isPublic(p: { status: PoiStatus; verification: Verification; completeness: number }) {
  const s = await getSettings();
  return p.status === "active" && (s["directory.showUnverified"] || p.verification === "verified") && p.completeness >= s["directory.minCompleteness"];
}
