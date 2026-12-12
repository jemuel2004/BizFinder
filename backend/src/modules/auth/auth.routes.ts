import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { Role } from "@bizfinder/shared/constants";
import type { EmailCodeStep, LoginResult, SessionUser, SignedInUser } from "@bizfinder/shared/types";
import { codeEmailSchema, emailCodeSchema, loginSchema, passwordChangeSchema } from "@bizfinder/shared/validation";
import { sql, type Db } from "@/config/database";
import { requireUser } from "@/lib/auth";
import {
  cancelCode, checkCode, clearCodeCookie, codeGone, pendingCode, resendCode, sendCodeTo, startCode, stepOf, useUpCode, type CodeCheck, type PendingCode,
} from "@/lib/auth/email-codes";
import { blockedError, checkConnection, clearFailures, countAttempt, failAttempt, returnAttempt, type Attempt } from "@/lib/auth/login-guard";
import { dummyHash, hashPassword, needsRehash, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession, getCurrentUser, revokeUserSessions } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { canReceiveMail, mailEnabled, sendInBackground } from "@/lib/mail/mailer";
import { blockedMail, emailChangedMail, loginAlertMail } from "@/lib/mail/security-mail";
import { retireMedia, imageBody, mediaUrl, processImage, saveMedia } from "@/lib/media";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/middleware";
import { HttpError, handle, parseBody, unauthorized } from "@/utils/http";
import { imageUpload } from "../media/media.routes";

export const authRouter = Router();

// --- Signing in -------------------------------------------------------------------------------------
//
// Step one is the email and password. When email is set up (SMTP or the mail relay, see
// lib/mail/mailer.ts), step two is the six-digit code sent to the sign-in email (/code/verify).
// Wrong passwords and wrong codes both count as failed sign-ins (lib/auth/login-guard.ts).

type Account = { id: string; email: string; full_name: string; role: Role; status: string; must_change_password: boolean };

const signedIn = (a: Account): SignedInUser => ({ id: a.id, email: a.email, fullName: a.full_name, role: a.role, mustChangePassword: a.must_change_password });
const suspended = () => new HttpError(403, "This account is suspended. Contact an administrator.", "suspended");
const emailField = (message: string) => new HttpError(422, message, "invalid", { email: message });
const EMAIL_TAKEN = "Another staff account already uses that email address.";

/** Signs someone in: the last step, once the password (and the code, when email is set up) was right. */
async function logIn(res: Response, account: Account, alsoInTransaction?: (tx: Db) => Promise<void>) {
  await sql.begin(async (tx) => {
    await alsoInTransaction?.(tx);
    await createSession(res, account.id, "password", tx);
  });
  await clearFailures(account.email);
  await audit("auth.login", { type: "user", id: account.id }, "Signed in", {}, { userId: account.id });
}

const attemptsText = (left: number) => (left <= 3 ? ` ${left} more ${left === 1 ? "try" : "tries"} before sign-in is blocked for a few minutes.` : "");
const wrongPassword = (left: number) => new HttpError(401, `That email and password don't match.${attemptsText(left)}`, "invalid_credentials");
const codeError = (message: string, code: string) => new HttpError(422, message, code, { code: message });
const wrongCode = (left: number) => codeError(`That code isn't right.${attemptsText(left)}`, "wrong_code");

/** A wrong password or code: says how many tries are left, or blocks the address and tells the account's owner. */
async function failedLogin(attempt: Attempt, account: Account | null, wrong: (left: number) => HttpError): Promise<HttpError> {
  const failure = await failAttempt(attempt);
  if (!failure.blocked) return wrong(failure.attemptsLeft);
  if (account) {
    await audit(
      "auth.blocked", { type: "user", id: account.id },
      `Sign-in blocked for ${failure.minutes} minutes after ${failure.failures} failed attempts`, { minutes: failure.minutes }, { userId: null },
    );
    // Only at the first block until the next sign-in: failing on purpose must not flood someone's inbox.
    if (failure.first && account.status === "active" && canReceiveMail(account.email)) {
      sendInBackground(blockedMail({ email: account.email, fullName: account.full_name }, failure.failures, failure.minutes));
    }
  }
  return blockedError(failure.minutes * 60);
}

