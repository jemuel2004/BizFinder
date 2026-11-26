import type { Geometry, Position } from "geojson";

/**
 * Reduces any geometry to the single point a directory needs: the point itself,
 * the middle of a line, or the area-weighted centroid of the largest polygon.
 * Done in JavaScript so malformed shapes become a row error instead of failing
 * the whole database step.
 */
export function representativePoint(g: Geometry | null | undefined): { x: number; y: number } | null {
  if (!g) return null;
  switch (g.type) {
    case "Point":
      return pos(g.coordinates);
    case "MultiPoint":
      return g.coordinates.length ? pos(g.coordinates[0]) : null;
    case "LineString":
      return middle(g.coordinates);
    case "MultiLineString": {
      const longest = [...g.coordinates].sort((a, b) => b.length - a.length)[0];
      return longest ? middle(longest) : null;
    }
    case "Polygon":
      return g.coordinates[0] ? ringCentroid(g.coordinates[0]).point : null;
    case "MultiPolygon": {
      let best: { point: { x: number; y: number } | null; area: number } = { point: null, area: -1 };
      for (const poly of g.coordinates) {
        if (!poly[0]) continue;
        const c = ringCentroid(poly[0]);
        if (c.area > best.area) best = c;
      }
      return best.point;
    }
    case "GeometryCollection":
      for (const child of g.geometries) {
        const p = representativePoint(child);
        if (p) return p;
      }
      return null;
    default:
      return null;
  }
}

function pos(c: Position | undefined): { x: number; y: number } | null {
  if (!c || c.length < 2) return null;
  const x = Number(c[0]);
  const y = Number(c[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function middle(coords: Position[]) {
  return coords.length ? pos(coords[Math.floor(coords.length / 2)]) : null;
}

/** Shoelace centroid of a ring; falls back to the vertex average for degenerate rings. */
export function ringCentroid(ring: Position[]): { point: { x: number; y: number } | null; area: number } {
  const n = ring.length;
  if (n === 0) return { point: null, area: 0 };
  let a = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % n];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
    sx += x0;
    sy += y0;
  }
  if (Math.abs(a) < 1e-14) return { point: pos([sx / n, sy / n]), area: 0 };
  return { point: pos([cx / (3 * a), cy / (3 * a)]), area: Math.abs(a / 2) };
}

/**
 * Decodes (E)WKB into GeoJSON-like geometry: points, lines, polygons, multi-
 * geometries and collections, with Z/M dimensions skipped.
 */
export function decodeWkb(buf: Buffer, offset = 0): { geometry: Geometry | null; srid: number | null } {
  let o = offset;
  let srid: number | null = null;
  const read = (): Geometry => {
    const le = buf[o] === 1;
    o += 1;
    const u32 = () => {
      const v = le ? buf.readUInt32LE(o) : buf.readUInt32BE(o);
      o += 4;
      return v;
    };
    const f64 = () => {
      const v = le ? buf.readDoubleLE(o) : buf.readDoubleBE(o);
      o += 8;
      return v;
    };
    let type = u32();
    let dims = 2;
    if (type & 0x20000000) srid = u32();
    if (type & 0x80000000) dims++;
    if (type & 0x40000000) dims++;
    type &= 0x0fffffff;
    if (type >= 3000) { dims = 4; type -= 3000; }
    else if (type >= 2000) { dims = 3; type -= 2000; }
    else if (type >= 1000) { dims = 3; type -= 1000; }
    const point = (): Position => {
      const x = f64();
      const y = f64();
      for (let d = 2; d < dims; d++) f64();
      return [x, y];
    };
    const points = () => Array.from({ length: u32() }, point);
    switch (type) {
      case 1: return { type: "Point", coordinates: point() };
      case 2: return { type: "LineString", coordinates: points() };
      case 3: return { type: "Polygon", coordinates: Array.from({ length: u32() }, points) };
      case 4: return { type: "MultiPoint", coordinates: Array.from({ length: u32() }, () => (read() as { coordinates: Position }).coordinates) };
      case 5: return { type: "MultiLineString", coordinates: Array.from({ length: u32() }, () => (read() as { coordinates: Position[] }).coordinates) };
      case 6: return { type: "MultiPolygon", coordinates: Array.from({ length: u32() }, () => (read() as { coordinates: Position[][] }).coordinates) };
      case 7: return { type: "GeometryCollection", geometries: Array.from({ length: u32() }, read) };
      default: throw new Error(`Unsupported WKB geometry type ${type}`);
    }
  };
  try {
    return { geometry: read(), srid };
  } catch {
    return { geometry: null, srid };
  }
}

/** Parses "POINT (lon lat)" or EWKT "SRID=4326;POINT(lon lat)". */
export function parseWktPoint(text: string): { x: number; y: number; srid: number | null } | null {
  const m = text.match(/^\s*(?:SRID=(\d+);)?\s*POINT\s*Z?M?\s*\(\s*(-?\d+(?:\.\d+)?(?:e-?\d+)?)\s+(-?\d+(?:\.\d+)?(?:e-?\d+)?)/i);
  if (!m) return null;
  return { x: Number(m[2]), y: Number(m[3]), srid: m[1] ? Number(m[1]) : null };
}

/** Recognises common projections in a Shapefile .prj or GeoJSON crs name. */
export function sridFromProjection(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, " ");
  const epsg = t.match(/EPSG(?:::|:|",")(\d{4,5})/i);
  if (epsg) return Number(epsg[1]);
  if (/CRS84|WGS[ _]?84/i.test(t) && !/PROJCS|PROJCRS/i.test(t)) return 4326;
  const utm = t.match(/UTM[ _]zone[ _](5[0-2])N/i);
  if (utm) return 32600 + Number(utm[1]);
  const prs = t.match(/PRS[ _]?(?:1992|92).*?zone[ _]?(I{1,3}|IV|V)\b/i);
  if (prs) return { I: 3121, II: 3122, III: 3123, IV: 3124, V: 3125 }[prs[1].toUpperCase() as "I"] ?? null;
  if (/Pseudo[ _-]?Mercator|Web[ _]Mercator|Popular Visualisation/i.test(t)) return 3857;
  if (/GEOGCS|GEOGCRS/i.test(t) && !/PROJCS|PROJCRS/i.test(t)) return 4326;
  return null;
}
