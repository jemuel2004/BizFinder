import { Router } from "express";
import type { EmailStatus } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { permit, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canReceiveMail, MailError, mailEnabled, mailVia, sendMail } from "@/lib/mail/mailer";
import { testMail } from "@/lib/mail/security-mail";
import { rateLimit } from "@/middleware";
import { handle, HttpError } from "@/utils/http";

/**
 * Settings → Accounts & security → Email and two-step sign-in. Email is set up on the server
 * (SMTP_USER/SMTP_PASSWORD, or MAIL_RELAY_SECRET with the website's mail relay), never here: these
 * routes only say whether it works, and send a test email to the administrator's own address.
 */
export const emailAdminRouter = Router();
const canSettings = permit("settings.manage");

emailAdminRouter.get("/auth/email", canSettings, handle(async (_req, res): Promise<EmailStatus> => {
  res.setHeader("Cache-Control", "private, no-store");
  const me = await requireUser();
  const accounts = await sql<{ email: string }[]>`SELECT email FROM users WHERE status = 'active'`;
  return {
    enabled: mailEnabled(),
    via: mailVia(),
    unreachableAccounts: accounts.filter((u) => !canReceiveMail(u.email)).length,
    testTo: canReceiveMail(me.email) ? me.email : null,
  };
}));

/** Says what is wrong when it doesn't work (never a password or an address). */
emailAdminRouter.post("/auth/email/test", canSettings, rateLimit({ windowMs: 15 * 60_000, max: 5, key: "email-test" }), handle(async () => {
  const me = await requireUser();
  if (!mailEnabled()) throw new HttpError(409, "Email isn't set up yet: run setup-email.bat, or follow docs/DEPLOYMENT.md, step 8.", "email_off");
  if (!canReceiveMail(me.email)) {
    throw new HttpError(422, `${me.email} can't receive email. Change your email in My account first.`, "unreachable");
  }
  try {
    await sendMail(await testMail({ email: me.email, fullName: me.fullName }));
  } catch (err) {
    const reason = err instanceof MailError ? err.message : "The email could not be sent.";
    await audit("settings.email_test", null, "Sent a test email: it failed", { ok: false, reason });
    throw new HttpError(503, reason, "email_failed");
  }
  await audit("settings.email_test", null, "Sent a test email", { ok: true });
  return { ok: true, to: me.email };
}));
