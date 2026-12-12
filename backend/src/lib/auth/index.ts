import type { NextFunction, Request, Response } from "express";
import { can, inScope, type Permission } from "@bizfinder/shared/permissions";
import type { SessionUser } from "@bizfinder/shared/types";
import { forbidden, HttpError, unauthorized } from "@/utils/http";
import { getCurrentUser } from "./session";

export { getCurrentUser };

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  return user;
}

export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, permission)) throw forbidden();
  return user;
}

/** Staff limited to some categories or regions may only change records inside them. */
export function requireScope(user: SessionUser, poi: { categoryId: number | null; regionCode: string | null }) {
  if (!inScope(user, poi)) throw forbidden("This record is outside the categories or regions you manage.");
}

/** Route guard: the signed-in user's role must hold at least one of these permissions. */
export function permitAny(...permissions: Permission[]) {
  return async (_req: Request, _res: Response, next: NextFunction) => {
    const user = await requireUser();
    if (!permissions.some((p) => can(user.role, p))) throw forbidden();
    next();
  };
}

/** Route guard: the signed-in user's role must hold this permission. */
export function permit(permission: Permission) {
  return async (_req: Request, _res: Response, next: NextFunction) => {
    await requirePermission(permission);
    next();
  };
}

/**
 * Guards the whole console API (/api/admin). Someone signed in with a temporary password from an
 * administrator can do nothing there until they have chosen their own (POST /api/auth/password):
 * enforced here, not only by the console's password screen. A sign-in with Google doesn't use that
 * password, so it isn't held up by it.
 */
export async function staffOnly(_req: Request, _res: Response, next: NextFunction) {
  const user = await requireUser();
  if (user.mustChangePassword && user.signInMethod !== "google") {
    throw new HttpError(403, "Choose your own password to continue: the one you signed in with is temporary.", "password_change_required");
  }
  next();
}
