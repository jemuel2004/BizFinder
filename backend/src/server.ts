/**
 * BizFinder API server.
 *
 *   npm run dev -w backend     watch mode (npm run dev starts it with the worker and web app)
 *   npm run start -w backend   production, after npm run build -w backend
 *
 * With WORKER=embedded the background worker runs in this process too (see lib/jobs/worker.ts).
 */
import { env } from "@/config/environment";
import { closeDatabase, waitForDatabase } from "@/config/database";
import { listenForEvents } from "@/lib/events";
import { startWorker } from "@/lib/jobs/worker";
import { mailVia } from "@/lib/mail/mailer";
import { createApp } from "./app";

async function main() {
  await waitForDatabase("api");
  const embedded = env.WORKER === "embedded";
  const listen = env.DATABASE_LISTEN ? env.DATABASE_LISTEN === "true" : !embedded;
  if (listen) await listenForEvents().catch((err) => console.warn("[api] live cache updates between processes are off:", err.message));
  const worker = embedded ? await startWorker({ embedded: true, listen }) : null;
  const server = createApp().listen(env.PORT, env.HOST, () => {
    console.log(`[api] listening on http://${env.HOST === "0.0.0.0" ? "localhost" : env.HOST}:${env.PORT}${embedded ? " (with the worker)" : ""}`);
    const via = mailVia();
    console.log(via
      ? `[api] email: on, ${via === "relay" ? "through the website's mail relay" : "by SMTP"} (sign-in codes and sign-in alerts)`
      : "[api] email: not set up, so sign-in needs only the password (see docs/DEPLOYMENT.md, step 8)");
  });
  const shutdown = async (signal: string) => {
    console.log(`[api] ${signal} received, shutting down`);
    server.close();
    setTimeout(() => server.closeAllConnections(), 3000).unref();
    await worker?.stop();
    await closeDatabase();
    process.exit(0);
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void shutdown(signal));
}

// A failed promise somewhere must not take the API down: log it and keep serving.
process.on("unhandledRejection", (reason) => {
  console.error("[api] unhandled promise rejection:", reason instanceof Error ? reason.stack : reason);
});
// An uncaught exception can leave the process in an unknown state. In production the process
// exits and is restarted (start script, Docker or the host); in development it is logged.
process.on("uncaughtException", (err) => {
  console.error("[api] uncaught exception:", err.stack ?? err);
  if (process.env.NODE_ENV === "production") process.exit(1);
});

main().catch((err) => {
  console.error("[api] could not start:", err.message ?? err);
  process.exit(1);
});
