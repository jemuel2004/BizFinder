#!/usr/bin/env node
/**
 * Project-local PostgreSQL + PostGIS for development on Windows.
 *
 * Builds a self-contained server under .local/ from an installed PostgreSQL
 * (16–18) plus the official OSGeo PostGIS bundle, so no admin rights are needed
 * and any system-wide PostgreSQL service is left untouched.
 *
 *   npm run db:setup -w backend    copy binaries, add PostGIS, create cluster and database
 *   npm run db:start -w backend    start in the background without a window (no-op when running)
 *   node src/database/local-db.mjs ensure   start only if the local cluster exists (used by predev)
 *   npm run db:stop -w backend     stop the server
 *   npm run db:status -w backend   print status
 *   npm run db:psql -w backend     open psql as the app user
 *
 * Environment overrides:
 *   PG_INSTALL_DIR      PostgreSQL install to copy from (default: newest of C:\Program Files\PostgreSQL\18,17,16).
 *                       A folder that already contains PostGIS (lib\postgis-3.dll) skips the download.
 *   POSTGIS_BUNDLE_DIR  an already extracted postgis-bundle folder (skips the download)
 *   LOCAL_PG_PORT       port for the local server (default 5434)
 *
 * On macOS and Linux, use your own PostgreSQL with PostGIS (or Docker) and set
 * DATABASE_URL in backend/.env.local instead.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = path.resolve(BACKEND, "..");
const LOCAL = path.join(ROOT, ".local");
const PGHOME = path.join(LOCAL, "pgsql");
const PGDATA = path.join(LOCAL, "pgdata");
const LOGFILE = path.join(LOCAL, "postgres.log");
const SECRETS = path.join(LOCAL, "credentials.json");
const PORT = Number(process.env.LOCAL_PG_PORT || 5434);
const DB = "bizfinder";

const POSTGIS = {
  18: "https://download.osgeo.org/postgis/windows/pg18/postgis-bundle-pg18-3.6.2x64.zip",
  17: "https://download.osgeo.org/postgis/windows/pg17/postgis-bundle-pg17-3.6.2x64.zip",
  16: "https://download.osgeo.org/postgis/windows/pg16/postgis-bundle-pg16-3.6.2x64.zip",
};

const isWindows = process.platform === "win32";
const bin = (name) => path.join(PGHOME, "bin", isWindows ? `${name}.exe` : name);

function findPgSource() {
  if (process.env.PG_INSTALL_DIR) return process.env.PG_INSTALL_DIR;
  for (const v of [18, 17, 16]) {
    const dir = `C:\\Program Files\\PostgreSQL\\${v}`;
    if (fs.existsSync(path.join(dir, "bin", "postgres.exe"))) return dir;
  }
  return "C:\\Program Files\\PostgreSQL\\18";
}

function pgMajor(dir) {
  const res = spawnSync(path.join(dir, "bin", "postgres.exe"), ["--version"], { encoding: "utf8" });
  const m = res.stdout?.match(/(\d+)\.\d+/);
  return m ? Number(m[1]) : 18;
}

function serverEnv() {
  const share = path.join(PGHOME, "share", "contrib");
  const postgisDir = fs.existsSync(share) ? fs.readdirSync(share).find((n) => n.startsWith("postgis-")) : undefined;
  const projDir = postgisDir ? path.join(share, postgisDir, "proj") : "";
  return {
    ...process.env,
    PATH: `${path.join(PGHOME, "bin")}${path.delimiter}${process.env.PATH}`,
    ...(projDir ? { PROJ_LIB: projDir, PROJ_DATA: projDir } : {}),
    GDAL_DATA: path.join(PGHOME, "gdal-data"),
  };
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: "inherit", env: serverEnv(), ...opts });
  if (res.status !== 0 && !opts.allowFail) throw new Error(`${path.basename(cmd)} ${args.join(" ")} exited with ${res.status}`);
  return res;
}

const readSecrets = () => (fs.existsSync(SECRETS) ? JSON.parse(fs.readFileSync(SECRETS, "utf8")) : null);
const clusterExists = () => fs.existsSync(path.join(PGDATA, "PG_VERSION"));

function isRunning() {
  if (!clusterExists() || !fs.existsSync(bin("pg_ctl"))) return false;
  return spawnSync(bin("pg_ctl"), ["status", "-D", PGDATA], { env: serverEnv() }).status === 0;
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

/** OSGeo moves a bundle into archive/ once a newer one is published, so the pinned version is looked up in both places. */
async function bundleUrl(url) {
  for (const candidate of [url, url.replace(/\/([^/]+)$/, "/archive/$1")]) {
    const res = await fetch(candidate, { method: "HEAD" }).catch(() => null);
    if (res?.ok) return candidate;
  }
  return url;
}

