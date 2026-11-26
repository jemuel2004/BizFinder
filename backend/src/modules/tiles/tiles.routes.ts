import { Router, type Request, type Response } from "express";
import { readFilters } from "@/lib/pois";
import { getSettings } from "@/lib/settings";
import { getCachedTile, renderAreaTile, renderHeatTile, renderPoiTile, setCachedTile, type TileLevel } from "@/lib/tiles";
import { handle, int, notFound, queryRecord } from "@/utils/http";

export const tilesRouter = Router();

function tileParams(req: Request) {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(String(req.params.y).replace(/\.(mvt|pbf)$/, ""));
  const max = 2 ** z;
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 22 || x < 0 || y < 0 || x >= max || y >= max) throw notFound("No such tile.");
  return { z, x, y };
}

function send(res: Response, buf: Buffer) {
  res.setHeader("Content-Type", "application/vnd.mapbox-vector-tile");
  res.setHeader("Cache-Control", "public, max-age=600");
  if (!buf.length) res.status(204).end();
  else res.end(buf);
}

async function cached(key: string, render: () => Promise<Buffer>) {
  const hit = getCachedTile(key);
  if (hit) return hit;
  const buf = await render();
  setCachedTile(key, buf);
  return buf;
}

tilesRouter.get("/tiles/pois/:z/:x/:y", handle(async (req, res) => {
  const { z, x, y } = tileParams(req);
  const groupUntil = (await getSettings())["map.clusterMaxZoom"];
  const buf = await cached(`pois:${req.originalUrl}`, () => renderPoiTile(z, x, y, readFilters(queryRecord(req)), groupUntil));
  send(res, buf);
}));

tilesRouter.get("/tiles/heat/:z/:x/:y", handle(async (req, res) => {
  const { z, x, y } = tileParams(req);
  const buf = await cached(`heat:${req.originalUrl}`, () => renderHeatTile(z, x, y, readFilters(queryRecord(req))));
  send(res, buf);
}));

tilesRouter.get("/tiles/areas/:level/:z/:x/:y", handle(async (req, res) => {
  const level = String(req.params.level) as TileLevel;
  if (!["region", "province", "city", "barangay"].includes(level)) throw notFound("No such layer.");
  const { z, x, y } = tileParams(req);
  if (level === "barangay" && z < 10) return send(res, Buffer.alloc(0));
  const cat = int(queryRecord(req).cat, 0) || null;
  const buf = await cached(`areas:${req.originalUrl}`, () => renderAreaTile(level, z, x, y, cat));
  send(res, buf);
}));
