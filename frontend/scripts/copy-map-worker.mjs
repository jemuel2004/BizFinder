// MapLibre GL loads its web worker from a URL at runtime, which bundlers can't
// follow. Serve the worker from /vendor so it always matches the installed version.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = process.cwd();
const pkgDir = path.dirname(createRequire(path.join(root, "package.json")).resolve("maplibre-gl/package.json"));
const from = path.join(pkgDir, "dist", "maplibre-gl-worker.mjs");
const toDir = path.join(root, "public", "vendor");
fs.mkdirSync(toDir, { recursive: true });
if (fs.existsSync(from)) fs.copyFileSync(from, path.join(toDir, "maplibre-gl-worker.mjs"));
else console.warn("maplibre-gl worker not found at", from);
