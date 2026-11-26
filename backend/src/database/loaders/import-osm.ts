/**
 * Loads OpenStreetMap places for the whole Philippines from the weekly exports
 * of the Humanitarian OpenStreetMap Team (HOT) on HDX, through the same import
 * pipeline as uploads (classification, area matching, duplicate checks).
 *
 *   npm run data:osm -w backend                  points of interest, airports, ports, cultural places
 *   npm run data:osm -w backend -- --all         also health, education and financial exports
 *   npm run data:osm -w backend -- --fresh       download again even if a recent copy is cached
 *   npm run data:osm -w backend -- --only=airports,sea_ports
 *
 * Imports into the "OpenStreetMap (HOT export)" source as a full snapshot, so
 * places removed from OpenStreetMap since the last run are flagged for review.
 * Data © OpenStreetMap contributors, ODbL 1.0.
 */
import fs from "node:fs";
import path from "node:path";
import { formatBytes, formatDuration, formatNumber } from "@bizfinder/shared/format";
import { sql } from "@/config/database";
import { createBatch } from "@/lib/imports/batches";
import { runBatchInline } from "@/lib/imports/runner";
import { refreshStats } from "@/lib/stats";
import { OSM_SOURCE, seedSources } from "../seed";
import { HOT_DATASETS, hotUrl } from "./hot-datasets";
import { CACHE_DIR, downloadFile } from "./util";

async function main() {
  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const fresh = args.includes("--fresh");
  const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",").filter(Boolean);
  const datasets = HOT_DATASETS.filter((d) => (only ? only.includes(d.key) : all || d.core));
  if (!datasets.length) throw new Error(`Nothing to import. Datasets: ${HOT_DATASETS.map((d) => d.key).join(", ")}`);
  const started = Date.now();

  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM subcategories`;
  if (!n) throw new Error("Run `npm run db:seed -w backend` first (the category taxonomy is empty).");
  await seedSources();
  const [source] = await sql<{ id: number }[]>`SELECT id FROM data_sources WHERE slug = ${OSM_SOURCE.slug}`;

  const dir = path.join(CACHE_DIR, "osm");
  const files: string[] = [];
  for (const d of datasets) {
    const dest = path.join(dir, `${d.key}.zip`);
    const recent = fs.existsSync(dest) && Date.now() - fs.statSync(dest).mtimeMs < 7 * 86_400_000;
    if (recent && !fresh) console.log(`${d.label}: using the copy downloaded ${new Date(fs.statSync(dest).mtime).toLocaleDateString()}`);
    else {
      let last = 0;
      process.stdout.write(`${d.label}: downloading…`);
      await downloadFile(hotUrl(d.key), dest, {
        onProgress: (bytes, total) => {
          if (Date.now() - last < 1000) return;
          last = Date.now();
          process.stdout.write(`\r${d.label}: downloading ${formatBytes(bytes)}${total ? ` of ${formatBytes(total)}` : ""}   `);
        },
      });
      process.stdout.write(`\r${d.label}: downloaded ${formatBytes(fs.statSync(dest).size)}            \n`);
    }
    files.push(dest);
  }

  const { batchId, label } = await createBatch({
    sourceId: source.id,
    localFiles: files,
    isFullSnapshot: !only,
    label: `OpenStreetMap Philippines · ${new Date().toLocaleDateString("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" })}`,
    createdBy: null,
    enqueue: false,
  });
  console.log(`\nImporting batch #${batchId} “${label}”…`);
  // One file at a time, points of interest first: the exports overlap (the same OpenStreetMap
  // object can be in two of them) and the first file in a snapshot owns a shared record.
  const batch = await runBatchInline(batchId, { concurrency: 1 });
  console.log("Refreshing statistics…");
  await refreshStats();
  const t = batch.totals;
  console.log(`\nBatch ${batch.status.replace(/_/g, " ")} in ${formatDuration(Date.now() - started)}:`);
  console.log(`  ${formatNumber(t.rowsRead)} rows read · ${formatNumber(t.inserted)} new · ${formatNumber(t.updated)} updated · ${formatNumber(t.unchanged)} unchanged · ${formatNumber(t.duplicates)} duplicates · ${formatNumber(t.rejected)} rejected`);
  const [{ total }] = await sql<{ total: number }[]>`SELECT count(*)::int AS total FROM pois WHERE status = 'active'`;
  console.log(`  The directory now has ${formatNumber(total)} active places.`);
}

main()
  .catch((err) => {
    console.error(`\n${err.message ?? err}`);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
