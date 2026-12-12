"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, TriangleAlert } from "lucide-react";
import type { EmailCodeStep, LoginResult } from "@bizfinder/shared/types";
import { GoogleMark } from "@/components/auth/google-mark";
import { clock, EmailCodeForm, timed, useSecondsLeft, type TimedStep } from "@/components/auth/email-code-form";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { ClientError, getJson, send } from "@/lib/client";
import { live } from "@/lib/live";

export type DemoAccounts = { password: string; accounts: { role: string; email: string }[] };

/** Sign-in for one email address is blocked until `at` + `seconds` (after too many wrong passwords or codes). */
type Block = { email: string; at: number; seconds: number; message: string };

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The block an answer announces, counted from the moment it arrived. */
const blockFrom = (err: ClientError, email: string): Block => ({ email, at: Date.now(), seconds: err.retryAfter ?? 60, message: err.message });

/** The notice while sign-in is blocked, counting down to the moment it ends. */
function BlockedNotice({ block, onOver }: { block: Block; onOver: () => void }) {
  const left = useSecondsLeft(block.at, block.seconds);
  const minutes = Math.max(1, Math.ceil(block.seconds / 60));
  useEffect(() => {
    if (left === 0) onOver();
  }, [left, onOver]);
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-sm text-danger-ink">
      <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0">
        <span className="font-medium">Sign-in for this email is blocked for a few minutes.</span>{" "}
        <span aria-hidden>Try again in <span className="num font-semibold tabular-nums">{clock(left)}</span>.</span>
        <span className="sr-only">Try again in about {minutes} minute{minutes === 1 ? "" : "s"}.</span>{" "}
        <span className="text-danger-ink/85">Too many wrong passwords or codes were entered. Forgot your password? An administrator can give you a new one.</span>
      </p>
    </div>
  );
}

/**
 * The sign-in form. The values are read from the fields when the form is sent, so what the browser
 * shows (typed, pasted, or filled in by a password manager) is exactly what is checked. Warns when
 * Caps Lock is on. When email is set up, the right password leads to a second step: the code sent by
 * email (it survives a reload of the page). Too many wrong passwords or codes block sign-in for that
 * email for a few minutes; the page counts down. In demo mode (BIZFINDER_DEMO=1, local only) each
 * demo account signs in with a click.
 */