async function preparePostgis(major) {
  if (fs.existsSync(path.join(PGHOME, "lib", "postgis-3.dll"))) return;
  let bundleDir = process.env.POSTGIS_BUNDLE_DIR;
  if (!bundleDir) {
    if (!POSTGIS[major]) throw new Error(`No PostGIS bundle known for PostgreSQL ${major}. Set POSTGIS_BUNDLE_DIR.`);
    const url = await bundleUrl(POSTGIS[major]);
    const dlDir = path.join(LOCAL, "downloads");
    fs.mkdirSync(dlDir, { recursive: true });
    const zip = path.join(dlDir, path.basename(url));
    if (!fs.existsSync(zip)) {
      console.log("Downloading the PostGIS bundle (about 120 MB, once)…");
      await download(url, zip);
    }
    const md5 = await fetch(`${url}.md5`);
    const expected = md5.ok ? (await md5.text()).split(/\s+/)[0].trim().toLowerCase() : "";
    const actual = createHash("md5").update(fs.readFileSync(zip)).digest("hex");
    if (expected && expected !== actual) {
      fs.rmSync(zip);
      throw new Error(`PostGIS bundle checksum mismatch (expected ${expected}, got ${actual}). Run setup again.`);
    }
    const extractDir = path.join(dlDir, "postgis");
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    // Windows' bundled bsdtar extracts .zip; Git Bash's GNU tar cannot.
    run("C:\\Windows\\System32\\tar.exe", ["-xf", zip, "-C", extractDir]);
    const inner = fs.readdirSync(extractDir).find((n) => n.startsWith("postgis-bundle"));
    bundleDir = inner ? path.join(extractDir, inner) : extractDir;
  }
  console.log(`Adding PostGIS from ${bundleDir}`);
  for (const part of ["bin", "lib", "share", "gdal-data", "utils"]) {
    const from = path.join(bundleDir, part);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(PGHOME, part), { recursive: true, force: true });
  }
}

function upsertEnvFile(values) {
  const envPath = path.join(BACKEND, ".env.local");
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : fs.readFileSync(path.join(BACKEND, ".env.example"), "utf8");
  const lines = existing.split(/\r?\n/);
  for (const [key, value] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.startsWith(`${key}=`));
    if (i >= 0) lines[i] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  fs.writeFileSync(envPath, lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n");
}

async function setup() {
  if (!isWindows) {
    console.log("The project-local database is for Windows. On this system, point DATABASE_URL in backend/.env.local at a PostgreSQL server with PostGIS (or use docker compose).");
    return;
  }
  fs.mkdirSync(LOCAL, { recursive: true });
  const source = findPgSource();
  if (!fs.existsSync(bin("postgres"))) {
    if (!fs.existsSync(path.join(source, "bin", "postgres.exe"))) {
      throw new Error(`PostgreSQL was not found at ${source}. Install PostgreSQL 18 (EnterpriseDB installer) or set PG_INSTALL_DIR.`);
    }
    console.log(`Copying PostgreSQL binaries from ${source}`);
    for (const part of ["bin", "lib", "share", "gdal-data", "utils"]) {
      const from = path.join(source, part);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(PGHOME, part), { recursive: true });
    }
  }
  await preparePostgis(pgMajor(PGHOME));

  let secrets = readSecrets();
  if (!secrets) {
    secrets = {
      superuser: "postgres",
      superuserPassword: randomBytes(18).toString("base64url"),
      appUser: "bizfinder",
      appPassword: randomBytes(18).toString("base64url"),
      database: DB,
      port: PORT,
    };
    fs.writeFileSync(SECRETS, JSON.stringify(secrets, null, 2));
  }

  if (!clusterExists()) {
    console.log("Initialising the database cluster…");
    const pwFile = path.join(LOCAL, ".initdb-pw");
    fs.writeFileSync(pwFile, secrets.superuserPassword);
    try {
      run(bin("initdb"), ["-D", PGDATA, "-U", secrets.superuser, "--pwfile", pwFile, "--auth", "scram-sha-256", "-E", "UTF8",
        "--locale-provider", "builtin", "--builtin-locale", "C.UTF-8", "--locale", "C"]);
    } finally {
      fs.rmSync(pwFile, { force: true });
    }
    fs.appendFileSync(path.join(PGDATA, "postgresql.conf"), [
      "",
      "# --- BizFinder local development settings ---",
      `port = ${secrets.port}`,
      "listen_addresses = '127.0.0.1'",
      "max_connections = 60",
      "shared_buffers = 384MB",
      "work_mem = 32MB",
      "maintenance_work_mem = 512MB",
      "max_wal_size = 4GB",
      "checkpoint_timeout = 15min",
      "synchronous_commit = off",
      "max_parallel_workers_per_gather = 4",
      "timezone = 'Asia/Manila'",
      "log_timezone = 'Asia/Manila'",
      "log_min_duration_statement = 5000",
      "",
    ].join("\n"));
  }

  await start();

  const superEnv = { ...serverEnv(), PGPASSWORD: secrets.superuserPassword };
  const psqlSuper = (sql, db = "postgres") =>
    run(bin("psql"), ["-v", "ON_ERROR_STOP=1", "-q", "-h", "127.0.0.1", "-p", String(secrets.port), "-U", secrets.superuser, "-d", db, "-c", sql], { env: superEnv });
  const exists = spawnSync(bin("psql"), ["-h", "127.0.0.1", "-p", String(secrets.port), "-U", secrets.superuser, "-d", "postgres", "-tAc",
    `SELECT 1 FROM pg_database WHERE datname = '${secrets.database}'`], { env: superEnv, encoding: "utf8" });
  if (!exists.stdout?.trim()) {
    console.log(`Creating role "${secrets.appUser}" and database "${secrets.database}"…`);
    psqlSuper(`CREATE ROLE ${secrets.appUser} LOGIN CREATEDB PASSWORD '${secrets.appPassword}'`);
    psqlSuper(`CREATE DATABASE ${secrets.database} OWNER ${secrets.appUser}`);
  }
  // PostGIS is not a trusted extension, so the superuser installs it once.
  psqlSuper("CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext; CREATE EXTENSION IF NOT EXISTS unaccent;", secrets.database);

  upsertEnvFile({ DATABASE_URL: `postgres://${secrets.appUser}:${secrets.appPassword}@127.0.0.1:${secrets.port}/${secrets.database}` });
  console.log("\nLocal PostgreSQL + PostGIS is ready.");
  console.log(`  host 127.0.0.1  port ${secrets.port}  database ${secrets.database}`);
  console.log("  DATABASE_URL was written to backend/.env.local");
}

