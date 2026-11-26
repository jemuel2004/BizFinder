import { sql } from "@/config/database";
import { mergeAllDuplicates } from "@/lib/duplicates";
import { reassignAreas } from "@/lib/geo";
import { emit } from "@/lib/events";
import { runImportJob } from "@/lib/imports/pipeline";
import { reclassifyAll, refreshKeywords } from "@/lib/reclassify";
import { refreshStats } from "@/lib/stats";
import type { JobType } from "./queue";

export type JobRecord = { id: number; type: JobType; payload: Record<string, unknown>; created_by: string | null };

/** Runs one claimed job and records how it ended. */
export async function runJob(job: JobRecord): Promise<boolean> {
  let last = 0;
  const progress = async (share: number) => {
    if (Date.now() - last < 1000) return;
    last = Date.now();
    await sql`UPDATE jobs SET progress = ${Math.min(1, Math.max(0, share))} WHERE id = ${job.id}`;
  };
  try {
    let result: unknown = {};
    switch (job.type) {
      case "import":
        await runImportJob(Number(job.payload.importJobId));
        break;
      case "refresh_stats":
        result = await refreshStats();
        break;
      case "duplicate_scan":
        result = await mergeAllDuplicates(progress);
        break;
      case "reassign_areas":
        result = await reassignAreas(progress);
        break;
      case "reclassify":
        result = job.payload.keywordsOnly
          ? { keywords: await refreshKeywords(Number(job.payload.subcategoryId) || undefined) }
          : await reclassifyAll(progress);
        await emit("pois_changed");
        break;
      default:
        throw new Error(`Unknown job type “${job.type}”`);
    }
    await sql`UPDATE jobs SET status = 'completed', progress = 1, finished_at = now(), result = ${sql.json(result as never)} WHERE id = ${job.id}`;
    return true;
  } catch (err) {
    console.error(`[worker] job ${job.id} (${job.type}) failed:`, err);
    await sql`UPDATE jobs SET status = 'failed', finished_at = now(), message = ${(err as Error).message?.slice(0, 500) ?? "Failed"} WHERE id = ${job.id}`;
    return false;
  }
}
