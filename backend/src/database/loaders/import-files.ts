/**
 * Imports local files or whole folders from the command line, through the same
 * pipeline as the admin console. Useful for very large or many files.
 *
 *   npm run import -w backend -- ./data/hospitals.csv ./data/schools.xlsx
 *   npm run import -w backend -- ./exports/ --source "DOH Health Facilities" --kind government
 *   npm run import -w backend -- ./snapshot.zip --source "My Source" --snapshot --label "June 2026"
 *
 * Options: --source <name> (created when new), --kind <openstreetmap|government|commercial|community|other>,
 *          --snapshot (the files are the source's complete data), --label <text>, --parallel <n>.
 */
import fs from "node:fs";
import path from "node:path";
import { IMPORT_EXTENSIONS, SOURCE_KINDS, type SourceKind } from "@bizfinder/shared/constants";
import { formatDuration, formatNumber } from "@bizfinder/shared/format";
import { sql } from "@/config/database";
import { createBatch } from "@/lib/imports/batches";
import { runBatchInline } from "@/lib/imports/runner";
import { refreshStats } from "@/lib/stats";

function collect(p: string, out: string[]) {
  const stat = fs.statSync(p);
  if (stat.isDirectory()) for (const f of fs.readdirSync(p)) collect(path.join(p, f), out);
  else if (IMPORT_EXTENSIONS.includes(path.extname(p).toLowerCase())) out.push(p);
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const flags = new Set(["--source", "--kind", "--label", "--parallel"]);
  const paths = args.filter((a, i) => !a.startsWith("--") && !flags.has(args[i - 1] ?? ""));
  if (!paths.length) {
    console.log("Usage: npm run import -w backend -- <files or folders> [--source <name>] [--kind government] [--snapshot] [--label <text>]");
    process.exitCode = 1;
    return;
  }
  const files: string[] = [];
  for (const p of paths) {
    if (!fs.existsSync(p)) throw new Error(`Not found: ${p}`);
    collect(p, files);
  }
  if (!files.length) throw new Error("No importable files were found.");
  const kind = (opt("kind") ?? "other") as SourceKind;
  if (!SOURCE_KINDS.includes(kind)) throw new Error(`--kind must be one of ${SOURCE_KINDS.join(", ")}`);
  const sourceName = opt("source");
  let sourceId: number | null = null;
  if (sourceName) {
    const [existing] = await sql<{ id: number }[]>`SELECT id FROM data_sources WHERE lower(name) = lower(${sourceName})`;
    sourceId = existing?.id ?? null;
  }
  const started = Date.now();
  const { batchId, label } = await createBatch({
    sourceId,
    newSource: sourceName && !sourceId ? { name: sourceName, kind } : null,
    localFiles: files,
    isFullSnapshot: args.includes("--snapshot"),
    label: opt("label") ?? null,
    createdBy: null,
    enqueue: false,
  });
  console.log(`Importing ${files.length} file(s) as batch #${batchId} “${label}”…`);
  const batch = await runBatchInline(batchId, { concurrency: Number(opt("parallel") ?? 2) });
  await refreshStats();
  const t = batch.totals;
  console.log(`\n${batch.status.replace(/_/g, " ")} in ${formatDuration(Date.now() - started)}: ${formatNumber(t.inserted)} new, ${formatNumber(t.updated)} updated, ${formatNumber(t.unchanged)} unchanged, ${formatNumber(t.duplicates)} duplicates, ${formatNumber(t.rejected)} rejected.`);
}

main()
  .catch((err) => {
    console.error(`\n${err.message ?? err}`);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
