/**
 * Turns sign-in codes and sign-in alerts off from the command line: for when email stopped working and
 * nobody can sign in, because every sign-in with a password waits for a code that never arrives. Works on
 * any database DATABASE_URL points to, also a deployed one (set DATABASE_URL to its connection string
 * first). The email account stays saved: send a test email in Settings → Accounts & security and turn
 * codes on again once it goes through.
 *
 *   npm run email:off
 */
import { sql } from "@/config/database";
import { audit } from "@/lib/audit";
import { setEmailSwitches } from "@/lib/mail/email-settings";

async function main() {
  const result = await setEmailSwitches({ codes: false, alerts: false });
  if (!result) {
    console.log("\n✔ Email isn't set up in this database: signing in already needs only the password.\n");
    return;
  }
  const { before } = result;
  if (before.codes || before.alerts) {
    await audit("settings.email_switches", null, "Turned sign-in codes and sign-in alerts off from the command line", { codes: false, alerts: false, source: "command line" }, { userId: null });
  }
  console.log(`\n✔ Sign-in codes and sign-in alerts are off${before.codes || before.alerts ? "" : " (they already were)"}: signing in needs only the password.`);
  console.log("  The email account is still saved. Once a test email goes through in Settings → Accounts & security → Email codes,");
  console.log("  turn them on again there.\n");
}

main()
  .catch((err) => {
    console.error(`\n✖ ${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
