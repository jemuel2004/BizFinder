"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, CircleAlert, CircleCheck, ExternalLink, Eye, EyeOff, Lightbulb, Mail, Pencil, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatRelative } from "@bizfinder/shared/format";
import type { EmailSettingsView } from "@bizfinder/shared/types";
import { SMTP_PORTS } from "@bizfinder/shared/validation";
import { EmailText } from "@/components/auth/email-text";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { ClientError, getJson, send } from "@/lib/client";
import { live } from "@/lib/live";
import { SwitchRow } from "@/components/ui/switch";
import { PanelHeader, Step, type Status } from "./parts";

/**
 * Settings → Accounts & security → Email codes, in three steps: connect the account the emails come from
 * (a Gmail address and an app password), send a test email, turn codes and alerts on. The app password
 * goes to the API once and is never shown again.
 */

const API = "/api/admin/auth/email";
const GMAIL = "smtp.gmail.com";
const APP_PASSWORDS = "https://myaccount.google.com/apppasswords";

/** What the section's badge and tile say. */
export function emailStatus(v: EmailSettingsView | null): Status {
  if (!v?.account) return { tone: "warning", label: "Not set up" };
  if (!v.account.passwordReadable) return { tone: "warning", label: "Enter the app password again" };
  if (!v.testedAt) return { tone: "warning", label: v.codes || v.alerts ? "Paused: send a test email" : "Send a test email" };
  if (v.codesActive) return { tone: "success", label: v.alertsActive ? "Codes and alerts on" : "Codes on" };
  if (v.alertsActive) return { tone: "primary", label: "Alerts only" };
  return { tone: "neutral", label: "Off" };
}

type Busy = "save" | "test" | "codes" | "alerts" | "remove" | null;

