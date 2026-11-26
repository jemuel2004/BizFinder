import "server-only";
import { cache } from "react";
import { canAny, type Permission } from "@bizfinder/shared/permissions";
import type { SessionUser } from "@bizfinder/shared/types";
import { api } from "./api";

/** The signed-in staff member, fetched once per request (layouts and pages share it). */
export const getMe = cache(() => api<SessionUser>("/api/auth/me", { auth: true }));

/**
 * For console pages: the signed-in person and whether their role may open this page (any of the given
 * permissions). Pages render <NoAccess /> when it may not; the API refuses the data anyway.
 */
export async function pageAccess(...permissions: Permission[]) {
  const me = await getMe();
  return { me, allowed: canAny(me.role, ...permissions) };
}
