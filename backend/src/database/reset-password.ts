/**
 * Sets a staff member's password from the command line: for a forgotten password, an account blocked
 * after too many failed sign-ins, or a suspended one. Works on any database DATABASE_URL points to,
 * also a deployed one (set DATABASE_URL to its connection string first).
 *
 *   npm run user:password -- admin@bizfinder.ph                     a temporary password, changed at the next sign-in
 *   npm run user:password -- admin@bizfinder.ph "my new password"   that password
 *
 * It also lifts a sign-in block, reactivates a suspended account, ends sign-ins waiting for an email
 * code and signs the person out everywhere.
 */
import { sql } from "@/config/database";
import { audit } from "@/lib/audit";
import { clearFailures } from "@/lib/auth/login-guard";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";
import { cancelPendingCodes } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

async function main() {
  const [rawEmail, chosen] = process.argv.slice(2).filter((a) => a !== "--");
  const email = rawEmail?.trim().toLowerCase();
  if (!email || !email.includes("@")) fail('Usage: npm run user:password -- <email> ["new password"]');
  const [user] = await sql<{ id: string; full_name: string; status: string }[]>`SELECT id, full_name, status FROM users WHERE email = ${email}`;
  if (!user) {
    const all = await sql<{ email: string }[]>`SELECT email FROM users ORDER BY email`;
    fail(`No staff account uses ${email}. Accounts in this database: ${all.map((u) => u.email).join(", ") || "none"}.`);
  }
  const min = (await getSettings())["security.passwordMinLength"];
  if (chosen !== undefined && chosen.length < min) fail(`Use at least ${min} characters (Settings → Accounts & security).`);
  const password = chosen ?? temporaryPassword();
  await sql`
    UPDATE users SET password_hash = ${await hashPassword(password)}, must_change_password = ${chosen === undefined}, status = 'active',
           password_changed_at = now(), updated_at = now()
     WHERE id = ${user.id}`;
  const { wasBlocked } = await clearFailures(email);
  await cancelPendingCodes(user.id);
  await sql`DELETE FROM sessions WHERE user_id = ${user.id}`;
  await audit("user.password_reset", { type: "user", id: user.id }, `Reset ${user.full_name}'s password from the command line`, { source: "command line" }, { userId: null });

  console.log(`\n✔ ${user.full_name} (${email}) can sign in now.`);
  if (chosen === undefined) console.log(`\n  Temporary password (shown once):\n\n      ${password}\n\n  A new password is chosen right after signing in.`);
  else console.log("  Password set as given.");
  if (user.status !== "active") console.log("  The account was suspended and is active again.");
  if (wasBlocked) console.log("  Lifted the sign-in block.");
  console.log("  Any open sessions of this account were signed out.\n");
}

main()
  .catch((err) => fail((err as Error).message))
  .finally(() => sql.end({ timeout: 5 }));