export function EmailCodesPanel({ view, onChange, googleReady, onOpenGoogle }: { view: EmailSettingsView; onChange: (v: EmailSettingsView) => void; googleReady: boolean; onOpenGoogle: () => void }) {
  const account = view.account;
  const ready = !!account?.passwordReadable;
  const tested = ready && !!view.testedAt;
  const [editing, setEditing] = useState(!ready);
  const [user, setUser] = useState(account?.user ?? "");
  const [password, setPassword] = useState("");
  const [host, setHost] = useState(account?.host ?? GMAIL);
  const [port, setPort] = useState(account?.port ?? 465);
  const [advanced, setAdvanced] = useState(!!account && account.host !== GMAIL);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Busy>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const update = (next: EmailSettingsView) => {
    onChange(next);
    // This tab and the others show it at once.
    live.announce("settings_changed");
  };

  const startEditing = () => {
    setUser(account?.user ?? "");
    setHost(account?.host ?? GMAIL);
    setPort(account?.port ?? 465);
    setPassword("");
    setErrors({});
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setErrors({});
    try {
      const next = await send<EmailSettingsView>(`${API}/account`, "PUT", { user: user.trim(), ...(password.trim() ? { password } : {}), host: host.trim() || GMAIL, port });
      update(next);
      setPassword("");
      setEditing(false);
      setTestResult(null);
      toast.success("Email account saved", { description: next.testedAt ? undefined : "Next, send a test email." });
    } catch (err) {
      const error = err as ClientError;
      setErrors(error.fieldErrors ?? { _: error.message });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    setTestResult(null);
    try {
      const next = await send<EmailSettingsView>(`${API}/test`, "POST");
      update(next);
      setTestResult({ ok: true, text: `Sent to ${next.testTo ?? "your address"}. It should arrive within a minute (look in the spam folder too).` });
    } catch (err) {
      setTestResult({ ok: false, text: (err as ClientError).message });
      // The API noted the failure: codes and alerts wait for a test that goes through.
      getJson<EmailSettingsView>(API).then(update, () => {});
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (which: "codes" | "alerts", on: boolean) => {
    if (which === "codes" && on && !confirm("Turn on sign-in codes? From now on, everyone who signs in with a password also enters a code sent to their email.")) return;
    setBusy(which);
    try {
      update(await send<EmailSettingsView>(API, "PATCH", { [which]: on }));
      toast.success(`Sign-in ${which} ${on ? "on" : "off"}`);
    } catch (err) {
      toast.error("That didn't work", { description: (err as ClientError).message });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirm("Remove the email account? Sign-in codes and sign-in alerts stop, and signing in needs only the password.")) return;
    setBusy("remove");
    try {
      update(await send<EmailSettingsView>(API, "DELETE"));
      setUser("");
      setPassword("");
      setHost(GMAIL);
      setPort(465);
      setAdvanced(false);
      setEditing(true);
      setTestResult(null);
      toast.success("Email account removed");
    } catch (err) {
      toast.error("That didn't work", { description: (err as ClientError).message });
    } finally {
      setBusy(null);
    }
  };

  const paused = (view.codes || view.alerts) && !tested;

  return (
    <div className="card overflow-hidden">
      <PanelHeader icon={<Mail />} title="Sign-in codes by email" status={emailStatus(view)}>
        After the password, staff enter a 6-digit code sent to their email, so a stolen password alone opens nothing. Staff can also get an email after each sign-in.
      </PanelHeader>

      <ol className="divide-y divide-line">
        <Step n={1} title="Connect the email account the codes come from" done={ready && !editing}>
          {ready && !editing ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-muted/40 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium"><EmailText email={account!.user} /></p>
                <p className="mt-0.5 text-xs text-subtle">{account!.host === GMAIL ? "Gmail" : account!.host}, port {account!.port} · app password saved</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="secondary" onClick={startEditing} disabled={busy !== null}><Pencil /> Change</Button>
                <Button size="sm" variant="ghost" onClick={() => void remove()} loading={busy === "remove"} disabled={busy !== null && busy !== "remove"}><Trash2 /> Remove</Button>
              </div>
            </div>
          ) : (
            <form onSubmit={save} className="max-w-xl space-y-3.5" noValidate>
              {account && !account.passwordReadable && (
                <p className="rounded-xl bg-warning-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-warning-ink">
                  The saved app password can&apos;t be read any more: the server&apos;s secret (PROXY_SECRET) changed after it was saved. Enter it again.
                </p>
              )}
              <Field label="Email address" hint="A Gmail address works best. Everyone sees the address the emails come from, so an account just for this site is ideal." error={errors.user}>
                {(id, describedBy) => (
                  <Input id={id} aria-describedby={describedBy} aria-invalid={!!errors.user} type="email" inputMode="email" value={user} onChange={(e) => setUser(e.target.value)} placeholder="name@gmail.com" autoComplete="off" spellCheck={false} />
                )}
              </Field>
              <Field
                label="App password"
                hint={ready ? "Saved. Leave it empty to keep it; it is never shown again." : <>Not the password you sign in to Google with: a 16-letter app password from{" "}
                  {/* nowrap: the full stop stays with the link instead of starting a line. */}
                  <span className="whitespace-nowrap"><a href={APP_PASSWORDS} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-0.5">myaccount.google.com/apppasswords <ExternalLink className="size-3" /></a>.</span> Spaces don&apos;t matter.</>}
                error={errors.password}
              >
                {(id, describedBy) => <SecretInput id={id} describedBy={describedBy} invalid={!!errors.password} value={password} onChange={setPassword} placeholder={ready ? "••••••••••••••••" : "abcd efgh ijkl mnop"} />}
              </Field>
              <Disclosure title="How do I get an app password?">
                <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-muted">
                  <li>Sign in to Google with the Gmail account the emails should come from.</li>
                  <li>Turn on <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer" className="link">2-Step Verification</a> for it, if it isn&apos;t on yet: Google offers app passwords only then.</li>
                  <li>Open <a href={APP_PASSWORDS} target="_blank" rel="noreferrer" className="link">myaccount.google.com/apppasswords</a>, type a name such as “BizFinder” and press <strong className="font-medium text-foreground">Create</strong>.</li>
                  <li>Copy the 16 letters Google shows into the field above.</li>
                </ol>
              </Disclosure>
              <Disclosure title="Another email provider" open={advanced} onToggle={setAdvanced}>
                <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                  <Field label="Mail server (SMTP)" error={errors.host}>
                    {(id) => <Input id={id} aria-invalid={!!errors.host} value={host} onChange={(e) => setHost(e.target.value)} placeholder={GMAIL} autoComplete="off" spellCheck={false} autoCapitalize="none" />}
                  </Field>
                  <Field label="Port" error={errors.port}>
                    {(id) => (
                      <Select id={id} value={String(port)} onChange={(e) => setPort(Number(e.target.value))}>
                        {SMTP_PORTS.map((p) => <option key={p} value={p}>{p}{p === 465 ? " (SSL)" : p === 587 ? " (STARTTLS)" : ""}</option>)}
                      </Select>
                    )}
                  </Field>
                </div>
                <p className="mt-2 text-xs text-subtle">Your provider tells you its SMTP server and port. Gmail is smtp.gmail.com, port 465.</p>
              </Disclosure>
              {errors._ && <p role="alert" className="text-sm text-danger-ink">{errors._}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={busy === "save"} disabled={!user.trim() || (busy !== null && busy !== "save")}>Save account</Button>
                {ready && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
              </div>
            </form>
          )}
        </Step>

        <Step n={2} title="Send a test email" done={tested}>
          <p className="text-[13px] leading-relaxed text-muted">
            {view.testTo ? (
              <>It goes to your own address, <strong className="font-medium text-foreground"><EmailText email={view.testTo} /></strong>. Codes and alerts can be turned on once it went through.</>
            ) : (
              <>Your own address can&apos;t receive email, so no test can reach you. <Link href="/admin/settings/account#email" className="link">Change it in My account</Link> first.</>
            )}
          </p>
          {!testResult && tested && (
            <p className="flex items-start gap-2 text-[13px] text-success-ink"><CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> The last test went through {formatRelative(view.testedAt)}.</p>
          )}
          {!testResult && !tested && view.lastError && <Problem>The last test failed: {view.lastError}</Problem>}
          <div>
            <Button variant={tested ? "secondary" : "primary"} onClick={() => void test()} loading={busy === "test"} disabled={!ready || editing || !view.testTo || (busy !== null && busy !== "test")}>
              <Send /> {tested ? "Send another test" : "Send a test email"}
            </Button>
          </div>
          {testResult && (testResult.ok ? (
            <p role="status" className="flex items-start gap-2 text-[13px] text-success-ink"><CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="min-w-0">{testResult.text}</span></p>
          ) : (
            <Problem alert>{testResult.text}</Problem>
          ))}
        </Step>

        <Step n={3} title="Turn on codes and alerts" done={view.codesActive || view.alertsActive}>
          {!tested && !paused && <p className="text-[13px] text-muted">These switches work once a test email went through.</p>}
          {paused && (
            <p className="rounded-xl bg-warning-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-warning-ink">
              Paused until a test email goes through with the account as saved{ready ? "" : " (enter the app password again first)"}. Meanwhile signing in needs only the password.
            </p>
          )}
          <div className="grid gap-2.5">
            <SwitchRow
              label="Ask for a code at each sign-in"
              help="Signing in with a password also needs a 6-digit code sent to the staff member's email. A code works once, for 10 minutes. Signing in with Google needs no code."
              checked={view.codes}
              onChange={(on) => void toggle("codes", on)}
              disabled={busy !== null || (!view.codes && !tested)}
            />
            <SwitchRow
              label="Email staff about sign-ins"
              help="A short email with the time, device and IP address after each sign-in to their account, and when wrong tries block it."
              checked={view.alerts}
              onChange={(on) => void toggle("alerts", on)}
              disabled={busy !== null || (!view.alerts && !tested)}
            />
          </div>
          {view.unreachableAccounts > 0 && (
            <p className="rounded-xl bg-surface-muted px-3.5 py-2.5 text-[13px] leading-relaxed text-muted">
              {view.unreachableAccounts} active account{view.unreachableAccounts === 1 ? " uses an address" : "s use addresses"} that can&apos;t receive email (such as @bizfinder.ph).
              With codes on, they give an address they can open at their next sign-in, which becomes their sign-in email once they enter the code sent to it.
            </p>
          )}
          {!googleReady && (
            <p className="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden />
              <span className="min-w-0">
                Set up{" "}
                <a
                  href="#google"
                  className="link"
                  onClick={(e) => {
                    // A new tab or window (Ctrl, Shift, middle click) opens the page there at #google.
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    onOpenGoogle();
                  }}
                >
                  sign-in with Google
                </a>{" "}
                too: if email ever stops working, staff can still get in with Google.
              </span>
            </p>
          )}
        </Step>
      </ol>

      <div className="space-y-1.5 border-t border-line bg-surface-muted/50 px-4 py-3.5 text-xs leading-relaxed text-muted sm:px-5">
        <p>
          {view.via === "relay"
            ? "Emails go out through the website, because the API's host may block outgoing email (Render's free plan does). Nothing to set up for that: the website and the API already share PROXY_SECRET."
            : "Emails go out straight from the API to the mail server."}{" "}
          Gmail sends up to 500 emails a day, enough for about 250 sign-ins.
        </p>
        <p>
          Email stopped working and nobody can sign in? Sign in with Google, or run <code className="font-mono text-foreground">npm run email:off</code> in the BizFinder folder against this site&apos;s database (docs/DEPLOYMENT.md, step 8).
        </p>
      </div>
    </div>
  );
}

function SecretInput({ id, describedBy, invalid, value, onChange, placeholder }: { id: string; describedBy?: string; invalid: boolean; value: string; onChange: (v: string) => void; placeholder: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="new-password"
        spellCheck={false}
        autoCapitalize="none"
        data-1p-ignore
        data-lpignore="true"
        className="pr-10 font-mono pointer-coarse:pr-12"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide app password" : "Show app password"}
        className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/** A part that opens on demand, so the form stays short. */
function Disclosure({ title, open, onToggle, children }: { title: string; open?: boolean; onToggle?: (open: boolean) => void; children: React.ReactNode }) {
  return (
    <details open={open} onToggle={(e) => onToggle?.(e.currentTarget.open)} className="group rounded-xl border border-line">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl px-3.5 text-[13px] font-medium text-muted hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
        {title}
      </summary>
      <div className="border-t border-line px-3.5 py-3">{children}</div>
    </details>
  );
}

function Problem({ alert, children }: { alert?: boolean; children: React.ReactNode }) {
  return (
    <p role={alert ? "alert" : undefined} className="flex items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-danger-ink">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
