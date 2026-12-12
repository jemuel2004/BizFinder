/**
 * Copies this BizFinder database (backend/.env.local DATABASE_URL) into another, empty PostgreSQL
 * database, for example a new Neon project, so a deployment starts with every place, boundary,
 * statistic, setting, logo and photo already in place.
 *
 *   npm run db:copy -- "postgresql://user:password@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
 *
 * Uses pg_dump and pg_restore (the local PostgreSQL in .local/, or any on the PATH; version 18 or
 * newer to match the dump). Left out: sign-in sessions, sign-in attempts, finished background jobs
 * and import scratch rows. Afterwards, accounts that still use the public demo password are locked:
 * administrators get a new temporary password (printed once, to be changed at the first sign-in),
 * other demo accounts are suspended until an administrator resets them in Users & roles.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { databaseUrl } from "@/config/database";
import { hashPassword, temporaryPassword, verifyPassword } from "@/lib/auth/password";

const DEMO_PASSWORD = "BizFinder#2026";
// spatial_ref_sys belongs to PostGIS, which fills it on the target.
const SKIP_DATA = ["sessions", "login_attempts", "login_failures", "email_codes", "oauth_states", "import_seen", "jobs", "spatial_ref_sys"];

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

/** pg_dump / pg_restore: the copy of PostgreSQL that `npm run setup` installed, else the PATH. */
function tool(name: string) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const local = path.resolve(process.cwd(), "..", ".local", "pgsql", "bin", exe);
  return fs.existsSync(local) ? local : exe;
}

function run(cmd: string, args: string[], label: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "inherit", "pipe"] });
    let errors = "";
    child.stderr.on("data", (d: Buffer) => {
      errors += d.toString();
    });
    child.on("error", (err) => reject(new Error(`${label}: ${err.message}. Is PostgreSQL 18 installed (npm run setup)?`)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${label} failed (exit ${code}):\n${errors.trim().split("\n").slice(-12).join("\n")}`))));
  });
}

/** For pg_dump/pg_restore (libpq): Neon's direct address, keeping libpq's own options. */
function libpqUrl(raw: string) {
  const url = new URL(raw);
  url.hostname = url.hostname.replace("-pooler.", ".");
  if (!url.searchParams.has("sslmode") && !/^(localhost|127\.0\.0\.1|::1)$/.test(url.hostname)) url.searchParams.set("sslmode", "require");
  return url.toString();
}

async function main() {
  const target = process.argv.slice(2).find((a) => /^postgres(ql)?:\/\//.test(a));
  if (!target) fail('Give the target database: npm run db:copy -- "postgresql://…"');
  const source = process.env.DATABASE_URL;
  if (!source) fail("DATABASE_URL (the source) is not set. Run this from the project, where backend/.env.local has it.");
  const src = new URL(source);
  const dst = new URL(target);
  if (src.hostname === dst.hostname && src.port === dst.port && src.pathname === dst.pathname) fail("The target is the same database as the source.");

  console.log(`Copying ${src.hostname}${src.pathname} → ${dst.hostname}${dst.pathname}`);
  const db = postgres(databaseUrl(target), { max: 1, onnotice: () => {}, connect_timeout: 30 });
  try {
    const [{ version }] = await db<{ version: number }[]>`SELECT current_setting('server_version_num')::int AS version`;
    if (version < 180000) fail(`The target runs PostgreSQL ${Math.floor(version / 10000)}. Create the Neon project with PostgreSQL 18 (the version of your local database).`);
    const [existing] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('pois', 'users', 'schema_migrations')`;
    if (existing.n > 0) fail("The target database already has BizFinder tables. Use a new, empty database (in Neon: a new project, or a new database in Databases).");
    for (const ext of ["postgis", "pg_trgm", "unaccent", "citext"]) await db.unsafe(`CREATE EXTENSION IF NOT EXISTS ${ext}`);
  } catch (err) {
    await db.end({ timeout: 2 });
    fail(`Can't use the target database: ${(err as Error).message}`);
  }

  const file = path.join(os.tmpdir(), `bizfinder-${Date.now()}.dump`);
  try {
    process.stdout.write("1/3 Reading the local database… ");
    await run(tool("pg_dump"), [
      `--dbname=${libpqUrl(source)}`, "--format=custom", "--no-owner", "--no-privileges", "--compress=6", `--file=${file}`,
      ...SKIP_DATA.map((t) => `--exclude-table-data=public.${t}`),
    ], "pg_dump");
    console.log(`done (${(fs.statSync(file).size / 1048576).toFixed(0)} MB compressed)`);

    process.stdout.write("2/3 Writing it to the target (a few minutes)… ");
    await run(tool("pg_restore"), [`--dbname=${libpqUrl(target)}`, "--no-owner", "--no-privileges", "--no-comments", "--jobs=2", "--exit-on-error", file], "pg_restore");
    console.log("done");

    process.stdout.write("3/3 Preparing it for use… ");
    await db`ANALYZE`;
    const users = await db<{ id: string; email: string; role: string; password_hash: string }[]>`SELECT id, email, role, password_hash FROM users WHERE status = 'active'`;
    const secured: string[] = [];
    let adminPassword: { email: string; password: string } | null = null;
    for (const u of users) {
      if (!(await verifyPassword(DEMO_PASSWORD, u.password_hash))) continue;
      const password = temporaryPassword();
      if (u.role === "admin" && !adminPassword) {
        await db`UPDATE users SET password_hash = ${await hashPassword(password)}, must_change_password = true, password_changed_at = now() WHERE id = ${u.id}`;
        adminPassword = { email: u.email, password };
      } else {
        await db`UPDATE users SET password_hash = ${await hashPassword(password)}, status = 'suspended', must_change_password = true WHERE id = ${u.id}`;
        secured.push(u.email);
      }
    }
    const [stats] = await db<{ places: number; size: string }[]>`
      SELECT (SELECT count(*) FROM pois WHERE status = 'active')::int AS places, pg_size_pretty(pg_database_size(current_database())) AS size`;
    console.log("done\n");
    console.log(`✔ ${stats.places.toLocaleString("en-PH")} places copied; the database now uses ${stats.size}.`);
    if (adminPassword) {
      console.log(`\n  Sign in as ${adminPassword.email} with this temporary password (shown once):\n\n      ${adminPassword.password}\n\n  You'll choose your own password right after signing in.`);
    }
    if (secured.length) console.log(`\n  Suspended until an administrator resets them (they used the public demo password): ${secured.join(", ")}`);
    console.log("");
  } finally {
    fs.rmSync(file, { force: true });
    await db.end({ timeout: 5 });
  }
}

main().catch((err) => fail((err as Error).message));
