/**
 * Applies pending SQL migrations from src/database/migrations (or MIGRATIONS_DIR)
 * in filename order. Each file runs in its own transaction and is recorded in
 * schema_migrations, so running it again is safe.
 */
import fs from "node:fs";
import path from "node:path";
import { sql } from "@/config/database";

const dir = path.resolve(process.env.MIGRATIONS_DIR ?? path.join(process.cwd(), "src", "database", "migrations"));

export async function migrate() {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const applied = new Set((await sql<{ version: string }[]>`SELECT version FROM schema_migrations`).map((r) => r.version));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const content = fs.readFileSync(path.join(dir, file), "utf8");
    process.stdout.write(`Applying ${file}… `);
    await sql.begin(async (tx) => {
      await tx.unsafe(content);
      await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
    });
    console.log("done");
    count++;
  }
  console.log(count === 0 ? "Database is up to date." : `Applied ${count} migration(s).`);
}

// Run directly (npm run db:migrate) rather than imported.
if (/migrate\.(ts|js)$/.test(process.argv[1] ?? "")) {
  migrate()
    .catch((err) => {
      console.error(`\nMigration failed: ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => sql.end({ timeout: 5 }));
}
