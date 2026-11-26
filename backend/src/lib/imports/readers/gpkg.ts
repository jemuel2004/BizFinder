import type { RawRecord, ReaderContext } from "./types";
import { decodeWkb, representativePoint } from "./geometry";

/**
 * GeoPackage reader (an OGC SQLite database). Uses Node's built-in node:sqlite,
 * so there is nothing to compile. Every feature table in the file is read.
 */
export async function* readGpkg(file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  let sqlite: typeof import("node:sqlite");
  try {
    sqlite = await import("node:sqlite");
  } catch {
    throw new Error("GeoPackage needs Node.js 22.13 or newer on the server. Convert the file to GeoJSON, or upgrade Node.");
  }
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    const tables = db
      .prepare(
        `SELECT c.table_name AS t, g.column_name AS col, g.srs_id AS srs
           FROM gpkg_contents c JOIN gpkg_geometry_columns g ON g.table_name = c.table_name
          WHERE c.data_type = 'features'`,
      )
      .all() as { t: string; col: string; srs: number }[];
    if (!tables.length) throw new Error("This GeoPackage has no feature tables.");
    let total = 0;
    for (const t of tables) total += Number((db.prepare(`SELECT count(*) AS n FROM "${t.t.replace(/"/g, '""')}"`).get() as { n: number }).n);
    let row = 0;
    for (const t of tables) {
      const stmt = db.prepare(`SELECT * FROM "${t.t.replace(/"/g, '""')}"`);
      for (const r of stmt.iterate() as Iterable<Record<string, unknown>>) {
        row++;
        const props: Record<string, unknown> = {};
        let point: { x: number; y: number } | null = null;
        let srid = t.srs > 0 ? t.srs : 4326;
        for (const [k, v] of Object.entries(r)) {
          if (k === t.col) {
            if (v instanceof Uint8Array && v.length > 8) {
              const blob = Buffer.from(v);
              const flags = blob[3];
              const envelope = [0, 32, 48, 48, 64][(flags >> 1) & 0x07] ?? 0;
              const headerSrid = flags & 1 ? blob.readInt32LE(4) : blob.readInt32BE(4);
              if (headerSrid > 0) srid = headerSrid;
              point = representativePoint(decodeWkb(blob, 8 + envelope).geometry);
            }
          } else if (v !== null && v !== undefined) props[k] = typeof v === "bigint" ? Number(v) : v instanceof Uint8Array ? undefined : v;
        }
        if (tables.length > 1) props._layer = t.t;
        yield { row, props, point, srid, geometryError: point ? undefined : "No geometry" };
        if (row % 2000 === 0) ctx.progress(row, total);
      }
    }
    ctx.progress(total, total);
  } finally {
    db.close();
  }
}