export function LoginForm({ next, google, demo }: { next: string; google: boolean; demo?: DemoAccounts | null }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [show, setShow] = useState(false);
  const [phase, setPhase] = useState<"idle" | "checking" | "opening">("idle");
  const [error, setError] = useState<string | null>(null);
  const [caps, setCaps] = useState(false);
  const [email, setEmail] = useState("");
  const [block, setBlock] = useState<Block | null>(null);
  const [step, setStep] = useState<TimedStep | null>(null);
  const busy = phase !== "idle";
  const blocked = !!block && sameEmail(block.email, email);

  // A sign-in that waits for its code (the page was reloaded, or opened again) continues where it was.
  useEffect(() => {
    let alive = true;
    getJson<{ code: EmailCodeStep | null }>("/api/auth/code")
      .then((r) => {
        if (alive && r.code?.purpose === "login") setStep(timed(r.code));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const opened = () => {
    // Signed in: the console opens (the first visit can take a few seconds while it loads).
    setPhase("opening");
    // Other open tabs show the dashboard button, and live updates start carrying staff events.
    live.announce("session_changed");
    live.reconnect();
    router.replace(next);
  };

  const showError = (err: ClientError, address: string) => {
    if (err.code === "login_blocked" && err.retryAfter) {
      setBlock(blockFrom(err, address));
      setError(null);
    } else setError(err.message);
  };

  const signIn = async (address: string, password: string) => {
    setPhase("checking");
    setError(null);
    try {
      const result = await send<LoginResult>("/api/auth/login", "POST", { email: address, password });
      if (result.code) {
        setStep(timed(result.code));
        setPhase("idle");
        return;
      }
      opened();
    } catch (err) {
      showError(err as ClientError, address);
      setPhase("idle");
    }
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const address = String(data.get("email") ?? "");
    if (block && sameEmail(block.email, address)) return;
    void signIn(address, String(data.get("password") ?? ""));
  };

  const signInAs = (address: string) => {
    const fields = form.current?.elements;
    if (!fields || !demo) return;
    (fields.namedItem("email") as HTMLInputElement).value = address;
    (fields.namedItem("password") as HTMLInputElement).value = demo.password;
    setEmail(address);
    if (block && sameEmail(block.email, address)) return;
    void signIn(address, demo.password);
  };

  const trackCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState("CapsLock"));

  if (step) {
    return (
      <div className="mt-8">
        <h2 className="text-lg font-semibold tracking-tight">{step.email ? "Check your email" : "Add an email you can open"}</h2>
        <p className="mt-1 text-sm text-muted">Your password was right. One more step keeps your account safe.</p>
        <EmailCodeForm<LoginResult>
          className="mt-5"
          step={step}
          onStep={setStep}
          cancelLabel="Start over"
          onDone={(result) => {
            if (result.user) opened();
          }}
          onRestart={(err) => {
            const address = email || step.email || "";
            setStep(null);
            setEmail(address);
            if (err) showError(err, address);
            else setError(null);
          }}
        />
        {phase === "opening" && <p role="status" className="mt-4 text-sm text-muted">Opening the console…</p>}
      </div>
    );
  }

  return (
    <>
      {google && (
        <>
          {/* A full page visit: the browser goes to Google and comes back signed in */}
          <a
            href={`/api/auth/google/start?mode=login&next=${encodeURIComponent(next)}`}
            className="mt-8 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-surface text-[15px] font-medium shadow-xs transition-[border-color,box-shadow,background-color] hover:border-line-strong hover:bg-surface-muted hover:shadow-sm"
          >
            <GoogleMark className="size-5" /> Continue with Google
          </a>
          <div className="mt-6 flex items-center gap-3 text-xs text-subtle" aria-hidden>
            <span className="h-px flex-1 bg-line" /> or sign in with your email <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}
      <form ref={form} onSubmit={submit} className={google ? "mt-6 space-y-5" : "mt-8 space-y-5"}>
        <Field label="Email">
          {(id) => (
            <Input
              id={id}
              name="email"
              type="email"
              autoComplete="username"
              required
              autoFocus
              defaultValue={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={trackCaps}
              onKeyUp={trackCaps}
            />
          )}
        </Field>
        <Field label="Password">
          {(id, describedBy) => (
            <div>
              <div className="relative">
                <Input
                  id={id}
                  name="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  className="pr-10 pointer-coarse:pr-12"
                  onKeyDown={trackCaps}
                  onKeyUp={trackCaps}
                  aria-describedby={caps ? `${id}-caps` : describedBy}
                />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {caps && (
                <p id={`${id}-caps`} className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <TriangleAlert className="size-3.5" /> Caps Lock is on. Passwords are case-sensitive.
                </p>
              )}
            </div>
          )}
        </Field>
        {blocked && block ? (
          <BlockedNotice key={block.at} block={block} onOver={() => setBlock(null)} />
        ) : (
          error && <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">{error}</p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={blocked}>
          {phase === "opening" ? "Opening the console…" : "Sign in"}
        </Button>
      </form>

      {demo && (
        <div className="mt-8 rounded-2xl border border-dashed border-line-strong p-4">
          <p className="text-xs font-semibold text-muted">Demo accounts · password {demo.password}</p>
          <p className="mt-0.5 text-[11px] text-subtle">Click one to sign in.</p>
          <ul className="mt-2 space-y-0.5">
            {demo.accounts.map((d) => (
              <li key={d.email}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => signInAs(d.email)}
                  className="group flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface-muted disabled:opacity-60 pointer-coarse:py-3"
                >
                  <span className="text-subtle">{d.role}</span>
                  <span className="flex items-center gap-1.5">
                    <code className="font-mono text-foreground">{d.email}</code>
                    <ArrowRight className="size-3.5 text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
