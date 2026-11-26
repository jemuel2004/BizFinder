import { createHash } from "node:crypto";
import { PH_BOUNDS, type ColumnMapping, type MappingField, type RejectReason } from "@bizfinder/shared/constants";
import { OSM_TAG_KEYS } from "@bizfinder/shared/taxonomy";
import type { Classifier } from "./classifier";
import type { RawRecord } from "./readers/types";
import { parseWktPoint } from "./readers/geometry";

/** Header spellings recognised for each target field, most specific first (compared after normHeader). */
const SYNONYMS: Record<MappingField, string[]> = {
  name: ["name", "businessname", "establishmentname", "establishment", "poiname", "placename", "facilityname", "nameoffacility", "nameofestablishment", "storename", "shopname", "companyname", "company", "title", "label", "namelatin", "nameen", "facility"],
  alt_name: ["altname", "alternatename", "othername", "nameen", "namefil", "tradename", "shortname", "localname", "officialname", "brand"],
  category: ["category", "subcategory", "type", "poitype", "facilitytype", "typeoffacility", "classification", "kind", "class", "fclass", "businesstype", "typeofbusiness", "establishmenttype", "sector", "industry", "amenitytype"],
  lat: ["lat", "latitude", "y", "latdd", "latitudedd", "ycoord", "ycoordinate", "pointy", "gpslat", "gpslatitude", "declat", "decimallatitude"],
  lon: ["lon", "lng", "long", "longitude", "x", "londd", "longitudedd", "xcoord", "xcoordinate", "pointx", "gpslon", "gpslng", "gpslongitude", "declon", "decimallongitude"],
  coordinates: ["coordinates", "coords", "coordinate", "latlng", "latlon", "latlong", "lnglat", "location", "geolocation", "gps", "gpscoordinates", "wkt", "thegeom", "geom", "geometry", "point", "position"],
  address: ["address", "fulladdress", "addrfull", "completeaddress", "streetaddress", "locationaddress", "businessaddress", "addressline", "address1", "formattedaddress", "officeaddress"],
  street: ["street", "addrstreet", "streetname", "road"],
  house_number: ["housenumber", "addrhousenumber", "houseno", "buildingnumber", "bldgno", "unitno"],
  barangay: ["barangay", "brgy", "addrbarangay", "barangayname", "village", "addrvillage", "addrsuburb", "suburb", "adm4name"],
  city: ["city", "municipality", "citymunicipality", "municipalitycity", "citymun", "municity", "town", "addrcity", "lgu", "cityname", "municipalityname", "adm3name"],
  province: ["province", "addrprovince", "provincename", "state", "addrstate", "adm2name"],
  postcode: ["postcode", "zip", "zipcode", "postalcode", "addrpostcode"],
  phone: ["phone", "telephone", "tel", "telno", "telephonenumber", "phonenumber", "phoneno", "contactnumber", "contactno", "contactphone", "mobile", "mobilenumber", "mobileno", "cellphone", "landline", "contact"],
  email: ["email", "emailaddress", "contactemail", "mail"],
  website: ["website", "url", "web", "homepage", "websiteurl", "site", "contactwebsite", "facebook", "contactfacebook", "facebookpage", "fb"],
  opening_hours: ["openinghours", "hours", "businesshours", "operatinghours", "officehours", "storehours", "openhours", "schedule"],
  description: ["description", "desc", "details", "about", "notes", "remarks", "note", "comments"],
  source_ref: ["id", "osmid", "sourceid", "recordid", "poiid", "placeid", "facilityid", "objectid", "fid", "gid", "uid", "featureid", "ref", "code"],
  source_url: ["sourceurl", "link", "osmurl", "permalink", "recordurl"],
  updated_at: ["updatedat", "lastupdated", "dateupdated", "lastmodified", "modified", "updated", "timestamp", "osmtimestamp", "lastedited", "editdate", "asof", "dateasof"],
};

const FIELD_ORDER: MappingField[] = [
  "name", "lat", "lon", "coordinates", "address", "street", "house_number", "barangay", "city", "province", "postcode",
  "phone", "email", "website", "opening_hours", "category", "alt_name", "description", "source_ref", "source_url", "updated_at",
];

