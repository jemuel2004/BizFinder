#!/usr/bin/env node
/**
 * BizFinder starter. One command for every way of running the project:
 *
 *   node scripts/start.mjs setup      first-time setup (dependencies, database, boundaries, categories, data)
 *   node scripts/start.mjs dev        API + worker + website, running setup first if needed
 *   node scripts/start.mjs backend    API + worker only        (http://localhost:4000)
 *   node scripts/start.mjs frontend   website only             (http://localhost:3000, needs the backend)
 *   node scripts/start.mjs prod       build both apps and start them in production mode
 *
 * Options: --skip-data (setup without downloading OpenStreetMap places), --yes (no questions).
 * On Windows, double-click start-dev.bat, start-backend.bat, start-frontend.bat or setup.bat instead.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL = path.join(ROOT, ".local");
const MARKER = path.join(LOCAL, "setup-complete.json");
const isWindows = process.platform === "win32";
const args = process.argv.slice(2);
const mode = args.find((a) => !a.startsWith("--")) ?? "dev";
const skipData = args.includes("--skip-data");

const c = { cyan: "\x1b[36m", green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" };
const say = (msg, color = "") => console.log(`${color}${msg}${c.reset}`);
const step = (n, total, msg) => say(`\n[${n}/${total}] ${msg}`, c.cyan + c.bold);

function banner() {
  say(`
  ${c.bold}BizFinder${c.reset}${c.dim} · Philippine points of interest directory${c.reset}
  ${c.dim}${"─".repeat(52)}${c.reset}`);
}

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit", shell: isWindows, ...opts });
  if (res.status !== 0) {
    say(`\n✗ "${cmd} ${cmdArgs.join(" ")}" failed.`, c.red);
    process.exit(res.status ?? 1);
  }
}

function checkNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) {
    say(`✗ Node.js 22.13 or newer is required (you have ${process.versions.node}). Download it from https://nodejs.org.`, c.red);
    process.exit(1);
  }
}

function ensureDeps() {
  const needed = ["node_modules/next", "node_modules/express", "node_modules/concurrently"].some((p) => !fs.existsSync(path.join(ROOT, p)));
  if (needed) {
    say("Installing dependencies (first run, a few minutes)…", c.yellow);
    run("npm", ["install", "--no-audit", "--no-fund"]);
  }
}

function ensureEnv() {
  for (const app of ["backend", "frontend"]) {
    const target = path.join(ROOT, app, ".env.local");
    if (!fs.existsSync(target)) {
      fs.copyFileSync(path.join(ROOT, app, ".env.example"), target);
      say(`Created ${app}/.env.local from .env.example`, c.dim);
    }
  }
}

function databaseUrl() {
  const env = fs.readFileSync(path.join(ROOT, "backend", ".env.local"), "utf8");
  return env.match(/^DATABASE_URL=(.*)$/m)?.[1]?.trim() ?? "";
}

/** The Windows project-local database is used unless DATABASE_URL points somewhere else. */
const usesLocalDb = () => isWindows && /127\.0\.0\.1:5434|localhost:5434/.test(databaseUrl());

async function setup() {
  const total = skipData ? 5 : 6;
  step(1, total, "Dependencies");
  ensureDeps();
  ensureEnv();

  step(2, total, "Database");
  if (usesLocalDb()) {
    // Creates (or starts) the project-local PostgreSQL + PostGIS server and writes DATABASE_URL.
    run("npm", ["run", "db:setup", "-w", "backend"]);
  } else {
    say(`Using DATABASE_URL from backend/.env.local (${databaseUrl().replace(/:[^:@/]+@/, ":****@") || "not set"}).`, c.dim);
    if (!databaseUrl() || databaseUrl().includes("change-me")) {
      say("Set DATABASE_URL in backend/.env.local to a PostgreSQL 15+ database with PostGIS, then run setup again.", c.red);
      process.exit(1);
    }
  }

  step(3, total, "Tables");
  run("npm", ["run", "db:migrate", "-w", "backend"]);

  step(4, total, "Philippine boundaries (regions to barangays)");
  run("npm", ["run", "data:geo", "-w", "backend"]);

  step(5, total, "Categories, data sources and staff accounts");
  run("npm", ["run", "db:seed", "-w", "backend"]);

  if (!skipData) {
    step(6, total, "Places from OpenStreetMap (about 40 MB download, 5–8 minutes)");
    run("npm", ["run", "data:osm", "-w", "backend"]);
  }

  fs.mkdirSync(LOCAL, { recursive: true });
  fs.writeFileSync(MARKER, JSON.stringify({ at: new Date().toISOString(), data: !skipData }, null, 2));
  say(`\n✓ Setup complete.`, c.green + c.bold);
  say(`  Start everything with ${c.bold}start-dev.bat${c.reset} (or npm run start:dev), then open http://localhost:3000`);
  say(`  Staff console: http://localhost:3000/admin · demo password ${c.bold}BizFinder#2026${c.reset} (see backend/.env.local)`);
}

/**
 * Runs an npm script and keeps it running: if it stops unexpectedly (a crash, the database
 * restarting, the computer waking from sleep), it is started again after a short pause.
 * Ctrl+C stops everything.
 */
