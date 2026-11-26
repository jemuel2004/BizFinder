/**
 * BizFinder background worker as its own process: imports, statistics refreshes, duplicate scans and
 * area reassignment (see lib/jobs/worker.ts). On hosts without background workers, set WORKER=embedded
 * for the API instead and don't start this.
 *
 *   npm run worker:dev -w backend   (npm run dev starts it with the API)
 *   npm run worker -w backend       (production, after npm run build)
 */
import { closeDatabase, waitForDatabase } from "@/config/database";
import { startWorker } from "@/lib/jobs/worker";

async function main() {
  await waitForDatabase("worker");
  const worker = await startWorker({ embedded: false, listen: process.env.DATABASE_LISTEN !== "false" });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, async () => {
      console.log(`[worker] ${signal} received, stopping`);
      await worker.stop();
      await closeDatabase();
      process.exit(0);
    });
  }
}

process.on("unhandledRejection", (reason) => {
  console.error("[worker] unhandled promise rejection:", reason instanceof Error ? reason.stack : reason);
});
process.on("uncaughtException", (err) => {
  console.error("[worker] uncaught exception:", err.stack ?? err);
  if (process.env.NODE_ENV === "production") process.exit(1);
});

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