export const normHeader = (h: string) => h.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/** Picks a column for each target field from the headers (or GeoJSON property names). */
export function detectMapping(headers: string[]): ColumnMapping {
  const byNorm = new Map<string, string>();
  for (const h of headers) {
    const n = normHeader(h);
    if (n && !byNorm.has(n)) byNorm.set(n, h);
  }
  const used = new Set<string>();
  const mapping: ColumnMapping = {};
  for (const field of FIELD_ORDER) {
    for (const syn of SYNONYMS[field]) {
      const h = byNorm.get(syn);
      if (h && !used.has(h)) {
        mapping[field] = h;
        used.add(h);
        break;
      }
    }
  }
  // "Latitude (DD)", "Longitude °E" and similar.
  for (const [field, re] of [["lat", /^lat/], ["lon", /^(lon|lng|long)/]] as const) {
    if (mapping[field]) continue;
    const h = headers.find((x) => re.test(normHeader(x)) && !used.has(x));
    if (h) {
      mapping[field] = h;
      used.add(h);
    }
  }
  // Without a lat/lon pair, a single "location" column may hold both.
  if (mapping.lat && mapping.lon) delete mapping.coordinates;
  return mapping;
}

/** True when the mapping (or the format's geometry) can produce a name and a location. */
export function mappingIsUsable(mapping: ColumnMapping, hasGeometry: boolean, headers: string[]) {
  const hasName = !!mapping.name || headers.some((h) => ["name", "name:en", "name_en"].includes(h.toLowerCase()));
  const hasLocation = hasGeometry || !!(mapping.lat && mapping.lon) || !!mapping.coordinates;
  return { hasName, hasLocation, ok: hasName && hasLocation };
}

// --- Values ---------------------------------------------------------------------

