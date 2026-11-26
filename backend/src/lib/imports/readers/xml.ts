import fs from "node:fs";
import sax from "sax";
import type { Position } from "geojson";
import type { RawRecord, ReaderContext } from "./types";
import { ringCentroid } from "./geometry";

/**
 * Pushes a file through a streaming XML parser and hands back records as an
 * async iterator, pausing the file stream when the consumer falls behind.
 */
async function* streamXml(
  file: string,
  ctx: ReaderContext,
  setup: (parser: sax.SAXStream, emit: (r: RawRecord) => void) => void,
): AsyncGenerator<RawRecord> {
  const total = fs.statSync(file).size;
  const input = fs.createReadStream(file, { highWaterMark: 1 << 20 });
  const parser = sax.createStream(true, { trim: false, normalize: false, lowercase: false, xmlns: false, position: false });
  const queue: RawRecord[] = [];
  let done = false;
  let failure: Error | null = null;
  let wake: (() => void) | null = null;
  let bytes = 0;
  const notify = () => {
    wake?.();
    wake = null;
  };
  setup(parser, (r) => {
    queue.push(r);
    if (queue.length > 5000) input.pause();
    notify();
  });
  parser.on("error", (err) => {
    failure = new Error(`The XML couldn't be read: ${err.message.split("\n")[0]}`);
    notify();
  });
  parser.on("end", () => {
    done = true;
    notify();
  });
  input.on("data", (b) => {
    bytes += (b as Buffer).length;
    ctx.progress(bytes, total);
  });
  input.pipe(parser);
  while (true) {
    if (failure) throw failure;
    if (queue.length) {
      const batch = queue.splice(0, queue.length);
      if (input.isPaused()) input.resume();
      for (const r of batch) yield r;
      continue;
    }
    if (done) break;
    await new Promise<void>((resolve) => (wake = resolve));
  }
  ctx.progress(total, total);
}

function coordsFromText(text: string): Position[] {
  const out: Position[] = [];
  for (const tuple of text.trim().split(/\s+/)) {
    const [x, y] = tuple.split(",").map(Number);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

/** KML placemarks: name, description, ExtendedData and the first point, line or polygon. */
export function readKml(file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  return streamXml(file, ctx, (parser, emit) => {
    let row = 0;
    let current: { props: Record<string, unknown>; point: { x: number; y: number } | null; geomKind: string | null } | null = null;
    const stack: string[] = [];
    let text = "";
    let dataName: string | null = null;
    parser.on("opentag", (node) => {
      const name = node.name.replace(/^.*:/, "");
      stack.push(name);
      text = "";
      if (name === "Placemark") current = { props: {}, point: null, geomKind: null };
      if (!current) return;
      if (name === "Data" || name === "SimpleData") dataName = String(node.attributes.name ?? "");
      if (!current.geomKind && (name === "Point" || name === "LineString" || name === "Polygon")) current.geomKind = name;
    });
    parser.on("text", (t) => (text += t));
    parser.on("cdata", (t) => (text += t));
    parser.on("closetag", (raw) => {
      const name = raw.replace(/^.*:/, "");
      stack.pop();
      if (!current) return;
      const value = text.trim();
      if (name === "name" && stack[stack.length - 1] === "Placemark") current.props.name = value;
      else if (name === "description" && stack[stack.length - 1] === "Placemark") current.props.description = value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      else if (name === "SimpleData" && dataName) current.props[dataName] = value;
      else if (name === "value" && dataName) current.props[dataName] = value;
      else if (name === "coordinates" && !current.point) {
        const coords = coordsFromText(value);
        const inPolygon = stack.includes("Polygon");
        if (inPolygon && stack.includes("innerBoundaryIs")) return;
        if (coords.length === 1) current.point = { x: coords[0][0], y: coords[0][1] };
        else if (coords.length > 1) {
          current.point = inPolygon ? ringCentroid(coords).point : { x: coords[Math.floor(coords.length / 2)][0], y: coords[Math.floor(coords.length / 2)][1] };
        }
      }
      if (name === "Data" || name === "SimpleData") dataName = null;
      if (name === "Placemark") {
        row++;
        emit({ row, props: current.props, point: current.point, srid: 4326, geometryError: current.point ? undefined : "No coordinates" });
        current = null;
      }
      text = "";
    });
  });
}

/**
 * OpenStreetMap XML (.osm from JOSM, Overpass or osmium): tagged nodes, and
 * tagged ways placed at the average of their nodes. Relations are skipped.
 */
export function readOsmXml(file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  return streamXml(file, ctx, (parser, emit) => {
    const nodes = new Map<string, [number, number]>();
    let row = 0;
    let el: { type: string; id: string; lat?: number; lon?: number; tags: Record<string, string>; refs: string[]; timestamp?: string } | null = null;
    let skippedRelations = 0;
    parser.on("opentag", (node) => {
      const a = node.attributes as Record<string, string>;
      if (node.name === "node" || node.name === "way") {
        el = { type: node.name, id: a.id, tags: {}, refs: [], timestamp: a.timestamp };
        if (node.name === "node") {
          el.lat = Number(a.lat);
          el.lon = Number(a.lon);
          nodes.set(a.id, [el.lon, el.lat]);
        }
      } else if (node.name === "relation") {
        el = null;
        skippedRelations++;
      } else if (el && node.name === "tag") el.tags[a.k] = a.v;
      else if (el && node.name === "nd") el.refs.push(a.ref);
    });
    parser.on("closetag", (name) => {
      if (!el || (name !== "node" && name !== "way")) return;
      if (Object.keys(el.tags).length) {
        let point: { x: number; y: number } | null = null;
        if (el.type === "node") point = { x: el.lon!, y: el.lat! };
        else {
          const pts = el.refs.map((r) => nodes.get(r)).filter(Boolean) as [number, number][];
          if (pts.length > 1 && el.refs[0] === el.refs[el.refs.length - 1]) pts.pop();
          if (pts.length) point = { x: pts.reduce((s, p) => s + p[0], 0) / pts.length, y: pts.reduce((s, p) => s + p[1], 0) / pts.length };
        }
        row++;
        emit({ row, props: { ...el.tags, id: `${el.type}/${el.id}`, ...(el.timestamp ? { timestamp: el.timestamp } : {}) }, point, srid: 4326, geometryError: point ? undefined : "The way's nodes aren't in the file" });
      }
      el = null;
    });
    parser.on("end", () => {
      if (skippedRelations) ctx.warn(`${skippedRelations.toLocaleString()} relations were skipped (only nodes and ways are imported).`);
    });
  });
}
