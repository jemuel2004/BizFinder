import fs from "node:fs";
import { Router } from "express";
import { z } from "zod";
import { MAPPING_FIELDS, SOURCE_KINDS } from "@bizfinder/shared/constants";
import { permit, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { cancelBatch, createBatch, retryJob } from "@/lib/imports/batches";
import { completeUpload, createUpload, discardUpload, uploadStatus, writeChunk } from "@/lib/imports/uploads";
import { storage } from "@/lib/storage";
import { HOT_DATASETS, hotUrl } from "@/database/loaders/hot-datasets";
import { handle, int, intParam, notFound, parseBody, queryRecord, uuidParam } from "@/utils/http";
import { getBatch, getJob, listBatches } from "./imports.service";

export const importsRouter = Router();
const canImport = permit("imports.manage");

// --- Chunked uploads --------------------------------------------------------------

importsRouter.post("/uploads", canImport, handle(async (req) => {
  const user = await requireUser();
  const body = parseBody(z.object({ fileName: z.string().min(1).max(300), size: z.number().int().positive() }), req);
  return createUpload(body.fileName, body.size, user.id);
}));

importsRouter.get("/uploads/:id", canImport, handle(async (req) => uploadStatus(uuidParam(req))));

importsRouter.put("/uploads/:id/chunks/:index", canImport, handle(async (req) => writeChunk(uuidParam(req), Number(req.params.index), req)));

importsRouter.post("/uploads/:id/complete", canImport, handle(async (req) => completeUpload(uuidParam(req))));

importsRouter.delete("/uploads/:id", canImport, handle(async (req) => {
  await discardUpload(uuidParam(req));
  return { ok: true };
}));

// --- Batches ------------------------------------------------------------------------

const batchSchema = z.object({
  label: z.string().trim().max(160).optional().nullable(),
  sourceId: z.number().int().positive().optional().nullable(),
  newSource: z.object({
    name: z.string().trim().min(2, "Name the new source").max(120),
    kind: z.enum(SOURCE_KINDS),
    license: z.string().trim().max(120).optional().nullable(),
    attribution: z.string().trim().max(400).optional().nullable(),
    homepageUrl: z.string().trim().max(300).optional().nullable(),
  }).optional().nullable(),
  isFullSnapshot: z.boolean().default(false),
  uploadIds: z.array(z.string().uuid()).max(500).default([]),
  urls: z.array(z.string().trim().max(2000)).max(50).default([]),
});

importsRouter.post("/imports", canImport, handle(async (req) => {
  const user = await requireUser();
  const body = parseBody(batchSchema, req);
  const result = await createBatch({ ...body, createdBy: user.id });
  await audit("import.started", { type: "import_batch", id: result.batchId }, `Started import “${result.label}” (${result.jobIds.length} file${result.jobIds.length === 1 ? "" : "s"})`, { files: result.jobIds.length });
  return result;
}));

importsRouter.get("/imports", canImport, handle(async (req) => {
  const q = queryRecord(req);
  const limit = int(q.limit, 25, 1, 100);
  const page = int(q.page, 1, 1, 1000);
  return { items: await listBatches(limit, (page - 1) * limit, int(q.source, 0) || null), page };
}));

/** One-click imports of the HOT OpenStreetMap exports for the Philippines (always the latest weekly snapshot). */
/** Live OpenStreetMap queries through the Overpass API (public servers are busy at times; the download retries). */
const OVERPASS = "https://overpass-api.de/api/interpreter?data=";
const overpassPreset = (key: string, label: string, description: string, filter: string) => ({
  key, label, description, recommended: false,
  url: OVERPASS + encodeURIComponent(`[out:json][timeout:600];area["ISO3166-1"="PH"][admin_level=2]->.ph;(${filter});out center tags;`),
});

importsRouter.get("/imports/presets", canImport, handle(async () => ({
  items: [
    ...HOT_DATASETS.map((d) => ({ key: d.key, label: d.label, url: hotUrl(d.key), recommended: d.core, description: d.description })),
    overpassPreset("osm_parks", "Parks & recreation (Overpass)", "Named parks, plazas, playgrounds, sports centres and nature reserves, live from OpenStreetMap.",
      'nwr["leisure"~"^(park|garden|playground|sports_centre|stadium|fitness_centre|swimming_pool|golf_course|nature_reserve)$"]["name"](area.ph);'),
    overpassPreset("osm_transit", "Train stations & terminals (Overpass)", "Railway stations and halts, and public transport stations, live from OpenStreetMap.",
      'nwr["railway"~"^(station|halt)$"]["name"](area.ph);nwr["public_transport"="station"]["name"](area.ph);'),
    overpassPreset("osm_contacts", "Contact details for places (Overpass)", "Places with a phone, website or email in OpenStreetMap, to enrich records with contact information.",
      'nwr["name"]["phone"](area.ph);nwr["name"]["website"](area.ph);nwr["name"]["contact:phone"](area.ph);'),
  ],
})));

importsRouter.get("/imports/:id", canImport, handle(async (req) => {
  const batch = await getBatch(intParam(req));
  if (!batch) throw notFound("That import doesn't exist.");
  return batch;
}));

importsRouter.post("/imports/:id/cancel", canImport, handle(async (req) => {
  const id = intParam(req);
  await cancelBatch(id);
  await audit("import.cancelled", { type: "import_batch", id }, "Cancelled an import");
  return { ok: true };
}));

// --- Jobs (files) --------------------------------------------------------------------

importsRouter.get("/import-jobs/:id", canImport, handle(async (req) => {
  const found = await getJob(intParam(req));
  if (!found) throw notFound("That file doesn't exist.");
  return found.job;
}));

const mappingSchema = z.object({
  mapping: z.record(z.enum(Object.keys(MAPPING_FIELDS) as [keyof typeof MAPPING_FIELDS, ...(keyof typeof MAPPING_FIELDS)[]]), z.string().max(300)).optional().nullable(),
});

importsRouter.post("/import-jobs/:id/retry", canImport, handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const { mapping } = parseBody(mappingSchema, req);
  const clean = mapping ? Object.fromEntries(Object.entries(mapping).filter(([, v]) => v)) : null;
  await retryJob(id, clean, user.id);
  await audit("import.retried", { type: "import_job", id }, clean ? "Ran a file again with a chosen column mapping" : "Ran a file again", { mapping: clean });
  return { ok: true };
}));

importsRouter.get("/import-jobs/:id/errors.csv", canImport, handle(async (req, res) => {
  const found = await getJob(intParam(req));
  if (!found?.errorReportKey || !storage.exists(found.errorReportKey)) throw notFound("There is no error report for this file.");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="import-${found.job.id}-errors.csv"`);
  fs.createReadStream(storage.path(found.errorReportKey)).pipe(res);
  return undefined;
}));