async function start() {
  if (!clusterExists()) throw new Error("The local database isn't set up yet. Run: npm run setup");
  if (isRunning()) {
    console.log(`Local PostgreSQL is running on port ${PORT}.`);
    return;
  }
  console.log("Starting local PostgreSQL…");
  // windowsHide gives pg_ctl a hidden console the server inherits, so it outlives this
  // script and the terminal without showing a blank window.
  const started = spawnSync(bin("pg_ctl"), ["start", "-D", PGDATA, "-l", LOGFILE, "-w", "-t", "60"], { env: serverEnv(), stdio: "ignore", windowsHide: true });
  if (started.error) throw started.error;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (isRunning() && spawnSync(bin("pg_isready"), ["-h", "127.0.0.1", "-p", String(PORT)]).status === 0) {
      console.log(`Local PostgreSQL is running on port ${PORT}.`);
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`PostgreSQL did not start. See ${LOGFILE}`);
}

function stop() {
  if (!isRunning()) return console.log("Local PostgreSQL is not running.");
  run(bin("pg_ctl"), ["stop", "-D", PGDATA, "-m", "fast"]);
}

const command = process.argv[2] || "status";
try {
  switch (command) {
    case "setup":
      await setup();
      break;
    case "start":
      await start();
      break;
    case "ensure":
      // Only for the project-local cluster; a DATABASE_URL pointing elsewhere is left alone.
      if (isWindows && clusterExists()) await start();
      break;
    case "stop":
      stop();
      break;
    case "reset": {
      // Drops and recreates the local database (all data is lost). Development only.
      const s = readSecrets();
      if (!s) throw new Error("No local credentials. Run: npm run setup");
      await start();
      const superEnv = { ...serverEnv(), PGPASSWORD: s.superuserPassword };
      const psql = (sql, db = "postgres") =>
        run(bin("psql"), ["-v", "ON_ERROR_STOP=1", "-q", "-h", "127.0.0.1", "-p", String(s.port), "-U", s.superuser, "-d", db, "-c", sql], { env: superEnv });
      psql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${s.database}' AND pid <> pg_backend_pid()`);
      psql(`DROP DATABASE IF EXISTS ${s.database}`);
      psql(`CREATE DATABASE ${s.database} OWNER ${s.appUser}`);
      psql("CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext; CREATE EXTENSION IF NOT EXISTS unaccent;", s.database);
      console.log(`Database "${s.database}" was recreated. Run: npm run db:migrate && npm run data:geo && npm run db:seed`);
      break;
    }
    case "status":
      console.log(clusterExists() ? (isRunning() ? `running on port ${PORT}` : "stopped") : "not set up (run npm run setup)");
      break;
    case "psql": {
      const s = readSecrets();
      if (!s) throw new Error("No local credentials. Run: npm run setup");
      run(bin("psql"), ["-h", "127.0.0.1", "-p", String(s.port), "-U", s.appUser, "-d", s.database], { env: { ...serverEnv(), PGPASSWORD: s.appPassword } });
      break;
    }
    default:
      console.error(`Unknown command "${command}"`);
      process.exit(1);
  }
} catch (err) {
  console.error(`\n${err.message}`);
  process.exit(1);
}
