import { Router } from "express";
import { analyticsRouter } from "./analytics.routes";
import { auditRouter } from "./audit.routes";
import { correctionsRouter } from "./corrections.routes";
import { dashboardRouter } from "./dashboard.routes";
import { emailAdminRouter } from "./email.routes";
import { googleAdminRouter } from "./google.routes";
import { importsRouter } from "./imports.routes";
import { poisAdminRouter } from "./pois.routes";
import { qualityRouter } from "./quality.routes";
import { settingsRouter } from "./settings.routes";
import { sourcesRouter } from "./sources.routes";
import { usersRouter } from "./users.routes";

/** The admin console API, one router per area of the console. */
export const adminRouter = Router();

adminRouter.use(
  dashboardRouter,
  poisAdminRouter,
  importsRouter,
  sourcesRouter,
  qualityRouter,
  correctionsRouter,
  analyticsRouter,
  usersRouter,
  auditRouter,
  settingsRouter,
  googleAdminRouter,
  emailAdminRouter,
);
