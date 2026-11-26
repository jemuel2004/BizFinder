import fs from "node:fs";
import readline from "node:readline";
import { StringDecoder } from "node:string_decoder";
import type { Geometry } from "geojson";
import type { RawRecord, ReaderContext } from "./types";
import { representativePoint, sridFromProjection } from "./geometry";

/** Keys whose array value is taken as the list of records in a JSON object. */
const ARRAY_KEYS = new Set(["features", "elements", "data", "records", "items", "rows", "results", "pois", "places", "establishments", "list"]);

/**
 * Streams the elements of the main array of a JSON document without loading
 * the file: a root array, or the first array under one of ARRAY_KEYS at the top
 * level. A single scan tracks strings and nesting; each element's text is cut
 * out and parsed with the native JSON.parse, which keeps it fast for files of
 * hundreds of megabytes.
 */
export async function* jsonArrayElements(file: string, ctx: ReaderContext, meta: { crs?: string }): AsyncGenerator<unknown> {
  const total = fs.statSync(file).size;
  const stream = fs.createReadStream(file, { highWaterMark: 1 << 20 });
  const decoder = new StringDecoder("utf8");
  let bytes = 0;
  let depth = 0;
  let inStr = false;
  let esc = false;
  let target = -1; // depth at which elements of the target array sit
  let finished = false;
  let expectKey = false;
  let afterColon = false;
  let capturing = false;
  let keyText = "";
  let keyStart = 0;
  let lastKey = "";
  let inEl = false;
  let elStart = 0;
  let partial = "";
  let crsDepthStart = -1;
  let crsText = "";

  for await (const buf of stream) {
    bytes += (buf as Buffer).length;
    const chunk = decoder.write(buf as Buffer);
    if (finished) break;
    const n = chunk.length;
    for (let i = 0; i < n; i++) {
      const c = chunk.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === 92) esc = true;
        else if (c === 34) {
          inStr = false;
          if (capturing) {
            keyText += chunk.slice(keyStart, i);
            lastKey = keyText;
            capturing = false;
          }
        }
        continue;
      }
      if (c === 34) {
        inStr = true;
        if (depth === 1 && target < 0 && expectKey) {
          capturing = true;
          keyText = "";
          keyStart = i + 1;
        }
        afterColon = false;
        continue;
      }
      if (c === 123 || c === 91) {
        if (target < 0) {
          if (depth === 0 && c === 91) {
            target = 1;
            depth = 1;
            continue;
          }
          if (depth === 1 && c === 91 && afterColon && ARRAY_KEYS.has(lastKey)) {
            target = 2;
            depth = 2;
            afterColon = false;
            continue;
          }
          if (depth === 1 && c === 123 && afterColon && lastKey === "crs") crsDepthStart = i;
        }
        if (target > 0 && depth === target && !inEl) {
          inEl = true;
          elStart = i;
          partial = "";
        }
        depth++;
        if (depth === 1 && c === 123) expectKey = true;
        afterColon = false;
        continue;
      }
      if (c === 125 || c === 93) {
        depth--;
        if (target > 0) {
          if (inEl && depth === target) {
            const text = partial + chunk.slice(elStart, i + 1);
            inEl = false;
            partial = "";
            yield JSON.parse(text);
          } else if (depth === target - 1) {
            finished = true;
            break;
          }
        } else if (crsDepthStart >= 0 && depth === 1) {
          crsText = chunk.slice(crsDepthStart, i + 1);
          meta.crs = crsText;
          crsDepthStart = -1;
        }
        continue;
      }
      if (depth === 1 && target < 0) {
        if (c === 44) expectKey = true;
        else if (c === 58) {
          expectKey = false;
          afterColon = true;
        } else if (c > 32) afterColon = false;
      }
    }
    if (inEl) {
      partial += chunk.slice(elStart);
      elStart = 0;
    }
    ctx.progress(bytes, total);
  }
  stream.destroy();
  ctx.progress(total, total);
}

/** Records from a JSON or GeoJSON file: GeoJSON features, Overpass elements or plain objects. */
export async function* readJson(file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  const meta: { crs?: string } = {};
  let row = 0;
  let srid = 4326;
  let sridChecked = false;
  for await (const el of jsonArrayElements(file, ctx, meta)) {
    if (!sridChecked && meta.crs) {
      srid = sridFromProjection(meta.crs) ?? 4326;
      sridChecked = true;
    }
    row++;
    yield toRecord(el, row, srid);
  }
  if (row === 0) {
    // Not an array of records: a single Feature, or a small file with records nested deeper.
    const size = fs.statSync(file).size;
    if (size > 128 * 1024 * 1024) throw new Error("No list of records was found in this JSON file.");
    const doc = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    const list = findRecordArray(doc);
    if (!list) throw new Error("No list of records was found in this JSON file.");
    for (const el of list) yield toRecord(el, ++row, 4326);
  }
}