const clean = (v: unknown, max = 500): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  if (!s || /^(null|none|n\/?a|-|nil|undefined|#n\/a)$/i.test(s)) return null;
  return s.slice(0, max);
};

/** Decimal degrees from "14.5995", "14,5995", "14.5995° N", "121°0'30\"E" or "-121.5 W". */
export function parseCoordinate(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = clean(v, 60);
  if (!s) return null;
  const dms = s.match(/^(-?\d+(?:\.\d+)?)\s*[°º:\s]\s*(\d+(?:\.\d+)?)?\s*['′:\s]?\s*(\d+(?:\.\d+)?)?\s*["″]?\s*([NSEW])?$/i);
  if (dms && (dms[2] || dms[3])) {
    let d = Math.abs(Number(dms[1])) + Number(dms[2] ?? 0) / 60 + Number(dms[3] ?? 0) / 3600;
    if (dms[1].startsWith("-") || /[SW]/i.test(dms[4] ?? "")) d = -d;
    return d;
  }
  const plain = s.replace(/[°º\s]/g, "").match(/^(-?\d+(?:[.,]\d+)?)([NSEW])?$/i);
  if (!plain) return null;
  let n = Number(plain[1].replace(",", "."));
  if (/[SW]/i.test(plain[2] ?? "")) n = -n;
  return Number.isFinite(n) ? n : null;
}

/** "14.59, 120.98", "[120.98, 14.59]", "POINT (120.98 14.59)": the order is worked out from Philippine ranges. */
export function parseCoordinatePair(v: unknown): { x: number; y: number; srid: number } | null {
  const s = clean(v, 200);
  if (!s) return null;
  const wkt = parseWktPoint(s);
  if (wkt) return { x: wkt.x, y: wkt.y, srid: wkt.srid ?? 4326 };
  const nums = s.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  if (!nums || nums.length < 2) return null;
  const [a, b] = nums;
  const isLat = (n: number) => n >= PH_BOUNDS.minLat - 2 && n <= PH_BOUNDS.maxLat + 2;
  const isLon = (n: number) => n >= PH_BOUNDS.minLon - 2 && n <= PH_BOUNDS.maxLon + 2;
  if (isLat(a) && isLon(b)) return { x: b, y: a, srid: 4326 };
  if (isLon(a) && isLat(b)) return { x: a, y: b, srid: 4326 };
  return { x: b, y: a, srid: 4326 };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URLISH = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i;

function parseDate(v: unknown): string | null {
  const s = clean(v, 40);
  if (!s) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00+08:00` : s);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1990 || d.getFullYear() > 2100 ? null : d.toISOString();
}

// --- Rows -----------------------------------------------------------------------

export type StagedRow = {
  row_no: number;
  source_ref: string;
  name: string;
  alt_name: string | null;
  subcategory_id: number;
  category_id: number;
  category_hint: string | null;
  description: string | null;
  street: string | null;
  house_number: string | null;
  address_full: string | null;
  postcode: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  opening_hours: string | null;
  source_url: string | null;
  source_updated_at: string | null;
  tags: string;
  geom: string;
  srid: number;
  content_hash: string;
  unclassified: boolean;
};

export type Rejection = { row: number; reason: RejectReason; name: string | null; detail?: string };

export const STAGED_COLUMNS: (keyof StagedRow)[] = [
  "row_no", "source_ref", "name", "alt_name", "subcategory_id", "category_id", "category_hint", "description", "street", "house_number",
  "address_full", "postcode", "phone", "email", "website", "opening_hours", "source_url", "source_updated_at", "tags", "geom", "srid",
  "content_hash", "unclassified",
];

const OSM_PREFIX = /^(addr|contact|name|healthcare|payment|diet|fuel|service|opening_hours|check_|internet_access|toilets|wheelchair|social_facility|building:)/;
const OSM_REF = /^(node|way|relation)\/(\d+)$/;

export type Normalizer = {
  normalize: (rec: RawRecord) => { ok: true; row: StagedRow } | { ok: false; rejection: Rejection };
  swapped: number;
};

export function createNormalizer(opts: { mapping: ColumnMapping; classifier: Classifier; skipUnnamed: boolean; isTabular: boolean }): Normalizer {
  const m = opts.mapping;
  const mappedHeaders = new Set(Object.values(m));
  const state = { swapped: 0 };

  const normalize = (rec: RawRecord): { ok: true; row: StagedRow } | { ok: false; rejection: Rejection } => {
    const p = rec.props;
    const get = (f: MappingField, max = 500) => (m[f] ? clean(p[m[f]!], max) : null);

    // OSM-style tags present as columns or properties.
    const tags: Record<string, string> = {};
    for (const [k, v] of Object.entries(p)) {
      if (v === null || v === undefined || v === "") continue;
      const key = k.toLowerCase();
      if (OSM_TAG_KEYS.has(key) || OSM_PREFIX.test(key)) {
        const s = clean(v, 255);
        if (s) tags[key] = s;
      }
    }

    let name: string | null = get("name", 200) ?? tags.name ?? tags["name:en"] ?? clean(p.name_en, 200) ?? clean(p.name_latin, 200) ?? null;
    if (name) name = name.replace(/^["']+|["']+$/g, "").trim() || null;

    // Location
    let x: number | null = null;
    let y: number | null = null;
    let srid = rec.srid ?? 4326;
    if (rec.point) {
      x = rec.point.x;
      y = rec.point.y;
    } else if (m.lat && m.lon) {
      y = parseCoordinate(p[m.lat]);
      x = parseCoordinate(p[m.lon]);
      srid = 4326;
    } else if (m.coordinates) {
      const pair = parseCoordinatePair(p[m.coordinates]);
      if (pair) ({ x, y, srid } = pair);
    }
    if (x === null || y === null) {
      return { ok: false, rejection: { row: rec.row, reason: rec.geometryError ? "bad_geometry" : "missing_coordinates", name, detail: rec.geometryError } };
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, rejection: { row: rec.row, reason: "invalid_coordinates", name } };
    if (srid === 4326) {
      const inside = (lon: number, lat: number) => lon >= PH_BOUNDS.minLon && lon <= PH_BOUNDS.maxLon && lat >= PH_BOUNDS.minLat && lat <= PH_BOUNDS.maxLat;
      // Latitude and longitude in each other's columns is a common spreadsheet mistake: fix it first.
      if (!inside(x, y) && inside(y, x)) {
        [x, y] = [y, x];
        state.swapped++;
      }
      if (Math.abs(x) > 180 || Math.abs(y) > 90) {
        return { ok: false, rejection: { row: rec.row, reason: Math.abs(x) > 1000 ? "unknown_projection" : "invalid_coordinates", name } };
      }
      if (x === 0 && y === 0) return { ok: false, rejection: { row: rec.row, reason: "missing_coordinates", name } };
      if (!inside(x, y)) return { ok: false, rejection: { row: rec.row, reason: "outside_philippines", name } };
    }

    // Classification (the original category text is kept, so records can be reclassified later)
    const hints = [get("category", 120), clean(p.fclass, 80), m.category ? null : clean(p.type, 80), clean(p.category, 120)];
    if (hints[0]) tags["source:category"] = hints[0];
    const cls = opts.classifier.classify(tags, hints, name);
    if (cls.excluded) return { ok: false, rejection: { row: rec.row, reason: "not_a_place", name, detail: cls.rule } };
    if (!name) {
      if (opts.skipUnnamed) return { ok: false, rejection: { row: rec.row, reason: "missing_name", name: null } };
      name = opts.classifier.subName(cls.subcategoryId);
    }

    const emailRaw = get("email", 160) ?? tags.email ?? tags["contact:email"] ?? null;
    const websiteRaw = get("website", 300) ?? tags.website ?? tags["contact:website"] ?? tags.url ?? tags["contact:facebook"] ?? null;
    const website = websiteRaw && URLISH.test(websiteRaw.split(/[;\s]/)[0]) ? websiteRaw.split(/[;\s]/)[0] : null;

    // Source identity
    let ref = get("source_ref", 120) ?? clean(p.id, 120) ?? clean(p["@id"], 120) ?? clean(p.osm_id, 120);
    if (ref && /^\d+$/.test(ref) && clean(p.osm_type, 20)) ref = `${String(p.osm_type).toLowerCase().replace(/^n$/, "node").replace(/^w$/, "way").replace(/^r$/, "relation")}/${ref}`;
    const osm = ref?.match(OSM_REF);
    const sourceUrl = get("source_url", 300) ?? (osm ? `https://www.openstreetmap.org/${osm[1]}/${osm[2]}` : null);
    const sourceRef = ref ?? `h:${createHash("md5").update(`${name.toLowerCase()}|${x.toFixed(5)}|${y.toFixed(5)}`).digest("hex").slice(0, 20)}`;

    // Extra attributes from tabular files, kept for reference.
    if (opts.isTabular) {
      let extra = 0;
      for (const [k, v] of Object.entries(p)) {
        if (mappedHeaders.has(k) || tags[k.toLowerCase()] !== undefined || k.startsWith("_") || extra >= 40) continue;
        const s = clean(v, 300);
        if (s) {
          tags[k] = s;
          extra++;
        }
      }
    }
    for (const f of ["barangay", "city", "province"] as const) {
      const v = get(f, 120);
      if (v) tags[`source:${f}`] = v;
    }
    delete tags.name;

    const row: StagedRow = {
      row_no: rec.row,
      source_ref: sourceRef,
      name,
      alt_name: get("alt_name", 200) ?? (tags["name:en"] && tags["name:en"] !== name ? tags["name:en"] : null) ?? tags.alt_name ?? null,
      subcategory_id: cls.subcategoryId,
      category_id: cls.categoryId,
      category_hint: cls.hint,
      description: get("description", 2000) ?? tags.description ?? null,
      street: get("street", 200) ?? tags["addr:street"] ?? null,
      house_number: get("house_number", 60) ?? tags["addr:housenumber"] ?? null,
      address_full: get("address", 400) ?? tags["addr:full"] ?? null,
      postcode: get("postcode", 10) ?? tags["addr:postcode"] ?? null,
      phone: get("phone", 120) ?? tags.phone ?? tags["contact:phone"] ?? tags.mobile ?? tags["contact:mobile"] ?? null,
      email: emailRaw && EMAIL.test(emailRaw) ? emailRaw.toLowerCase() : null,
      website,
      opening_hours: get("opening_hours", 300) ?? tags.opening_hours ?? null,
      source_url: sourceUrl,
      source_updated_at: parseDate(get("updated_at") ?? p.timestamp ?? p.last_edited ?? null),
      tags: JSON.stringify(tags),
      geom: `SRID=${srid};POINT(${x} ${y})`,
      srid,
      content_hash: "",
      unclassified: cls.unclassified,
    };
    row.content_hash = createHash("md5")
      .update([row.name, row.alt_name, row.subcategory_id, row.street, row.house_number, row.address_full, row.postcode, row.phone, row.email, row.website, row.opening_hours, row.description, x.toFixed(6), y.toFixed(6)].join("|"))
      .digest("hex");
    return { ok: true, row };
  };

  return {
    normalize,
    get swapped() {
      return state.swapped;
    },
  };
}