authRouter.post("/login", rateLimit({ windowMs: 60_000, max: 20, key: "login" }), handle(async (req, res): Promise<LoginResult> => {
  const { email, password } = parseBody(loginSchema, req);
  await checkConnection();
  const attempt = await countAttempt(email);
  const [account] = await sql<(Account & { password_hash: string })[]>`
    SELECT id, email, full_name, role, status, must_change_password, password_hash FROM users WHERE email = ${email}`;
  // A hash is always checked, so the time the answer takes doesn't reveal whether the email has an account.
  const hash = account?.password_hash ?? (await dummyHash());
  let given = password;
  let ok = await verifyPassword(password, hash);
  // A space copied along with the password is a common slip: also try it without leading/trailing spaces
  // (against the same hash, so this second check takes as long with or without an account).
  if (!ok && password !== password.trim() && password.trim()) {
    given = password.trim();
    ok = await verifyPassword(given, hash);
  }
  if (!account || !ok) throw await failedLogin(attempt, account ?? null, wrongPassword);
  await returnAttempt(attempt);
  if (account.status !== "active") throw suspended();
  if (needsRehash(account.password_hash)) {
    await sql`UPDATE users SET password_hash = ${await hashPassword(given)} WHERE id = ${account.id}`.catch(() => {});
  }

  if (mailEnabled()) {
    // An address that can't receive email (such as the sample accounts' @bizfinder.ph) could never get a
    // code: the person gives a real one first (/code/email), which becomes their sign-in email once they
    // enter the code sent to it.
    const reachable = canReceiveMail(account.email);
    const code = await startCode(req, res, { purpose: "login", userId: account.id, email: reachable ? account.email : null, payload: { newEmail: !reachable } });
    return { ok: true, code };
  }
  await logIn(res, account);
  return { ok: true, user: signedIn(account) };
}));

// --- The code sent by email -------------------------------------------------------------------------

const sendLimit = rateLimit({ windowMs: 15 * 60_000, max: 20, key: "code-send" });

/** What waits for a code in this browser, if anything: so the code can still be entered after the page reloads. */
authRouter.get("/code", handle(async (req, res): Promise<{ code: EmailCodeStep | null }> => {
  res.setHeader("Cache-Control", "private, no-store");
  const pending = await pendingCode(req);
  return { code: pending ? stepOf(pending) : null };
}));

authRouter.post("/code/resend", sendLimit, handle(async (req) => {
  const pending = await pendingCode(req);
  if (!pending?.email) throw codeGone();
  return { code: await resendCode(pending) };
}));

/** An address for the codes, from someone whose account has none that can receive email. */
authRouter.post("/code/email", sendLimit, handle(async (req) => {
  const { email } = parseBody(codeEmailSchema, req);
  const pending = await pendingCode(req);
  if (!pending || pending.purpose !== "login" || pending.payload.newEmail !== true) throw codeGone();
  if (!canReceiveMail(email)) throw emailField("Use an email address you can open: the code is sent to it.");
  const [taken] = await sql`SELECT 1 FROM users WHERE email = ${email} AND id <> ${pending.userId}`;
  if (taken) throw emailField(EMAIL_TAKEN);
  return { code: await sendCodeTo(pending, email) };
}));

authRouter.post("/code/cancel", handle(async (req, res) => {
  await cancelCode(req, res);
  return { ok: true };
}));

/** Anything but a right code becomes an error; `wrong` says which one for a wrong code. */
async function requireRightCode(check: CodeCheck, wrong: () => HttpError | Promise<HttpError>) {
  if (check === "wrong") throw await wrong();
  if (check === "expired") throw codeError("This code has expired. Send a new one.", "code_expired");
  if (check === "too-many") throw codeError("Too many wrong codes. Send a new one.", "code_expired");
}

