/**
 * Sign-in security: blocks after failed sign-ins, codes sent by email, sign-in alerts, setting up email
 * in Settings, the check for requests from other sites, and the screen for temporary passwords. Runs the
 * API in this process against the LOCAL database (npm run db:start -w backend) and replaces sending with
 * a fake that keeps the messages, so nothing is ever sent. The email settings the tests make are their
 * own (lib/mail/email-settings.ts), so the email set up in the local database is never touched.
 *
 *   npm test -w backend
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.APP_URL = "http://localhost:3999";
process.env.CORS_ORIGINS = "";

const database = new URL(process.env.DATABASE_URL ?? "postgres://none@invalid/none");
if (!["127.0.0.1", "localhost", "[::1]"].includes(database.hostname)) {
  throw new Error("These tests add and remove accounts: they only run against a local database (DATABASE_URL on 127.0.0.1 or localhost).");
}

const { createApp } = await import("../src/app");
const { closeDatabase, sql } = await import("../src/config/database");
const { hashPassword } = await import("../src/lib/auth/password");
const { MailError, relayTransport, setMailTransport } = await import("../src/lib/mail/mailer");
const { EMAIL_SETTING, recordTest, saveEmailAccount, setEmailSwitches } = await import("../src/lib/mail/email-settings");
const { openSecret, sealSecret } = await import("../src/lib/secret-box");
const { getSettings } = await import("../src/lib/settings");
type Mail = import("../src/lib/mail/mailer").Mail;

const APP = process.env.APP_URL;
const PASSWORD = "Correct-Horse-Battery-42";
const RUN = Math.random().toString(36).slice(2, 8);
const created: string[] = [];
const ips: string[] = [];
/** Every address typed at sign-in, so its failure count can be removed afterwards. */
const typed = new Set<string>();
let base = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
let max = 5;

// --- Email, kept instead of sent ---------------------------------------------------------------------

let sent: Mail[] = [];
let mailFails = false;
const fakeMail = {
  via: "smtp" as const,
  send: async (mail: Mail) => {
    if (mailFails) throw new MailError("The mail server did not accept the message.");
    sent.push(mail);
  },
};
const mailTo = (to: string) => sent.filter((m) => m.to === to);
/** The newest sign-in code sent to an address. */
const codeFor = (to: string) => mailTo(to).map((m) => /^(\d{6}) is your/.exec(m.subject)?.[1]).filter(Boolean).at(-1) as string | undefined;
/** Lets the API send its alerts (they go out in the background). */
const settle = () => new Promise((r) => setTimeout(r, 250));

/** The account an administrator would connect in Settings; Google's app passwords come in groups of four. */
const SENDER = `sender.${RUN}@mailtest.ph`;
const APP_PASSWORD = "abcd efgh ijkl mnop";
const SENDER_ACCOUNT = { user: SENDER, password: APP_PASSWORD.replace(/ /g, ""), host: "smtp.gmail.com", port: 465 };

/** Email set up as in Settings (account saved, a test went through, switches as given), or not at all. */
async function useEmail(on: { codes: boolean; alerts: boolean } | null) {
  await sql`DELETE FROM system_settings WHERE key = ${EMAIL_SETTING}`;
  if (!on) return;
  await saveEmailAccount({ user: SENDER, password: APP_PASSWORD });
  await recordTest(SENDER_ACCOUNT, true);
  await setEmailSwitches(on);
}

// --- A browser: its own cookies and IP address --------------------------------------------------------

let ipCount = 0;
class Browser {
  jar = new Map<string, string>();
  ip = `203.0.113.${(ipCount++ % 250) + 1}`;
  constructor() {
    ips.push(this.ip);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any; headers: Headers }> {
    const h: Record<string, string> = { "x-forwarded-for": this.ip, "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36", ...headers };
    if (this.jar.size) h.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) h["content-type"] = "application/json";
    // Browsers say where every change comes from.
    if (method !== "GET" && !("origin" in h) && !("sec-fetch-site" in h)) h.origin = APP!;
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair, ...attrs] = cookie.split(";");
      const name = pair.slice(0, pair.indexOf("=")).trim();
      const value = pair.slice(pair.indexOf("=") + 1).trim();
      const expires = attrs.map((a) => /^\s*expires=(.*)$/i.exec(a)?.[1]).find(Boolean);
      if (!value || (expires && new Date(expires).getTime() < Date.now())) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  }
  login(email: string, password = PASSWORD) {
    typed.add(email);
    return this.call("POST", "/api/auth/login", { email, password });
  }
  verify(code: string) {
    return this.call("POST", "/api/auth/code/verify", { code });
  }
}

