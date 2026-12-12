import { Router } from "express";
import type { EmailSettingsView } from "@bizfinder/shared/types";
import { emailAccountSchema, emailSwitchesSchema } from "@bizfinder/shared/validation";
import { sql } from "@/config/database";
import { permit, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { emailState, recordTest, removeEmailSettings, saveEmailAccount, setEmailSwitches } from "@/lib/mail/email-settings";
import { canReceiveMail, MailError, mailVia, sendWith } from "@/lib/mail/mailer";
import { testMail } from "@/lib/mail/security-mail";
import { rateLimit } from "@/middleware";
import { handle, HttpError, parseBody } from "@/utils/http";

/**
 * Settings → Accounts & security → Email codes: the account BizFinder sends from, a test email to the
 * administrator, and the switches for sign-in codes and sign-in alerts (lib/mail/email-settings.ts).
 * The app password is write-only: saved here, never sent back.
 */
export const emailAdminRouter = Router();
const canSettings = permit("settings.manage");
const NO_ACCOUNT = () => new HttpError(409, "Save the email account first.", "email_off");

async function view(): Promise<EmailSettingsView> {
  const [me, state, accounts] = await Promise.all([
    requireUser(),
    emailState(),
    sql<{ email: string }[]>`SELECT email FROM users WHERE status = 'active'`,
  ]);
  const s = state.saved;
  return {
    account: s ? { user: s.user, host: s.host, port: s.port, passwordReadable: state.account !== null } : null,
    testedAt: s?.testedAt ?? null,
    lastError: s?.lastError ?? null,
    codes: s?.codes ?? false,
    alerts: s?.alerts ?? false,
    codesActive: state.codes,
    alertsActive: state.alerts,
    via: mailVia(),
    unreachableAccounts: accounts.filter((u) => !canReceiveMail(u.email)).length,
    testTo: canReceiveMail(me.email) ? me.email : null,
  };
}

emailAdminRouter.get("/auth/email", canSettings, handle(async (_req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  return view();
}));

emailAdminRouter.put("/auth/email/account", canSettings, rateLimit({ windowMs: 15 * 60_000, max: 20, key: "email-account" }), handle(async (req) => {
  const input = parseBody(emailAccountSchema, req);
  const saved = await saveEmailAccount(input);
  if (saved.changed) {
    await audit("settings.email_account", null, `${saved.first ? "Connected" : "Changed"} the email account BizFinder sends from: ${input.user}`, {
      user: input.user, host: saved.host, port: saved.port,
    });
    await emit("settings_changed");
  }
  return view();
}));

/** Says what is wrong when it doesn't work (never a password). Codes and alerts can be turned on once one goes through. */
emailAdminRouter.post("/auth/email/test", canSettings, rateLimit({ windowMs: 15 * 60_000, max: 8, key: "email-test" }), handle(async () => {
  const me = await requireUser();
  const { saved, account } = await emailState();
  if (!saved) throw NO_ACCOUNT();
  if (!account) throw new HttpError(409, "Enter the app password again: the saved one can't be read any more.", "email_password");
  if (!canReceiveMail(me.email)) {
    throw new HttpError(422, `${me.email} can't receive email. Change your email in My account first.`, "unreachable");
  }
  try {
    await sendWith(account, await testMail({ email: me.email, fullName: me.fullName }));
  } catch (err) {
    const reason = err instanceof MailError ? err.message : "The email could not be sent.";
    if (!(err instanceof MailError)) console.error(`[mail] test email: unexpected ${(err as Error)?.name ?? "error"}`);
    await recordTest(account, false, reason);
    await audit("settings.email_test", null, "Sent a test email: it failed", { ok: false, reason });
    await emit("settings_changed");
    throw new HttpError(503, reason, "email_failed");
  }
  await recordTest(account, true);
  await audit("settings.email_test", null, "Sent a test email", { ok: true });
  await emit("settings_changed");
  return view();
}));

emailAdminRouter.patch("/auth/email", canSettings, handle(async (req) => {
  const change = parseBody(emailSwitchesSchema, req);
  const result = await setEmailSwitches(change);
  if (!result) throw NO_ACCOUNT();
  const { before, after } = result;
  const turned = [
    before.codes !== after.codes ? `sign-in codes ${after.codes ? "on" : "off"}` : null,
    before.alerts !== after.alerts ? `sign-in alerts ${after.alerts ? "on" : "off"}` : null,
  ].filter(Boolean);
  if (turned.length) {
    await audit("settings.email_switches", null, `Turned ${turned.join(" and ")}`, after);
    await emit("settings_changed");
  }
  return view();
}));

emailAdminRouter.delete("/auth/email", canSettings, handle(async () => {
  if (await removeEmailSettings()) {
    await audit("settings.email_account", null, "Removed the email account: sign-in codes and sign-in alerts stopped");
    await emit("settings_changed");
  }
  return view();
}));
