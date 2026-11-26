import { Router } from "express";
import { staffOnly } from "@/lib/auth";
import { adminRouter } from "./admin";
import { areasRouter } from "./areas/areas.routes";
import { accountRouter } from "./auth/account.routes";
import { authRouter } from "./auth/auth.routes";
import { exportsRouter } from "./exports/exports.routes";
import { insightsRouter } from "./insights/insights.routes";
import { liveRouter } from "./live/live.routes";
import { mediaRouter } from "./media/media.routes";
import { poisRouter } from "./pois/pois.routes";
import { publicRouter } from "./public/public.routes";
import { tilesRouter } from "./tiles/tiles.routes";

/**
 * /api routes. Public routes need no account; /api/admin/* requires a signed-in
 * staff member, and each admin route checks its own permission.
 */
export const apiRouter = Router();

apiRouter.use(publicRouter, poisRouter, areasRouter, tilesRouter, insightsRouter, exportsRouter, mediaRouter, liveRouter);
apiRouter.use("/auth", authRouter, accountRouter);
apiRouter.use("/admin", staffOnly, adminRouter);