// --- Accounts ------------------------------------------------------------------------------------------

const address = (name: string) => `${name}.${RUN}@mailtest.ph`;
async function makeUser(name: string, opts: { email?: string; role?: string; mustChange?: boolean; hash?: string } = {}) {
  const email = opts.email ?? address(name);
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO users (email, full_name, password_hash, role, must_change_password)
    VALUES (${email}, ${`Test ${name}`}, ${opts.hash ?? (await hashPassword(PASSWORD))}, ${opts.role ?? "analyst"}, ${opts.mustChange ?? false})
    RETURNING id`;
  created.push(u.id);
  return { id: u.id, email };
}
const keyOf = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
/** Ends the block on an address at once, as if its minutes had passed. */
const liftBlock = (email: string) => sql`UPDATE login_failures SET blocked_until = now() - interval '1 second' WHERE email_hash = ${keyOf(email)}`;
const nextIp = () => new Browser();

before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  max = (await getSettings())["security.maxLoginAttempts"];
  setMailTransport(fakeMail);
  // Left over by an earlier run that stopped half-way (these test addresses are never real visitors).
  await sql`DELETE FROM login_attempts WHERE ip << '203.0.113.0/24'::inet`;
});

after(async () => {
  setMailTransport(null);
  await useEmail(null);
  await new Promise((r) => server.close(r));
  if (created.length) {
    await sql`DELETE FROM audit_logs WHERE entity_type = 'user' AND entity_id = ANY(${created})`;
    // Settings changes made by the test administrators.
    await sql`DELETE FROM audit_logs WHERE entity_type IS NULL AND user_id = ANY(${created})`;
    await sql`DELETE FROM users WHERE id = ANY(${created})`;
  }
  await sql`DELETE FROM login_attempts WHERE host(ip) = ANY(${ips})`;
  await sql`DELETE FROM login_failures WHERE email_hash = ANY(${[...typed].map(keyOf)})`;
  await closeDatabase();
});

beforeEach(async () => {
  sent = [];
  mailFails = false;
  await useEmail(null);
});

// --- Without email: the password is enough, failures block ------------------------------------------------

describe("blocking after failed sign-ins", () => {
  test("the right password signs in, and the session works", async () => {
    const user = await makeUser("plain");
    const b = nextIp();
    const res = await b.login(user.email);
    assert.equal(res.status, 200);
    assert.equal(res.body.user.email, user.email);
    assert.equal(res.body.code, undefined);
    const me = await b.call("GET", "/api/auth/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.signInMethod, "password");
  });

  test("wrong passwords count down, then block the address for 5 minutes, even for the right password", async () => {
    await useEmail({ codes: false, alerts: true });
    const user = await makeUser("blocked");
    const b = nextIp();
    for (let i = 1; i < max; i++) {
      const res = await b.login(user.email, "wrong password");
      assert.equal(res.status, 401);
      assert.equal(res.body.code, "invalid_credentials");
      const left = max - i;
      if (left <= 3) assert.match(res.body.error, new RegExp(`${left} more tr(y|ies)`));
    }
    const blocked = await b.login(user.email, "wrong password");
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, "login_blocked");
    assert.ok(blocked.body.retryAfter > 280 && blocked.body.retryAfter <= 300, `retryAfter ${blocked.body.retryAfter}`);
    assert.equal(blocked.headers.get("retry-after"), String(blocked.body.retryAfter));
    const right = await b.login(user.email);
    assert.equal(right.status, 429, "the right password is refused while blocked");
    // From another connection too: the block is on the address.
    assert.equal((await nextIp().login(user.email)).status, 429);
    await settle();
    assert.equal(mailTo(user.email).filter((m) => /blocked/.test(m.subject)).length, 1, "the owner is told once");
    const [row] = await sql`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'auth.blocked' AND entity_id = ${user.id}`;
    assert.equal(row.n, 1);
  });

  test("blocks grow: 5, then 10, then 15 minutes; the owner is emailed at the first only", async () => {
    await useEmail({ codes: false, alerts: true });
    const user = await makeUser("escalate");
    const minutes: number[] = [];
    for (let round = 0; round < 4; round++) {
      const b = nextIp();
      let res;
      for (let i = 0; i < max; i++) res = await b.login(user.email, "nope");
      assert.equal(res!.status, 429);
      minutes.push(Math.ceil(res!.body.retryAfter / 60));
      await liftBlock(user.email);
    }
    assert.deepEqual(minutes, [5, 10, 15, 15]);
    await settle();
    assert.equal(mailTo(user.email).length, 1);
  });

  test("an address without an account is counted and blocked the same way", async () => {
    const b = nextIp();
    const email = address("nobody");
    let res;
    for (let i = 0; i < max; i++) res = await b.login(email, "guess");
    assert.equal(res!.status, 429);
    assert.equal(res!.body.code, "login_blocked");
  });

  test("a space copied along with the password still signs in; the same slip on an unknown address fails", async () => {
    const user = await makeUser("spaces");
    assert.equal((await nextIp().login(user.email, ` ${PASSWORD} `)).status, 200);
    const unknown = await nextIp().login(address("nobody-spaces"), ` ${PASSWORD} `);
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.code, "invalid_credentials");
  });

  test("signing in clears the count", async () => {
    const user = await makeUser("clears");
    const b = nextIp();
    for (let i = 0; i < max - 1; i++) assert.equal((await b.login(user.email, "wrong")).status, 401);
    assert.equal((await b.login(user.email)).status, 200);
    for (let i = 0; i < max - 1; i++) assert.equal((await nextIp().login(user.email, "wrong")).status, 401, "a fresh count after signing in");
  });

  test("one connection failing for many addresses is stopped", async () => {
    const b = nextIp();
    await sql`INSERT INTO login_attempts (ip, success) SELECT ${b.ip}::inet, false FROM generate_series(1, 60)`;
    const res = await b.login(address("whoever"), "x");
    assert.equal(res.status, 429);
    assert.equal(res.body.code, "rate_limited");
    assert.ok(res.body.retryAfter > 0);
  });

  test("an administrator's password reset lifts the block", async () => {
    const admin = await makeUser("admin", { role: "admin" });
    const user = await makeUser("reset");
    for (let i = 0; i < max; i++) await nextIp().login(user.email, "wrong");
    assert.equal((await nextIp().login(user.email)).status, 429);
    const a = nextIp();
    assert.equal((await a.login(admin.email)).status, 200);
    const reset = await a.call("POST", `/api/admin/users/${user.id}/reset-password`);
    assert.equal(reset.status, 200);
    const res = await nextIp().login(user.email, reset.body.temporaryPassword);
    assert.equal(res.status, 200);
  });
});

// --- With email: a code after the password ---------------------------------------------------------------

describe("codes sent by email", () => {
  beforeEach(() => useEmail({ codes: true, alerts: true }));

  test("the right password asks for the code; the right code signs in once; an alert follows", async () => {
    const user = await makeUser("twostep");
    const b = nextIp();
    const res = await b.login(user.email);
    assert.equal(res.status, 200);
    assert.equal(res.body.user, undefined);
    assert.deepEqual({ ...res.body.code, expiresIn: 0 }, { purpose: "login", email: user.email, expiresIn: 0, resendIn: 60 });
    assert.equal((await b.call("GET", "/api/auth/me")).status, 401, "not signed in before the code");
    const code = codeFor(user.email);
    assert.match(code ?? "", /^\d{6}$/);
    const pending = await b.call("GET", "/api/auth/code");
    assert.equal(pending.body.code.email, user.email, "the step survives a reload");

    const wrong = await b.verify(code === "000000" ? "111111" : "000000");
    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.code, "wrong_code");
    const ok = await b.verify(`${code!.slice(0, 3)} ${code!.slice(3)}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.email, user.email);
    assert.equal((await b.call("GET", "/api/auth/me")).status, 200);
    assert.equal((await b.verify(code!)).body.code, "code_gone", "a code works once");
    await settle();
    assert.ok(mailTo(user.email).some((m) => /New sign-in/.test(m.subject)), "sign-in alert");
  });

  test("a code is useless in another browser", async () => {
    const user = await makeUser("otherbrowser");
    await nextIp().login(user.email);
    const res = await nextIp().verify(codeFor(user.email)!);
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "code_gone");
  });

  test("wrong codes count as failed sign-ins and end in a block", async () => {
    const user = await makeUser("guesser");
    const b = nextIp();
    await b.login(user.email);
    const code = codeFor(user.email)!;
    const wrongCode = code === "123456" ? "654321" : "123456";
    let res;
    for (let i = 0; i < max; i++) res = await b.verify(wrongCode);
    assert.equal(res!.status, 429);
    assert.equal(res!.body.code, "login_blocked");
    assert.equal((await b.verify(code)).body.code, "code_gone", "the sign-in was given up");
    assert.equal((await nextIp().login(user.email)).status, 429);
  });

  test("a new code waits a minute, and replaces the old one", async () => {
    const user = await makeUser("resend");
    const b = nextIp();
    await b.login(user.email);
    const first = codeFor(user.email)!;
    const soon = await b.call("POST", "/api/auth/code/resend");
    assert.equal(soon.status, 429);
    assert.equal(soon.body.code, "too_soon");
    assert.ok(soon.body.retryAfter > 0);
    await sql`UPDATE email_codes SET sent_at = now() - interval '61 seconds' WHERE user_id = ${user.id} AND used_at IS NULL`;
    const again = await b.call("POST", "/api/auth/code/resend");
    assert.equal(again.status, 200);
    const second = codeFor(user.email)!;
    assert.equal(mailTo(user.email).length, 2);
    if (first !== second) assert.equal((await b.verify(first)).body.code, "wrong_code", "the first code stopped working");
    assert.equal((await b.verify(second)).status, 200);
  });

  test("a code that could not be sent fails clearly and doesn't count as a failure", async () => {
    const user = await makeUser("mailfail");
    mailFails = true;
    const res = await nextIp().login(user.email);
    assert.equal(res.status, 503);
    assert.equal(res.body.code, "email_failed");
    mailFails = false;
    const [row] = await sql`SELECT failures FROM login_failures WHERE email_hash = ${keyOf(user.email)}`;
    assert.equal(row?.failures ?? 0, 0);
  });

  test("an account on an address that can't receive email gives a real one first", async () => {
    const taken = await makeUser("taken");
    const user = await makeUser("sample", { email: `sample.${RUN}@bizfinder.ph` });
    const b = nextIp();
    const res = await b.login(user.email);
    assert.equal(res.body.code.email, null);
    assert.equal(sent.length, 0, "nothing is sent to @bizfinder.ph");
    assert.equal((await b.call("POST", "/api/auth/code/email", { email: "someone@example.com" })).status, 422);
    assert.equal((await b.call("POST", "/api/auth/code/email", { email: taken.email })).status, 422);
    const real = address("real");
    const step = await b.call("POST", "/api/auth/code/email", { email: real });
    assert.equal(step.status, 200);
    assert.equal(step.body.code.email, real);
    const ok = await b.verify(codeFor(real)!);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.email, real);
    const [row] = await sql`SELECT email FROM users WHERE id = ${user.id}`;
    assert.equal(row.email, real, "the real address is now the sign-in email");
  });

  test("a new sign-in email counts once its code is entered; the old address is told", async () => {
    const user = await makeUser("mover");
    const b = nextIp();
    await b.login(user.email);
    await b.verify(codeFor(user.email)!);
    const next = address("moved");
    const res = await b.call("PATCH", "/api/auth/me/email", { email: next, currentPassword: PASSWORD });
    assert.equal(res.status, 200);
    assert.equal(res.body.code.email, next);
    let [row] = await sql`SELECT email FROM users WHERE id = ${user.id}`;
    assert.equal(row.email, user.email, "not changed before the code");
    const ok = await b.verify(codeFor(next)!);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.email, next);
    [row] = await sql`SELECT email FROM users WHERE id = ${user.id}`;
    assert.equal(row.email, next);
    await settle();
    assert.ok(mailTo(user.email).some((m) => /sign-in email was changed/.test(m.subject)), "the old address is told");
  });
});

