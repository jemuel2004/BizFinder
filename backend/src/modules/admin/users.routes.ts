import { Router } from "express";
import { z } from "zod";
import { ROLES } from "@bizfinder/shared/constants";
import type { StaffUser } from "@bizfinder/shared/types";
import { userInputSchema } from "@bizfinder/shared/validation";
import { sql } from "@/config/database";
import { permit, requireUser } from "@/lib/auth";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";
import { clearFailures } from "@/lib/auth/login-guard";
import { cancelPendingCodes, revokeUserSessions } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { canReceiveMail, sendInBackground } from "@/lib/mail/mailer";
import { emailChangedMail } from "@/lib/mail/security-mail";
import { mediaUrl } from "@/lib/media";
import { badRequest, conflict, handle, notFound, parseBody, uuidParam } from "@/utils/http";

export const usersRouter = Router();
const canManage = permit("users.manage");

type Row = {
  id: string; email: string; full_name: string; role: StaffUser["role"]; status: StaffUser["status"]; category_scope: number[]; region_scope: string[];
  must_change_password: boolean; created_at: Date; last_login_at: Date | null; avatar_id: string | null; google_email: string | null; google_sub: string | null;
};
const map = (r: Row): StaffUser => ({
  id: r.id, email: r.email, fullName: r.full_name, role: r.role, status: r.status, categoryScope: r.category_scope, regionScope: r.region_scope,
  mustChangePassword: r.must_change_password, createdAt: r.created_at.toISOString(), lastLoginAt: r.last_login_at?.toISOString() ?? null,
  avatarUrl: mediaUrl(r.avatar_id), avatarThumbUrl: mediaUrl(r.avatar_id, "thumb"),
  googleEmail: r.google_sub ? (r.google_email ?? "Google account") : null,
});

usersRouter.get("/users", canManage, handle(async () => ({
  items: (await sql<Row[]>`SELECT * FROM users ORDER BY status, role, full_name`).map(map),
})));

usersRouter.post("/users", canManage, handle(async (req) => {
  const me = await requireUser();
  const b = parseBody(userInputSchema, req);
  const [exists] = await sql`SELECT 1 FROM users WHERE email = ${b.email}`;
  if (exists) throw conflict("Someone already uses that email address.");
  const password = temporaryPassword();
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO users (email, full_name, password_hash, role, category_scope, region_scope, must_change_password, created_by)
    VALUES (${b.email}, ${b.fullName}, ${await hashPassword(password)}, ${b.role}, ${b.categoryScope}, ${b.regionScope}, true, ${me.id})
    RETURNING id`;
  await emit("user_changed", { id: row.id });
  await audit("user.created", { type: "user", id: row.id }, `Added ${b.fullName} as ${b.role.replace("_", " ")}`, { email: b.email });
  return { ok: true, id: row.id, temporaryPassword: password };
}));

const updateSchema = userInputSchema.extend({ status: z.enum(["active", "suspended"]) });

usersRouter.patch("/users/:id", canManage, handle(async (req) => {
  const me = await requireUser();
  const id = uuidParam(req);
  const b = parseBody(updateSchema, req);
  const [cur] = await sql<Row[]>`SELECT * FROM users WHERE id = ${id}`;
  if (!cur) throw notFound();
  if (id === me.id && (b.role !== "admin" || b.status !== "active")) throw badRequest("You can't remove your own administrator access or suspend yourself.");
  if (cur.role === "admin" && (b.role !== "admin" || b.status !== "active")) {
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> ${id}`;
    if (n === 0) throw badRequest("Keep at least one active administrator.");
  }
  if (b.email !== cur.email.toLowerCase()) {
    const [taken] = await sql`SELECT 1 FROM users WHERE email = ${b.email} AND id <> ${id}`;
    if (taken) throw conflict("Someone already uses that email address.");
  }
  await sql`
    UPDATE users SET email = ${b.email}, full_name = ${b.fullName}, role = ${b.role}, status = ${b.status}, category_scope = ${b.categoryScope},
           region_scope = ${b.regionScope}, updated_at = now() WHERE id = ${id}`;
  if (b.status === "suspended" && cur.status !== "suspended") await revokeUserSessions(id);
  const emailChanged = b.email !== cur.email.toLowerCase();
  if (emailChanged) {
    // A sign-in or email change waiting for a code was for the old address.
    await cancelPendingCodes(id);
    // The old address would otherwise never hear about it.
    if (canReceiveMail(cur.email)) sendInBackground(emailChangedMail({ email: cur.email, fullName: cur.full_name }, b.email, true));
  }
  const changes = Object.fromEntries(
    ([["role", cur.role, b.role], ["status", cur.status, b.status], ["name", cur.full_name, b.fullName], ["email", cur.email.toLowerCase(), b.email]] as const).filter(([, a, z2]) => a !== z2).map(([k, a, z2]) => [k, [a, z2]]),
  );
  await emit("user_changed", { id });
  await audit("user.updated", { type: "user", id }, `Updated ${b.fullName}'s account`, { changes, categoryScope: b.categoryScope, regionScope: b.regionScope });
  return { ok: true };
}));

usersRouter.post("/users/:id/reset-password", canManage, handle(async (req) => {
  const id = uuidParam(req);
  const [u] = await sql<{ full_name: string; email: string }[]>`SELECT full_name, email FROM users WHERE id = ${id}`;
  if (!u) throw notFound();
  const password = temporaryPassword();
  await sql`UPDATE users SET password_hash = ${await hashPassword(password)}, must_change_password = true, password_changed_at = now(), updated_at = now() WHERE id = ${id}`;
  // Signs them out everywhere, ends sign-ins waiting for a code, and lifts a sign-in block.
  await revokeUserSessions(id);
  await clearFailures(u.email);
  await audit("user.password_reset", { type: "user", id }, `Reset ${u.full_name}'s password`);
  return { ok: true, temporaryPassword: password };
}));

/** Disconnects a staff member's Google account (for example when they lose access to it). */
usersRouter.delete("/users/:id/google", canManage, handle(async (req) => {
  const id = uuidParam(req);
  const [u] = await sql<{ full_name: string; google_email: string | null }[]>`
    UPDATE users u SET google_sub = NULL, google_email = NULL, google_linked_at = NULL, updated_at = now()
      FROM (SELECT google_email FROM users WHERE id = ${id}) old
     WHERE u.id = ${id} AND u.google_sub IS NOT NULL
    RETURNING u.full_name, old.google_email`;
  if (!u) throw notFound("This account has no Google sign-in connected.");
  await audit("user.google_unlinked", { type: "user", id }, `Disconnected ${u.full_name}'s Google account${u.google_email ? ` (${u.google_email})` : ""}`);
  await emit("user_changed", { id });
  return { ok: true };
}));

usersRouter.get("/users/:id/activity", canManage, handle(async (req) => {
  const id = uuidParam(req);
  const rows = await sql<{ id: string; action: string; summary: string | null; entity_type: string | null; entity_id: string | null; ip: string | null; created_at: Date }[]>`
    SELECT id, action, summary, entity_type, entity_id, host(ip) AS ip, created_at FROM audit_logs WHERE user_id = ${id} ORDER BY created_at DESC LIMIT 100`;
  return { items: rows.map((r) => ({ id: Number(r.id), action: r.action, summary: r.summary, entityType: r.entity_type, entityId: r.entity_id, ip: r.ip, createdAt: r.created_at.toISOString() })) };
}));

export { ROLES };
