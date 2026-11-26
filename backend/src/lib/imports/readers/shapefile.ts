import fs from "node:fs";
import path from "node:path";
import type { RawRecord, ReaderContext } from "./types";
import { ringCentroid, sridFromProjection } from "./geometry";

/**
 * ESRI Shapefile reader (.shp geometry + .dbf attributes, with .prj and .cpg
 * when present). Points keep their coordinates; lines use their middle vertex
 * and polygons the centroid of their largest ring.
 */
export async function* readShapefile(shpPath: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  const base = shpPath.replace(/\.shp$/i, "");
  const sibling = (ext: string) => [ext, ext.toUpperCase()].map((e) => `${base}${e}`).find((p) => fs.existsSync(p)) ?? null;
  const dbfPath = sibling(".dbf");
  if (!dbfPath) throw new Error(`The .dbf file for ${path.basename(shpPath)} is missing. Upload the .shp, .dbf and .prj together, or zip them.`);
  const prjPath = sibling(".prj");
  const cpgPath = sibling(".cpg");
  const srid = prjPath ? (sridFromProjection(fs.readFileSync(prjPath, "utf8")) ?? 4326) : 4326;
  if (!prjPath) ctx.warn("No .prj file; coordinates were read as WGS 84 longitude/latitude.");
  const encodingName = cpgPath ? fs.readFileSync(cpgPath, "utf8").trim().toLowerCase() : "utf-8";
  const decoder = new TextDecoder(/1252|latin|8859/.test(encodingName) ? "windows-1252" : "utf-8");

  const shp = fs.readFileSync(shpPath);
  const dbf = fs.readFileSync(dbfPath);

  // dBase header
  const count = dbf.readUInt32LE(4);
  const headerLen = dbf.readUInt16LE(8);
  const recordLen = dbf.readUInt16LE(10);
  const fields: { name: string; type: string; len: number }[] = [];
  for (let o = 32; o < headerLen - 1 && dbf[o] !== 0x0d; o += 32) {
    const name = decoder.decode(dbf.subarray(o, o + 11)).replace(/\0.*$/s, "").trim();
    fields.push({ name, type: String.fromCharCode(dbf[o + 11]), len: dbf[o + 16] });
  }

  let shpOffset = 100;
  for (let i = 0; i < count; i++) {
    const recStart = headerLen + i * recordLen;
    const deleted = dbf[recStart] === 0x2a;
    const props: Record<string, unknown> = {};
    let fo = recStart + 1;
    for (const f of fields) {
      const raw = decoder.decode(dbf.subarray(fo, fo + f.len)).trim();
      fo += f.len;
      if (!raw) continue;
      if (f.type === "N" || f.type === "F") {
        const n = Number(raw);
        props[f.name] = Number.isFinite(n) ? n : raw;
      } else if (f.type === "L") props[f.name] = /^[YyTt]/.test(raw);
      else if (f.type === "D" && /^\d{8}$/.test(raw)) props[f.name] = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
      else props[f.name] = raw;
    }

    let point: { x: number; y: number } | null = null;
    let geometryError: string | undefined;
    if (shpOffset + 8 <= shp.length) {
      const contentLen = shp.readInt32BE(shpOffset + 4) * 2;
      const c = shpOffset + 8;
      const type = contentLen >= 4 ? shp.readInt32LE(c) : 0;
      try {
        point = shapePoint(shp, c, type);
      } catch {
        geometryError = "The shape couldn't be read";
      }
      shpOffset = c + contentLen;
    } else geometryError = "No shape for this record";

    if (!deleted) yield { row: i + 1, props, point, srid, geometryError: point ? undefined : (geometryError ?? "Empty shape") };
    if (i % 2000 === 0) ctx.progress(i, count);
  }
  ctx.progress(count, count);
}

function shapePoint(buf: Buffer, c: number, type: number): { x: number; y: number } | null {
  switch (type) {
    case 0:
      return null;
    case 1:
    case 11:
    case 21:
      return { x: buf.readDoubleLE(c + 4), y: buf.readDoubleLE(c + 12) };
    case 8:
    case 18:
    case 28: {
      const n = buf.readInt32LE(c + 36);
      return n > 0 ? { x: buf.readDoubleLE(c + 40), y: buf.readDoubleLE(c + 48) } : null;
    }
    case 3:
    case 13:
    case 23:
    case 5:
    case 15:
    case 25: {
      const numParts = buf.readInt32LE(c + 36);
      const numPoints = buf.readInt32LE(c + 40);
      const partsAt = c + 44;
      const pointsAt = partsAt + numParts * 4;
      const parts = Array.from({ length: numParts }, (_, p) => buf.readInt32LE(partsAt + p * 4));
      const ring = (p: number) => {
        const start = parts[p];
        const end = p + 1 < numParts ? parts[p + 1] : numPoints;
        return Array.from({ length: end - start }, (_, k) => [buf.readDoubleLE(pointsAt + (start + k) * 16), buf.readDoubleLE(pointsAt + (start + k) * 16 + 8)]);
      };
      if (type === 5 || type === 15 || type === 25) {
        let best: { point: { x: number; y: number } | null; area: number } = { point: null, area: -1 };
        for (let p = 0; p < numParts; p++) {
          const r = ringCentroid(ring(p));
          if (r.area > best.area) best = r;
        }
        return best.point;
      }
      const longest = Array.from({ length: numParts }, (_, p) => ring(p)).sort((a, b) => b.length - a.length)[0];
      if (!longest?.length) return null;
      const mid = longest[Math.floor(longest.length / 2)];
      return { x: mid[0], y: mid[1] };
    }
    default:
      throw new Error(`Unsupported shape type ${type}`);
  }
}
