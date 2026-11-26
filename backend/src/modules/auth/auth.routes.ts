import { Router } from "express";
import { z } from "zod";
import { loginSchema, passwordChangeSchema } from "@bizfinder/shared/validation";
import { sql } from "@/config/database";
import { requireUser } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession, getCurrentUser, loginThrottle, recordLoginAttempt, revokeUserSessions } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { retireMedia, imageBody, mediaUrl, processImage, saveMedia } from "@/lib/media";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/middleware";
import { HttpError, handle, parseBody, tooMany, unauthorized } from "@/utils/http";
import { imageUpload } from "../media/media.routes";

export const authRouter = Router();

authRouter.post("/login", rateLimit({ windowMs: 60_000, max: 20, key: "login" }), handle(async (req, res) => {
  const { email, password } = parseBody(loginSchema, req);
  const throttle = await loginThrottle(email);
  if (throttle.blocked) {
    const when = `${throttle.minutes} minute${throttle.minutes === 1 ? "" : "s"}`;
    throw tooMany(`Too many failed sign-ins. Try again in ${when}, or ask an administrator to reset your password.`);
  }
  const [user] = await sql<{ id: string; password_hash: string; status: string }[]>`SELECT id, password_hash, status FROM users WHERE email = ${email}`;
  let ok = user ? await verifyPassword(password, user.password_hash) : await verifyPassword(password, "scrypt$16384$8$1$AAAA$AAAA").then(() => false);
  // A space copied along with the password is a common slip: also try it without leading/trailing spaces.
  if (user && !ok && password !== password.trim() && password.trim()) ok = await verifyPassword(password.trim(), user.password_hash);
  if (!user || !ok) {
    await recordLoginAttempt(email, false);
    const left = throttle.remaining - 1;
    const hint = left <= 0
      ? " Sign-in for this account is now paused for 15 minutes."
      : left <= 3 ? ` ${left} more ${left === 1 ? "try" : "tries"} before sign-in pauses for 15 minutes.` : "";
    throw new HttpError(401, `That email and password don't match.${hint}`, "invalid_credentials");
  }
  if (user.status !== "active") throw new HttpError(403, "This account is suspended. Contact an administrator.", "suspended");
  await recordLoginAttempt(email, true);
  await createSession(res, user.id);
  await audit("auth.login", { type: "user", id: user.id }, "Signed in", {}, { userId: user.id });
  const [u] = await sql`SELECT id, email, full_name, role, must_change_password FROM users WHERE id = ${user.id}`;
  return { ok: true, user: { id: u.id, email: u.email, fullName: u.full_name, role: u.role, mustChangePassword: u.must_change_password } };
}));

authRouter.post("/logout", handle(async (req, res) => {
  const user = await getCurrentUser();
  await destroySession(req, res);
  if (user) await audit("auth.logout", { type: "user", id: user.id }, "Signed out", {}, { userId: user.id });
  return { ok: true };
}));

authRouter.get("/me", handle(async () => {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  return user;
}));

authRouter.post("/password", rateLimit({ windowMs: 15 * 60_000, max: 10, key: "account-password" }), handle(async (req) => {
  const user = await requireUser();
  const { currentPassword, newPassword } = parseBody(passwordChangeSchema, req);
  const min = (await getSettings())["security.passwordMinLength"];
  if (newPassword.length < min) throw new HttpError(422, `Use at least ${min} characters.`, "invalid", { newPassword: `Use at least ${min} characters.` });
  const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    throw new HttpError(422, "Your current password is wrong.", "invalid", { currentPassword: "Your current password is wrong." });
  }
  await sql`
    UPDATE users SET password_hash = ${await hashPassword(newPassword)}, must_change_password = false, password_changed_at = now(), updated_at = now()
     WHERE id = ${user.id}`;
  await revokeUserSessions(user.id, true);
  await audit("auth.password_changed", { type: "user", id: user.id }, "Changed their password");
  return { ok: true };
}));

// --- Profile ---------------------------------------------------------------------

authRouter.patch("/me", handle(async (req) => {
  const user = await requireUser();
  const { fullName } = parseBody(z.object({ fullName: z.string().trim().min(2, "Enter your name.").max(80) }), req);
  if (fullName !== user.fullName) {
    await sql`UPDATE users SET full_name = ${fullName}, updated_at = now() WHERE id = ${user.id}`;
    await audit("user.profile_updated", { type: "user", id: user.id }, "Updated their name", { fullName: [user.fullName, fullName] });
    await emit("user_changed", { id: user.id });
  }
  return { ...user, fullName };
}));

/**
 * Sets the profile photo. The browser sends the cropped square picture; it is stored in two
 * HD sizes (640 px and 192 px WebP).
 */
authRouter.put("/me/avatar", imageUpload, handle(async (req) => {
  const user = await requireUser();
  const img = await processImage(imageBody(req.body), "avatar");
  const id = await sql.begin(async (tx) => {
    const mediaId = await saveMedia(tx, "avatar", img, user.id);
    const [prev] = await tx<{ avatar_id: string | null }[]>`SELECT avatar_id FROM users WHERE id = ${user.id} FOR UPDATE`;
    await tx`UPDATE users SET avatar_id = ${mediaId}, updated_at = now() WHERE id = ${user.id}`;
    await retireMedia(tx, prev?.avatar_id);
    return mediaId;
  });
  await audit("user.avatar_changed", { type: "user", id: user.id }, "Changed their profile photo");
  await emit("user_changed", { id: user.id });
  return { ...user, avatarUrl: mediaUrl(id), avatarThumbUrl: mediaUrl(id, "thumb") };
}));

authRouter.delete("/me/avatar", handle(async () => {
  const user = await requireUser();
  await sql.begin(async (tx) => {
    const [prev] = await tx<{ avatar_id: string | null }[]>`SELECT avatar_id FROM users WHERE id = ${user.id} FOR UPDATE`;
    await tx`UPDATE users SET avatar_id = NULL, updated_at = now() WHERE id = ${user.id}`;
    await retireMedia(tx, prev?.avatar_id);
  });
  await audit("user.avatar_removed", { type: "user", id: user.id }, "Removed their profile photo");
  await emit("user_changed", { id: user.id });
  return { ...user, avatarUrl: null, avatarThumbUrl: null };
}));

/** The signed-in staff member, or null (never an error), for the public header. */
authRouter.get("/session", handle(async (_req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  return { user: await getCurrentUser() };
}));
