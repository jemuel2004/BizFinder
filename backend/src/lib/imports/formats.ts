import fs from "node:fs";
import path from "node:path";
import yauzl from "yauzl";
import type { ImportFormat } from "@bizfinder/shared/constants";
import type { RawRecord, ReaderContext } from "./readers/types";
import { readJson, readNdjson } from "./readers/json";
import { readCsv, readXlsx } from "./readers/tabular";
import { readKml, readOsmXml } from "./readers/xml";
import { readShapefile } from "./readers/shapefile";
import { readGpkg } from "./readers/gpkg";

/** Shapefile companions that travel with a .shp but aren't imported on their own. */
const SIDECARS = new Set([".dbf", ".prj", ".cpg", ".shx", ".sbn", ".sbx", ".qix", ".xml", ".qmd"]);

function head(file: string, bytes = 4096) {
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(bytes);
  const n = fs.readSync(fd, buf, 0, bytes, 0);
  fs.closeSync(fd);
  return buf.subarray(0, n);
}

/** Works out the format from the extension, then the first bytes of the file. */
export function detectFormat(fileName: string, file: string): ImportFormat | null {
  const ext = path.extname(fileName).toLowerCase();
  const start = head(file);
  const text = start.toString("utf8").replace(/^﻿/, "").trimStart();
  if (start[0] === 0x50 && start[1] === 0x4b) return "zip"; // PK: zip, kmz, xlsx
  if (ext === ".xlsx") return "xlsx";
  if (start.subarray(0, 15).toString() === "SQLite format 3") return "gpkg";
  switch (ext) {
    case ".csv":
      return "csv";
    case ".tsv":
      return "tsv";
    case ".geojsonl":
    case ".geojsons":
      return "geojsonl";
    case ".ndjson":
    case ".jsonl":
      return "ndjson";
    case ".kml":
      return "kml";
    case ".osm":
      return "osm";
    case ".shp":
      return "shapefile";
  }
  if (text.startsWith("<")) {
    if (/<kml[\s>]/i.test(text)) return "kml";
    if (/<osm[\s>]/i.test(text)) return "osm";
    return null;
  }
  if (text.startsWith("{") || text.startsWith("[")) {
    if (/"type"\s*:\s*"(FeatureCollection|Feature)"/.test(text)) return "geojson";
    if (/"elements"\s*:/.test(text) || /"generator"\s*:\s*"Overpass/.test(text)) return "overpass";
    // One object per line: newline-delimited JSON.
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (text.startsWith("{") && lines.length > 1 && lines.slice(0, 2).every((l) => l.trim().startsWith("{") && l.trim().endsWith("}"))) return "ndjson";
    return "json";
  }
  if (ext === ".txt" || ext === "") return text.split(/\r?\n/)[0]?.includes("\t") ? "tsv" : "csv";
  if (ext === ".xls") return null;
  return null;
}

export function readerFor(format: ImportFormat, file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  switch (format) {
    case "csv":
      return readCsv(file, ctx);
    case "tsv":
      return readCsv(file, ctx, "\t");
    case "xlsx":
      return readXlsx(file, ctx);
    case "json":
    case "geojson":
    case "overpass":
      return readJson(file, ctx);
    case "ndjson":
    case "geojsonl":
      return readNdjson(file, ctx);
    case "kml":
      return readKml(file, ctx);
    case "osm":
      return readOsmXml(file, ctx);
    case "shapefile":
      return readShapefile(file, ctx);
    case "gpkg":
      return readGpkg(file, ctx);
    case "zip":
      throw new Error("Archives are expanded before reading");
  }
}

export const isSidecar = (name: string) => SIDECARS.has(path.extname(name).toLowerCase());

/**
 * Extracts a ZIP (or KMZ) into `dest`, keeping only files the importer can
 * read (plus Shapefile companions). Paths that would escape `dest` are skipped.
 */
export function extractArchive(zipPath: string, dest: string): Promise<string[]> {
  const readable = new Set([".csv", ".tsv", ".txt", ".xlsx", ".json", ".geojson", ".geojsonl", ".geojsons", ".ndjson", ".jsonl", ".kml", ".osm", ".shp", ".gpkg", ".zip", ".kmz", ...SIDECARS]);
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zip) => {
      if (err || !zip) return reject(new Error(`The archive couldn't be opened: ${err?.message ?? "unknown error"}`));
      const out: string[] = [];
      const root = path.resolve(dest);
      zip.on("error", reject);
      zip.on("end", () => resolve(out));
      zip.on("entry", (entry: yauzl.Entry) => {
        const name = entry.fileName.replace(/\\/g, "/");
        const ext = path.extname(name).toLowerCase();
        const skip = name.endsWith("/") || name.includes("__MACOSX/") || path.basename(name).startsWith(".") || !readable.has(ext);
        const target = path.resolve(root, name);
        if (skip || !target.startsWith(root + path.sep)) return zip.readEntry();
        fs.mkdirSync(path.dirname(target), { recursive: true });
        zip.openReadStream(entry, (e, stream) => {
          if (e || !stream) return reject(e ?? new Error("Couldn't read a file in the archive"));
          const ws = fs.createWriteStream(target);
          stream.on("error", reject);
          ws.on("error", reject);
          ws.on("finish", () => {
            out.push(target);
            zip.readEntry();
          });
          stream.pipe(ws);
        });
      });
      zip.readEntry();
    });
  });
}

/** Files from an archive that become their own import jobs (sidecars travel with their .shp). */
export function importableFiles(files: string[]): string[] {
  return files.filter((f) => !isSidecar(f) && !/(^|[\\/])(readme|license|licence|metadata|config)[^\\/]*\.(txt|json|html|ya?ml)$/i.test(f));
}
