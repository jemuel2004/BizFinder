import { AsyncLocalStorage } from "node:async_hooks";
import postgres from "postgres";

/**
 * Connection pools.
 *
 * The API answers visitors: a statement that runs away is stopped after a minute instead of piling up
 * connections. The worker, migrations and loaders run long statements on purpose and have no limit.
 * When the worker runs inside the API process (WORKER=embedded), its code runs in `runAsWorker()` and
 * gets a pool of its own without the limit, so imports neither time out nor use the API's connections.
 */

type Kind = "api" | "worker" | "tool";
type Pools = { kind: Kind; main: postgres.Sql; worker: postgres.Sql | null };

declare global {
  var __bizfinderDb: Pools | undefined;
}

function processName() {
  if (process.env.BIZFINDER_PROCESS) return process.env.BIZFINDER_PROCESS;
  return /worker/.test(process.argv[1] ?? "") ? "bizfinder-worker" : "bizfinder-api";
}

function processKind(): Kind {
  const name = processName();
  if (name === "bizfinder-worker") return "worker";
  return name === "bizfinder-api" && /server\.[cm]?[jt]s$/.test(process.argv[1] ?? "") ? "api" : "tool";
}

/** libpq options that postgres.js would otherwise send to the server as settings (which the server rejects). */
const LIBPQ_ONLY = [
  "channel_binding", "gssencmode", "gsslib", "krbsrvname", "requirepeer", "requiressl", "sslcertmode", "sslcompression",
  "sslcrl", "sslcrldir", "sslpassword", "sslsni", "ssl_min_protocol_version", "ssl_max_protocol_version", "load_balance_hosts",
  "pgbouncer", "connection_limit", "pool_timeout", "schema",
];
let warned = false;

/**
 * The DATABASE_URL, made safe for postgres.js. Hosted databases hand out connection strings written for
 * libpq (Neon's include channel_binding=require), and Neon's pooled address ("-pooler", PgBouncer in
 * transaction mode) can't keep per-connection settings or LISTEN, so its direct address is used instead.
 */
export function databaseUrl(raw = process.env.DATABASE_URL): string {
  if (!raw) {
    throw new Error("DATABASE_URL is not set. Run `npm run setup` for a local database or add it to backend/.env.local.");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  for (const key of LIBPQ_ONLY) url.searchParams.delete(key);
  if (/-pooler\./.test(url.hostname) && /\.neon\.(tech|build)$/.test(url.hostname)) {
    url.hostname = url.hostname.replace("-pooler.", ".");
    if (!warned) console.log("[db] using Neon's direct connection (the pooled one can't keep the settings BizFinder uses)");
    warned = true;
  }
  return url.toString();
}

function createClient(kind: Kind) {
  return postgres(databaseUrl(), {
    max: kind === "worker" && processKind() === "api" ? Number(process.env.DATABASE_WORKER_POOL_MAX ?? 6) : Number(process.env.DATABASE_POOL_MAX ?? 12),
    idle_timeout: 30,
    max_lifetime: 60 * 30,
    // A database that scaled to zero (Neon) takes a moment to wake up.
    connect_timeout: 30,
    onnotice: () => {},
    transform: { undefined: null },
    connection: {
      application_name: kind === "worker" ? "bizfinder-worker" : processName(),
      ...(kind === "api" ? { statement_timeout: 60_000, idle_in_transaction_session_timeout: 120_000 } : {}),
    },
  });
}

const pools: Pools = globalThis.__bizfinderDb ?? { kind: processKind(), main: createClient(processKind()), worker: null };
if (process.env.NODE_ENV !== "production") globalThis.__bizfinderDb = pools;

const workerScope = new AsyncLocalStorage<boolean>();

/** Runs `fn` (and everything it awaits) with the worker's pool when the worker shares the API's process. */
export function runAsWorker<T>(fn: () => T): T {
  return workerScope.run(true, fn);
}

function current(): postgres.Sql {
  if (pools.kind === "api" && workerScope.getStore()) return (pools.worker ??= createClient("worker"));
  return pools.main;
}

/** The connection pool for the code that is running (see runAsWorker). Used exactly like postgres.js's `sql`. */
export const sql: postgres.Sql = new Proxy(function sql() {} as unknown as postgres.Sql, {
  apply: (_target, self, args) => Reflect.apply(current() as unknown as (...a: unknown[]) => unknown, self, args),
  get: (_target, prop) => {
    const db = current();
    const value = Reflect.get(db, prop, db) as unknown;
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(db) : value;
  },
});

/** Closes every pool (on shutdown). */
export async function closeDatabase(timeout = 5) {
  await Promise.all([pools.main.end({ timeout }), pools.worker?.end({ timeout })].filter(Boolean)).catch(() => {});
}

export type Tx = postgres.TransactionSql;
export type Db = postgres.Sql | postgres.TransactionSql;
export type Fragment = postgres.PendingQuery<postgres.Row[]>;

/** Waits for the database at startup (it often starts at the same moment as the app, or is waking up). */
export async function waitForDatabase(label: string, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 1; ; attempt++) {
    try {
      await sql`SELECT 1`;
      if (attempt > 1) console.log(`[${label}] database is up`);
      return;
    } catch (err) {
      const code = (err as { code?: string }).code;
      const retryable = code === "ECONNREFUSED" || code === "ECONNRESET" || code === "57P03" || code === "CONNECT_TIMEOUT" || code === "ETIMEDOUT" || code === "ENOTFOUND";
      if (!retryable || Date.now() > deadline) throw err;
      if (attempt === 1) console.log(`[${label}] waiting for the database to start…`);
      await new Promise((r) => setTimeout(r, Math.min(1000 * attempt, 5000)));
    }
  }
}