// --- Setting up email in Settings --------------------------------------------------------------------------

describe("setting up email in Settings", () => {
  async function signedInAdmin(name: string) {
    const admin = await makeUser(name, { role: "admin" });
    const b = nextIp();
    assert.equal((await b.login(admin.email)).status, 200);
    return { admin, b };
  }

  test("the app password is kept encrypted, and never sent back or logged", async () => {
    const { b } = await signedInAdmin("emailadmin");
    const empty = await b.call("GET", "/api/admin/auth/email");
    assert.equal(empty.status, 200);
    assert.equal(empty.body.account, null);
    assert.equal(empty.body.codesActive, false);

    const res = await b.call("PUT", "/api/admin/auth/email/account", { user: SENDER, password: APP_PASSWORD });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.account, { user: SENDER, host: "smtp.gmail.com", port: 465, passwordReadable: true });
    assert.equal(res.body.testedAt, null);
    const [row] = await sql<{ value: { password: string } }[]>`SELECT value FROM system_settings WHERE key = ${EMAIL_SETTING}`;
    assert.ok(!JSON.stringify(row.value).includes("abcd"), "not stored as text");
    assert.equal(openSecret(row.value.password, "email-password"), SENDER_ACCOUNT.password, "stored without Google's spaces");
    assert.ok(!JSON.stringify((await b.call("GET", "/api/admin/auth/email")).body).includes("abcd"), "never sent back");
    const logs = await sql`SELECT summary, details FROM audit_logs WHERE action = 'settings.email_account' AND details->>'user' = ${SENDER}`;
    assert.ok(logs.length >= 1);
    assert.ok(!JSON.stringify(logs).includes("abcd"), "not in the audit log");

    assert.equal((await b.call("PUT", "/api/admin/auth/email/account", { user: SENDER })).status, 200, "saved again without it: it is kept");
    const other = await b.call("PUT", "/api/admin/auth/email/account", { user: address("other-sender") });
    assert.equal(other.status, 422, "another address needs its own password");
    assert.ok(other.body.fieldErrors.password);
    const badPort = await b.call("PUT", "/api/admin/auth/email/account", { user: SENDER, port: 8080 });
    assert.equal(badPort.status, 422);
  });

  test("codes and alerts wait for a test email that went through; a new app password pauses them", async () => {
    const { admin, b } = await signedInAdmin("emailsetup");
    await b.call("PUT", "/api/admin/auth/email/account", { user: SENDER, password: APP_PASSWORD });
    const early = await b.call("PATCH", "/api/admin/auth/email", { codes: true });
    assert.equal(early.status, 409);
    assert.equal(early.body.code, "email_untested");

    mailFails = true;
    const failed = await b.call("POST", "/api/admin/auth/email/test");
    assert.equal(failed.status, 503);
    assert.equal(failed.body.code, "email_failed");
    assert.match(failed.body.error, /did not accept/);
    const afterFailure = (await b.call("GET", "/api/admin/auth/email")).body;
    assert.equal(afterFailure.testedAt, null);
    assert.match(afterFailure.lastError, /did not accept/);

    mailFails = false;
    const ok = await b.call("POST", "/api/admin/auth/email/test");
    assert.equal(ok.status, 200);
    assert.ok(ok.body.testedAt);
    assert.equal(ok.body.lastError, null);
    assert.ok(mailTo(admin.email).some((m) => /test email/.test(m.subject)), "the test went to the administrator");

    const on = await b.call("PATCH", "/api/admin/auth/email", { codes: true, alerts: true });
    assert.equal(on.status, 200);
    assert.equal(on.body.codesActive, true);
    assert.equal(on.body.alertsActive, true);
    const user = await makeUser("aftersetup");
    assert.equal((await nextIp().login(user.email)).body.code?.email, user.email, "signing in now asks for a code");

    const changed = await b.call("PUT", "/api/admin/auth/email/account", { user: SENDER, password: "wxyz wxyz wxyz wxyz" });
    assert.equal(changed.body.codes, true, "the switch stays on");
    assert.equal(changed.body.codesActive, false, "but waits for the next test");
    assert.ok((await nextIp().login(user.email)).body.user, "meanwhile the password is enough");

    const off = await b.call("DELETE", "/api/admin/auth/email");
    assert.equal(off.status, 200);
    assert.equal(off.body.account, null);
  });

  test("only administrators reach the email settings", async () => {
    const analyst = await makeUser("emailanalyst");
    const b = nextIp();
    await b.login(analyst.email);
    assert.equal((await b.call("GET", "/api/admin/auth/email")).status, 403);
    assert.equal((await b.call("PUT", "/api/admin/auth/email/account", { user: SENDER, password: APP_PASSWORD })).status, 403);
    assert.equal((await nextIp().call("GET", "/api/admin/auth/email")).status, 401);
  });

  test("the website's relay gets the account with each email, and only with the shared secret", async () => {
    const { createServer } = await import("node:http");
    let got: { auth?: string; body?: Record<string, unknown> } = {};
    let status = 200;
    const relay = createServer((req, res) => {
      let data = "";
      req.on("data", (chunk) => (data += chunk));
      req.on("end", () => {
        got = { auth: req.headers.authorization, body: JSON.parse(data) };
        res.writeHead(status, { "content-type": "application/json" }).end(status === 200 ? '{"ok":true}' : '{"error":"SECRET"}');
      });
    });
    await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(relay.address() as AddressInfo).port}/api/send-mail`;
    const mail = { to: address("relay-to"), subject: "Hello", text: "Hello", html: "<p>Hello</p>" };
    const secret = "s".repeat(32);
    try {
      await relayTransport(SENDER_ACCOUNT, url, secret).send(mail, "Site\r\nBcc: x");
      assert.equal(got.auth, `Bearer ${secret}`);
      assert.deepEqual(got.body?.smtp, SENDER_ACCOUNT);
      assert.equal(got.body?.to, mail.to);
      assert.equal(got.body?.fromName, "SiteBcc: x", "no line breaks in the sender's name");
      status = 401;
      await assert.rejects(relayTransport(SENDER_ACCOUNT, url, "wrong").send(mail, "Site"), /PROXY_SECRET/);
      await assert.rejects(relayTransport(SENDER_ACCOUNT, "http://relay.example/api/send-mail", secret).send(mail, "Site"), /https/, "never unencrypted to another computer");
    } finally {
      await new Promise((r) => relay.close(r));
    }
  });

  test("a sealed secret opens only unchanged, and only for what it was sealed for", () => {
    const sealed = sealSecret("app password", "email-password");
    assert.equal(openSecret(sealed, "email-password"), "app password");
    assert.equal(openSecret(sealed, "another-purpose"), null);
    const last = sealed.at(-1) === "A" ? "B" : "A";
    assert.equal(openSecret(`${sealed.slice(0, -1)}${last}`, "email-password"), null);
    assert.notEqual(sealSecret("app password", "email-password"), sealed, "a new nonce each time");
  });
});

// --- Sessions and the rest ---------------------------------------------------------------------------------

describe("sessions and requests", () => {
  test("changes from another site are refused; the site itself and scripts are not", async () => {
    const user = await makeUser("csrf");
    const b = nextIp();
    await b.login(user.email);
    const evil = await b.call("PATCH", "/api/auth/me", { fullName: "Evil" }, { origin: "https://evil.example" });
    assert.equal(evil.status, 403);
    assert.equal(evil.body.code, "bad_origin");
    const crossSite = await b.call("PATCH", "/api/auth/me", { fullName: "Evil" }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" });
    assert.equal(crossSite.status, 403);
    const noOrigin = await b.call("PATCH", "/api/auth/me", { fullName: "Evil" }, { "sec-fetch-site": "", origin: "" });
    assert.equal(noOrigin.status, 403, "a cookie without an origin");
    assert.equal((await b.call("PATCH", "/api/auth/me", { fullName: "Same Site" }, { "sec-fetch-site": "same-origin" })).status, 200);
    assert.equal((await b.call("PATCH", "/api/auth/me", { fullName: "App Url" })).status, 200);
    assert.equal((await nextIp().call("POST", "/api/auth/login", { email: user.email, password: "x" }, { origin: "" })).status, 401, "no cookie, no origin: a script");
  });

  test("signing in replaces the session the browser came with", async () => {
    const user = await makeUser("fixation");
    const b = nextIp();
    await b.login(user.email);
    const first = b.jar.get("bizfinder_session")!;
    await b.login(user.email);
    assert.notEqual(b.jar.get("bizfinder_session"), first);
    const [row] = await sql`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${user.id}`;
    assert.equal(row.n, 1, "the old session ended");
  });

  test("a temporary password opens nothing in the console until it is replaced", async () => {
    const user = await makeUser("temporary", { mustChange: true });
    const b = nextIp();
    await b.login(user.email);
    const blocked = await b.call("GET", "/api/admin/counts");
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, "password_change_required");
    assert.equal((await b.call("GET", "/api/auth/me")).status, 200);
    const changed = await b.call("POST", "/api/auth/password", { currentPassword: PASSWORD, newPassword: "A-brand-new-password-7" });
    assert.equal(changed.status, 200);
    assert.equal((await b.call("GET", "/api/admin/counts")).status, 200);
  });

  test("an older password hash is upgraded at sign-in", async () => {
    const { scryptSync, randomBytes } = await import("node:crypto");
    const salt = randomBytes(16);
    const key = scryptSync(PASSWORD.normalize("NFKC"), salt, 64, { N: 16384, r: 8, p: 1 });
    const user = await makeUser("oldhash", { hash: ["scrypt", 16384, 8, 1, salt.toString("base64"), key.toString("base64")].join("$") });
    assert.equal((await nextIp().login(user.email)).status, 200);
    const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
    assert.match(row.password_hash, /^scrypt\$32768\$8\$3\$/);
    assert.equal((await nextIp().login(user.email)).status, 200, "the new hash works");
  });
});