/** Newline-delimited JSON and GeoJSON sequences: one record per line. */
export async function* readNdjson(file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  const total = fs.statSync(file).size;
  const stream = fs.createReadStream(file, { highWaterMark: 1 << 20 });
  let bytes = 0;
  stream.on("data", (b) => {
    bytes += (b as Buffer).length;
  });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let row = 0;
  let lines = 0;
  for await (const raw of rl) {
    const line = raw.replace(/^\u001e/, "").trim();
    if (!line) continue;
    row++;
    try {
      yield toRecord(JSON.parse(line), row, 4326);
    } catch {
      yield { row, props: {}, geometryError: "This line is not valid JSON" };
    }
    if (++lines % 2000 === 0) ctx.progress(bytes, total);
  }
  ctx.progress(total, total);
}

function findRecordArray(doc: unknown, depth = 0): unknown[] | null {
  if (Array.isArray(doc)) return doc;
  if (!doc || typeof doc !== "object" || depth > 3) return null;
  const obj = doc as Record<string, unknown>;
  if (obj.type === "Feature") return [obj];
  for (const v of Object.values(obj)) {
    if (Array.isArray(v) && v.length && typeof v[0] === "object") return v;
  }
  for (const v of Object.values(obj)) {
    const found = findRecordArray(v, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Turns one JSON element into a flat record. */
export function toRecord(el: unknown, row: number, srid: number): RawRecord {
  if (!el || typeof el !== "object" || Array.isArray(el)) return { row, props: {}, geometryError: "Not a record" };
  const o = el as Record<string, unknown>;

  // GeoJSON feature
  if (o.type === "Feature") {
    const props = { ...((o.properties as Record<string, unknown>) ?? {}) };
    if (o.id !== undefined && props.id === undefined) props.id = o.id;
    expandOtherTags(props);
    const point = representativePoint(o.geometry as Geometry | null);
    return { row, props, point, srid, geometryError: o.geometry && !point ? "The geometry couldn't be read" : undefined };
  }

  // Overpass API element (out center / out geom / plain nodes)
  if ((o.type === "node" || o.type === "way" || o.type === "relation") && (o.tags || o.lat !== undefined)) {
    const props: Record<string, unknown> = { ...((o.tags as Record<string, unknown>) ?? {}), id: `${o.type}/${o.id}` };
    if (o.timestamp) props.timestamp = o.timestamp;
    let point: { x: number; y: number } | null = null;
    if (typeof o.lat === "number" && typeof o.lon === "number") point = { x: o.lon, y: o.lat };
    else if (o.center && typeof o.center === "object") {
      const c = o.center as { lat: number; lon: number };
      point = { x: c.lon, y: c.lat };
    } else if (Array.isArray(o.geometry) && o.geometry.length) {
      const pts = o.geometry as { lat: number; lon: number }[];
      const sx = pts.reduce((s, p) => s + p.lon, 0);
      const sy = pts.reduce((s, p) => s + p.lat, 0);
      point = { x: sx / pts.length, y: sy / pts.length };
    }
    return { row, props, point, srid: 4326 };
  }

  // Plain object: flatten one level of nesting ({ location: { lat, lng } }, { tags: {...} }).
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === "object" && !Array.isArray(v) && k !== "geometry") {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
        if (v2 === null || typeof v2 !== "object") props[k === "tags" || k === "properties" ? k2 : `${k}_${k2}`] = v2;
      }
    } else props[k] = v;
  }
  let point: { x: number; y: number } | null = null;
  if (o.geometry && typeof o.geometry === "object" && "type" in (o.geometry as object)) point = representativePoint(o.geometry as Geometry);
  return { row, props, point, srid };
}

/** ogr2ogr's OSM driver puts extra tags in an hstore string: "amenity"=>"school","name:en"=>"X". */
function expandOtherTags(props: Record<string, unknown>) {
  const raw = props.other_tags;
  if (typeof raw !== "string") return;
  for (const m of raw.matchAll(/"((?:[^"\\]|\\.)*)"=>"((?:[^"\\]|\\.)*)"/g)) {
    const key = m[1].replace(/\\"/g, '"');
    if (props[key] === undefined) props[key] = m[2].replace(/\\"/g, '"');
  }
  delete props.other_tags;
}
