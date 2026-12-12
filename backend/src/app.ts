import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { corsOrigins, env } from "@/config/environment";
import { sql } from "@/config/database";
import { errorHandler, notFoundHandler, originCheck, requestContext } from "@/middleware";
import { checkMailSettings } from "@/lib/mail/mailer";
import { noteActivity } from "@/lib/jobs/signal";
import { apiRouter } from "@/modules";

function trustProxy(value: string) {
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}

function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  // API answers are data, never pages: they may not load anything or be framed. (Images set their own.)
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  // Browsers that reached the API over https keep using https (behind a proxy: X-Forwarded-Proto, see TRUST_PROXY).
  if (req.secure) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  res.setHeader("X-BizFinder", "api");
  next();
}

/** Lets listed browser origins call the API directly with cookies (not needed behind the frontend's /api proxy). */
function cors(req: Request, res: Response, next: NextFunction) {
  const origin = req.get("origin");
  if (origin && corsOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", req.get("access-control-request-headers") ?? "content-type");
      res.status(204).end();
      return;
    }
  }
  next();
}

export function createApp() {
  // Half-filled email settings stop the start, with a message saying what is missing.
  checkMailSettings();
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxy(env.TRUST_PROXY));
  app.set("etag", false);
  app.use(securityHeaders);
  if (corsOrigins.length) app.use(cors);
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use(requestContext);
  app.use("/api", originCheck);

  /** Liveness only (no database query): for platform health checks that run every few seconds, so a
   *  database that scales to zero isn't kept awake by them. */
  app.get("/api/health/live", (_req, res) => {
    res.json({ status: "ok" });
  });

  /** Liveness and database check for load balancers, Docker and the deploy pipeline. */
  app.get("/api/health", async (_req, res) => {
    const started = Date.now();
    try {
      await sql`SELECT 1`;
      res.json({ status: "ok", database: "ok", latencyMs: Date.now() - started });
    } catch {
      res.status(503).json({ status: "degraded", database: "unreachable" });
    }
  });

  // Visitors keep an embedded worker checking for work; health checks and live-update polls don't.
  app.use("/api", (req, _res, next) => {
    if (!/^\/(health|live)(\/|$)/.test(req.path)) noteActivity();
    next();
  });
  app.use("/api", apiRouter);
  app.use("/api", notFoundHandler);
  app.use(errorHandler);
  return app;
}