function launch(script, label) {
  say(`\nStarting ${label}… (press Ctrl+C to stop)`, c.green);
  let child = null;
  let stopping = false;
  let failures = 0;
  const start = () => {
    const startedAt = Date.now();
    child = spawn("npm", ["run", script], { cwd: ROOT, stdio: "inherit", shell: isWindows });
    child.on("exit", (code) => {
      if (stopping) return process.exit(code ?? 0);
      failures = Date.now() - startedAt > 60_000 ? 1 : failures + 1;
      const wait = Math.min(30, 2 ** failures);
      say(`\n⚠ ${label} stopped (exit code ${code ?? "?"}). Restarting in ${wait} s… (Ctrl+C to quit)`, c.yellow);
      setTimeout(() => !stopping && start(), wait * 1000);
    });
  };
  const stop = () => {
    stopping = true;
    if (child && child.exitCode === null) child.kill("SIGINT");
    else process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  start();
}

/** Starts the local database if this project uses one, then applies any new database migrations. */
function prepareDatabase() {
  if (usesLocalDb()) run("node", [path.join("backend", "src", "database", "local-db.mjs"), "ensure"]);
  say("Checking the database for updates…", c.dim);
  run("npm", ["run", "db:migrate", "-w", "backend", "--silent"]);
}

/** Whether something already listens on a port, and whether it is BizFinder. */
async function probe(port, healthPath) {
  // A connection attempt (not a test bind: on Windows a second bind can succeed while the port is in use).
  const busy = await new Promise((resolve) => {
    const sock = net.connect({ port, host: "127.0.0.1" });
    sock.setTimeout(2000);
    sock.once("connect", () => {
      sock.destroy();
      resolve(true);
    });
    sock.once("timeout", () => {
      sock.destroy();
      resolve(true);
    });
    sock.once("error", () => resolve(false));
  });
  if (!busy) return "free";
  try {
    // A development server may compile on its first request: allow it time to answer.
    const res = await fetch(`http://127.0.0.1:${port}${healthPath}`, { signal: AbortSignal.timeout(30_000) });
    await res.arrayBuffer().catch(() => {});
    return res.headers.get("x-bizfinder") ? "bizfinder" : "other";
  } catch {
    return "other";
  }
}

/** Avoids "port already in use" crashes: reuses a BizFinder that is already running, or explains what blocks the port. */
async function checkPorts(wantApi, wantWeb) {
  const api = wantApi ? await probe(4000, "/api/health") : "free";
  const web = wantWeb ? await probe(3000, "/api/health") : "free";
  for (const [name, state, port] of [["API", api, 4000], ["website", web, 3000]]) {
    if (state === "other") {
      say(`✗ Port ${port} (the ${name}) is used by another program. Close it, or stop the other app, then start BizFinder again.`, c.red);
      process.exit(1);
    }
  }
  return { apiRunning: api === "bizfinder", webRunning: web === "bizfinder" };
}

async function main() {
  banner();
  checkNode();
  if (mode === "setup") return setup();

  ensureDeps();
  ensureEnv();
  if ((mode === "dev" || mode === "backend" || mode === "prod") && !fs.existsSync(MARKER)) {
    say("First run: setting up BizFinder before starting it.", c.yellow);
    await setup();
  }

  switch (mode) {
    case "dev": {
      const { apiRunning, webRunning } = await checkPorts(true, true);
      if (apiRunning && webRunning) {
        say(`✓ BizFinder is already running: ${c.bold}http://localhost:3000${c.reset}`, c.green);
        return;
      }
      if (!apiRunning) prepareDatabase();
      say(`  Website  ${c.bold}http://localhost:3000${c.reset}`);
      say(`  API      ${c.bold}http://localhost:4000/api/health${c.reset}`);
      if (apiRunning) return launch("dev:frontend", "the website (the API is already running)");
      if (webRunning) return launch("dev:backend", "the API and the worker (the website is already running)");
      return launch("dev", "the API, the worker and the website");
    }
    case "backend": {
      const { apiRunning } = await checkPorts(true, false);
      if (apiRunning) {
        say(`✓ The BizFinder API is already running: ${c.bold}http://localhost:4000/api/health${c.reset}`, c.green);
        return;
      }
      prepareDatabase();
      say(`  API      ${c.bold}http://localhost:4000/api/health${c.reset}`);
      return launch("dev:backend", "the API and the worker");
    }
    case "frontend": {
      const { webRunning } = await checkPorts(false, true);
      if (webRunning) {
        say(`✓ The BizFinder website is already running: ${c.bold}http://localhost:3000${c.reset}`, c.green);
        return;
      }
      say(`  Website  ${c.bold}http://localhost:3000${c.reset} ${c.dim}(the backend must be running)${c.reset}`);
      return launch("dev:frontend", "the website");
    }
    case "prod": {
      const { apiRunning, webRunning } = await checkPorts(true, true);
      if (apiRunning || webRunning) {
        say("✗ BizFinder is already running (development or production). Stop it first, then start production mode.", c.red);
        process.exit(1);
      }
      prepareDatabase();
      run("npm", ["run", "build"]);
      return launch("start", "BizFinder in production mode");
    }
    default:
      say(`Unknown mode "${mode}". Use setup, dev, backend, frontend or prod.`, c.red);
      process.exit(1);
  }
}

main().catch((err) => {
  say(`\n✗ ${err.message ?? err}`, c.red);
  process.exit(1);
});