/** The address became another account's in the meantime. */
function emailTaken(err: unknown): never {
  if ((err as { code?: string }).code === "23505") throw emailField(EMAIL_TAKEN);
  throw err;
}

/** Step two of a sign-in. A wrong code counts as a failed sign-in, so codes can't be guessed either. */
async function finishLogin(req: Request, res: Response, pending: PendingCode, code: string): Promise<LoginResult> {
  const [account] = await sql<Account[]>`SELECT id, email, full_name, role, status, must_change_password FROM users WHERE id = ${pending.userId}`;
  if (!account) throw codeGone();
  const attempt = await countAttempt(account.email).catch(async (err: unknown) => {
    await cancelCode(req, res); // blocked meanwhile: start again later, with the password
    throw err;
  });
  const check = await checkCode(pending, code);
  if (check !== "wrong") await returnAttempt(attempt);
  await requireRightCode(check, async () => {
    const error = await failedLogin(attempt, account, wrongCode);
    if (error.code === "login_blocked") await cancelCode(req, res);
    return error;
  });
  if (account.status !== "active") throw suspended();
  const newEmail = pending.payload.newEmail === true ? pending.email : null;
  await logIn(res, account, async (tx) => {
    await useUpCode(pending, tx);
    if (newEmail) await tx`UPDATE users SET email = ${newEmail}, updated_at = now() WHERE id = ${account.id}`.catch(emailTaken);
  });
  if (newEmail) {
    await audit("user.email_changed", { type: "user", id: account.id }, `Changed their email to ${newEmail} when signing in`, { email: [account.email, newEmail] }, { userId: account.id });
    await emit("user_changed", { id: account.id });
  }
  sendInBackground(loginAlertMail({ email: newEmail ?? account.email, fullName: account.full_name }, "password"));
  return { ok: true, user: signedIn({ ...account, email: newEmail ?? account.email }) };
}

/** Changing the sign-in email: the code proves that the person can read what is sent to the new address. */
async function finishEmailChange(pending: PendingCode, code: string): Promise<{ ok: true; user: SessionUser }> {
  const user = await requireUser();
  await requireRightCode(await checkCode(pending, code), () => codeError("That code isn't right.", "wrong_code"));
  const newEmail = pending.email!;
  await sql.begin(async (tx) => {
    await useUpCode(pending, tx);
    await tx`UPDATE users SET email = ${newEmail}, updated_at = now() WHERE id = ${user.id}`.catch(emailTaken);
  });
  await audit("user.email_changed", { type: "user", id: user.id }, `Changed their email to ${newEmail}`, { email: [user.email, newEmail] });
  await emit("user_changed", { id: user.id });
  if (canReceiveMail(user.email)) sendInBackground(emailChangedMail({ email: user.email, fullName: user.fullName }, newEmail, false));
  return { ok: true, user: { ...user, email: newEmail } };
}

authRouter.post("/code/verify", rateLimit({ windowMs: 60_000, max: 20, key: "code-verify" }), handle(async (req, res) => {
  const { code } = parseBody(emailCodeSchema, req);
  const pending = await pendingCode(req);
  if (!pending) throw codeGone();
  const result = pending.purpose === "login" ? await finishLogin(req, res, pending, code) : await finishEmailChange(pending, code);
  clearCodeCookie(res);
  return result;
}));

// --- Session --------------------------------------------------------------------------------------

authRouter.post("/logout", handle(async (req, res) => {
  const user = await getCurrentUser();
  await destroySession(req, res);
  await cancelCode(req, res);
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
  if (newPassword === currentPassword) {
    throw new HttpError(422, "Choose a password different from the current one.", "invalid", { newPassword: "Choose a password different from the current one." });
  }
  await sql`
    UPDATE users SET password_hash = ${await hashPassword(newPassword)}, must_change_password = false, password_changed_at = now(), updated_at = now()
     WHERE id = ${user.id}`;
  await revokeUserSessions(user.id, true);
  await audit("auth.password_changed", { type: "user", id: user.id }, user.mustChangePassword ? "Replaced the temporary password" : "Changed their password");
  await emit("user_changed", { id: user.id });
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
