import { Router } from "express";
import { can } from "@bizfinder/shared/permissions";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { streamExport, type ExportFormat } from "@/lib/exports";
import { readFilters } from "@/lib/pois";
import { getSettings } from "@/lib/settings";
import { forbidden, handle, notFound, queryRecord } from "@/utils/http";

export const exportsRouter = Router();

/**
 * GET /api/exports/pois.csv | .xlsx | .geojson with the directory filters.
 * Visitors get up to the public limit (when enabled); staff with export
 * permission get up to the staff limit, including hidden and archived records.
 */
exportsRouter.get("/exports/:file", handle(async (req, res) => {
  const m = String(req.params.file).match(/^pois\.(csv|xlsx|geojson)$/);
  if (!m) throw notFound("Unknown export.");
  const format = m[1] as ExportFormat;
  const s = await getSettings();
  const user = await getCurrentUser();
  const staff = !!user && can(user.role, "exports.run") && queryRecord(req).scope === "staff";
  if (!staff && !s["directory.publicExport"]) throw forbidden("Downloads are turned off for visitors.");
  const q = queryRecord(req);
  const limit = staff ? s["exports.maxRows"] : s["directory.publicExportLimit"];
  const count = await streamExport(res, format, readFilters(q, staff), { staff, limit, fileBase: "bizfinder-places" });
  if (staff) await audit("export.pois", { type: "export" }, `Exported ${count.toLocaleString()} places as ${format.toUpperCase()}`, { filters: q, count, format });
  return undefined;
}));
