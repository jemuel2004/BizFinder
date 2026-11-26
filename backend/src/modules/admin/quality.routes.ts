import { Router } from "express";
import { sql } from "@/config/database";
import { permit, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { enqueueJob } from "@/lib/jobs/queue";
import { getSettings } from "@/lib/settings";
import { completenessBuckets } from "@/lib/stats";
import { handle } from "@/utils/http";

export const qualityRouter = Router();
const canManage = permit("quality.manage");

/** Data quality report: issues, completeness, field coverage and per-source quality. */
qualityRouter.get("/quality", permit("quality.view"), handle(async () => {
  const s = await getSettings();
  const [[fields], issues, bySource, buckets, rejections] = await Promise.all([
    sql<Record<string, number>[]>`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE phone IS NOT NULL)::int AS phone, count(*) FILTER (WHERE email IS NOT NULL)::int AS email,
             count(*) FILTER (WHERE website IS NOT NULL)::int AS website, count(*) FILTER (WHERE opening_hours IS NOT NULL)::int AS hours,
             count(*) FILTER (WHERE coalesce(street, address_full) IS NOT NULL)::int AS address, count(*) FILTER (WHERE postcode IS NOT NULL)::int AS postcode,
             count(*) FILTER (WHERE barangay_code IS NOT NULL)::int AS barangay, count(*) FILTER (WHERE city_code IS NOT NULL)::int AS city,
             count(*) FILTER (WHERE completeness < ${s["quality.incompleteBelow"]})::int AS incomplete,
             round(avg(completeness))::int AS avg_completeness
        FROM pois WHERE status = 'active'`,
    sql<{ issue: string; n: number }[]>`SELECT unnest(issues) AS issue, count(*)::int AS n FROM pois WHERE status = 'active' GROUP BY 1 ORDER BY 2 DESC`,
    sql<{ id: number; name: string; n: number; avg: number; verified: number; incomplete: number }[]>`
      SELECT s.id, s.name, count(p.id)::int AS n, coalesce(round(avg(p.completeness)), 0)::int AS avg,
             count(p.id) FILTER (WHERE p.verification = 'verified')::int AS verified,
             count(p.id) FILTER (WHERE p.completeness < ${s["quality.incompleteBelow"]})::int AS incomplete
        FROM data_sources s JOIN pois p ON p.source_id = s.id AND p.status = 'active' GROUP BY s.id ORDER BY n DESC`,
    completenessBuckets(),
    sql<{ reason: string; n: number }[]>`
      SELECT key AS reason, sum(value::int)::int AS n FROM import_jobs, jsonb_each_text(reject_reasons)
       WHERE finished_at > now() - interval '90 days' GROUP BY 1 ORDER BY 2 DESC`,
  ]);
  return { fields, issues, bySource, completeness: buckets, recentRejections: rejections, incompleteBelow: s["quality.incompleteBelow"] };
}));

/** Merges duplicates across the whole directory now (it also runs after every import, for the new records). */
qualityRouter.post("/duplicates/merge", canManage, handle(async () => {
  const user = await requireUser();
  const jobId = await enqueueJob("duplicate_scan", {}, user.id);
  await audit("duplicate.scan_started", { type: "job", id: jobId }, "Started a duplicate check of the whole directory");
  return { ok: true, jobId };
}));

/** Duplicates merged automatically: totals for the Data quality page. */
qualityRouter.get("/duplicates/summary", permit("quality.view"), handle(async () => {
  const [r] = await sql<{ total: number; last30: number; last_at: Date | null }[]>`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE reviewed_at > now() - interval '30 days')::int AS last30, max(reviewed_at) AS last_at
      FROM duplicate_pairs WHERE status = 'merged'`;
  return { merged: r.total, mergedLast30Days: r.last30, lastMergedAt: r.last_at?.toISOString() ?? null };
}));
