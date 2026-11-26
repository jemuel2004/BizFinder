import { Router } from "express";
import type { Dashboard } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { permit } from "@/lib/auth";
import { localWorker } from "@/lib/jobs/worker";
import { getSettings } from "@/lib/settings";
import { areaStats, categoryStats } from "@/lib/stats";
import { handle } from "@/utils/http";
import { listBatches } from "./imports.service";

export const dashboardRouter = Router();

/** Queue sizes for the console's navigation badges (cheap enough for every page). */
dashboardRouter.get("/counts", permit("dashboard.view"), handle(async () => {
  const [r] = await sql<{ corrections: number }[]>`SELECT count(*)::int AS corrections FROM poi_reports WHERE status = 'pending'`;
  return r;
}));

dashboardRouter.get("/dashboard", permit("dashboard.view"), handle(async (): Promise<Dashboard> => {
  const s = await getSettings();
  const [[t], byCategory, byRegion, provinces, cities, latestImports, months, [w]] = await Promise.all([
    sql<Record<string, number>[]>`
      SELECT count(*) FILTER (WHERE status <> 'merged')::int AS imported,
             count(*) FILTER (WHERE status = 'active')::int AS active,
             count(*) FILTER (WHERE status = 'hidden')::int AS hidden,
             count(*) FILTER (WHERE status = 'archived')::int AS archived,
             count(*) FILTER (WHERE status = 'active' AND completeness < ${s["quality.incompleteBelow"]})::int AS incomplete,
             count(*) FILTER (WHERE status = 'active' AND verification IN ('needs_review', 'flagged'))::int AS needs_review,
             count(*) FILTER (WHERE status = 'active' AND verification = 'verified')::int AS verified,
             count(*) FILTER (WHERE status = 'active' AND 'unclassified' = ANY(issues))::int AS unclassified,
             count(*) FILTER (WHERE status = 'active' AND presence = 'missing')::int AS missing,
             (SELECT count(*) FROM duplicate_pairs WHERE status = 'merged')::int AS duplicates,
             (SELECT count(*) FROM poi_reports WHERE status = 'pending')::int AS corrections
        FROM pois`,
    categoryStats(),
    areaStats("region"),
    areaStats("province"),
    areaStats("city"),
    listBatches(5),
    sql<{ month: string; n: number }[]>`
      SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'Asia/Manila'), 'YYYY-MM') AS month, count(*)::int AS n
        FROM pois WHERE created_at > now() - interval '12 months' GROUP BY 1 ORDER BY 1`,
    sql<{ last: Date | null; queued: number; running: number }[]>`
      SELECT (SELECT max(updated_at) FROM system_settings WHERE key LIKE 'worker:%') AS last,
             (SELECT count(*) FROM jobs WHERE status = 'queued')::int AS queued,
             (SELECT count(*) FROM jobs WHERE status = 'running')::int AS running`,
  ]);
  return {
    totals: {
      imported: t.imported, active: t.active, hidden: t.hidden, archived: t.archived, incomplete: t.incomplete,
      duplicatesMerged: t.duplicates, needsReview: t.needs_review, verified: t.verified, correctionsPending: t.corrections,
      unclassified: t.unclassified, missingInLatest: t.missing,
    },
    byCategory,
    byRegion,
    topProvinces: provinces.slice(0, 10),
    topCities: cities.slice(0, 10),
    latestImports,
    addedByMonth: months.map((m) => ({ month: m.month, count: m.n })),
    // A worker inside this API process (WORKER=embedded) is online whenever the API is; it only writes heartbeats while busy.
    worker: { online: !!localWorker() || (!!w.last && Date.now() - w.last.getTime() < 90_000), lastSeen: w.last?.toISOString() ?? null, queued: w.queued, running: w.running },
  };
}));
