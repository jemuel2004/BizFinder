import { Router } from "express";
import { z } from "zod";
import type { GoogleSignInConfig } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { permit } from "@/lib/auth";
import { appOrigin, GOOGLE_SETTING, googleConfig, redirectUri } from "@/lib/auth/google";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { getSystemValue, setSystemValue } from "@/lib/settings";
import { handle, HttpError, parseBody } from "@/utils/http";

/**
 * Settings → Accounts & security → Sign in with Google. The client secret is write-only: it is
 * saved here (or set as GOOGLE_CLIENT_SECRET on the server) and never sent back to a browser.
 */
export const googleAdminRouter = Router();

type Stored = { clientId?: string; clientSecret?: string; enabled?: boolean; autoLink?: boolean };

async function view(): Promise<GoogleSignInConfig> {
  const [c, stored, [{ n }]] = await Promise.all([
    googleConfig(),
    getSystemValue<Stored>(GOOGLE_SETTING),
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users WHERE google_sub IS NOT NULL`,
  ]);
  return {
    source: c.source,
    clientId: c.clientId,
    hasSecret: c.source === "env" || !!stored?.value.clientSecret,
    enabled: c.enabled,
    autoLink: c.autoLink,
    redirectUri: redirectUri(),
    origin: appOrigin(),
    linkedAccounts: n,
  };
}

googleAdminRouter.get("/auth/google", permit("settings.manage"), handle(async (_req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  return view();
}));

const CLIENT_ID = /^[\w.-]+\.apps\.googleusercontent\.com$/;
const schema = z.object({
  clientId: z.string().trim().max(200).optional(),
  clientSecret: z.string().trim().max(200).optional(),
  enabled: z.boolean(),
  autoLink: z.boolean(),
});

googleAdminRouter.put("/auth/google", permit("settings.manage"), handle(async (req) => {
  const b = parseBody(schema, req);
  const stored = (await getSystemValue<Stored>(GOOGLE_SETTING))?.value ?? {};
  const next: Stored = { ...stored, enabled: b.enabled, autoLink: b.autoLink };
  if (b.clientId !== undefined) {
    if (b.clientId && !CLIENT_ID.test(b.clientId)) {
      throw new HttpError(422, "That isn't a Google client ID. It ends in .apps.googleusercontent.com.", "invalid", { clientId: "That isn't a Google client ID. It ends in .apps.googleusercontent.com." });
    }
    next.clientId = b.clientId || undefined;
  }
  if (b.clientSecret) next.clientSecret = b.clientSecret;
  const usesEnv = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  if (b.enabled && !usesEnv && (!next.clientId || !next.clientSecret)) {
    throw new HttpError(422, "Add the client ID and client secret from Google Cloud first.", "invalid", next.clientId ? { clientSecret: "Paste the client secret." } : { clientId: "Paste the client ID." });
  }
  await setSystemValue(GOOGLE_SETTING, next);
  await audit("settings.google_signin", null, `Updated sign-in with Google (${b.enabled ? "on" : "off"})`, {
    clientId: next.clientId ?? null, enabled: b.enabled, autoLink: b.autoLink, secretChanged: !!b.clientSecret,
  });
  await emit("settings_changed");
  return view();
}));

googleAdminRouter.delete("/auth/google", permit("settings.manage"), handle(async () => {
  await sql`DELETE FROM system_settings WHERE key = ${GOOGLE_SETTING}`;
  await audit("settings.google_signin", null, "Removed the sign-in with Google setup");
  await emit("settings_changed");
  return view();
}));
