"use client";

import { useEffect, useRef, useState } from "react";
import { MailCheck } from "lucide-react";
import type { EmailCodeStep } from "@bizfinder/shared/types";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { EmailText } from "@/components/auth/email-text";
import { ClientError, send } from "@/lib/client";
import { cn } from "@/lib/utils";

/** A code step, with the moment the browser received it (for the "send a new code" countdown). */
export type TimedStep = EmailCodeStep & { at: number };

export const timed = (step: EmailCodeStep): TimedStep => ({ ...step, at: Date.now() });

/** "0:42" */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Seconds left until `at` + `seconds`, counting down once a second. */
export function useSecondsLeft(at: number, seconds: number) {
  const [now, setNow] = useState(at);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return Math.max(0, Math.min(seconds, Math.ceil((at + seconds * 1000 - now) / 1000)));
}

/**
 * The second step of signing in (or of changing the sign-in email): the six-digit code sent by email.
 * The code field takes digits only (pasted spaces and dashes are dropped) and sends itself at the sixth
 * digit; phones offer the code from the email above the keyboard (autocomplete="one-time-code"). An
 * account whose address can't receive email gives a real one first.
 *
 * onDone gets the answer of /api/auth/code/verify. onRestart is called when this step is over without
 * success: cancelled, expired altogether, or sign-in got blocked (then with the error).
 */
export function EmailCodeForm<T>({ step, onStep, onDone, onRestart, cancelLabel = "Cancel", className }: {
  step: TimedStep;
  onStep: (step: TimedStep) => void;
  onDone: (result: T) => void;
  onRestart: (error?: ClientError) => void;
  cancelLabel?: string;
  className?: string;
}) {
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"verify" | "resend" | "address" | "cancel" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const tried = useRef<string | null>(null);
  const resendIn = useSecondsLeft(step.at, step.resendIn);

  // A new code (or the address step turning into the code step) starts with an empty field.
  useEffect(() => {
    input.current?.focus();
  }, [step.at, step.email]);

  /** Errors that end this step go back to the start; the rest are shown here. */
  const fail = (err: unknown) => {
    const e = err as ClientError;
    if (e.code === "code_gone" || e.code === "login_blocked") return onRestart(e);
    setError(e.fieldErrors?.code ?? e.fieldErrors?.email ?? e.message);
  };

  const verify = async (value: string) => {
    if (busy || value.length !== 6) return;
    tried.current = value;
    setBusy("verify");
    setError(null);
    setNotice(null);
    try {
      onDone(await send<T>("/api/auth/code/verify", "POST", { code: value }));
    } catch (err) {
      fail(err);
      input.current?.select();
    } finally {
      setBusy(null);
    }
  };

  const resend = async () => {
    setBusy("resend");
    setError(null);
    setNotice(null);
    try {
      const res = await send<{ code: EmailCodeStep }>("/api/auth/code/resend", "POST");
      setCode("");
      tried.current = null;
      onStep(timed(res.code));
      setNotice("A new code is on its way. Only the newest code works.");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const sendToAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("address");
    setError(null);
    try {
      const res = await send<{ code: EmailCodeStep }>("/api/auth/code/email", "POST", { email: address });
      onStep(timed(res.code));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    await send("/api/auth/code/cancel", "POST").catch(() => {});
    setBusy(null);
    onRestart();
  };

  const type = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (error) setError(null);
    // The sixth digit sends the code, unless that exact code was just refused.
    if (digits.length === 6 && digits !== tried.current) void verify(digits);
  };

  const cancelButton = (
    <Button type="button" variant="ghost" onClick={cancel} loading={busy === "cancel"} disabled={!!busy && busy !== "cancel"}>
      {cancelLabel}
    </Button>
  );

  if (step.email === null) {
    return (
      <form onSubmit={sendToAddress} className={cn("space-y-5", className)} noValidate>
        <div className="rounded-xl border border-line bg-surface-muted px-3.5 py-3 text-sm leading-relaxed text-muted">
          <p className="font-medium text-foreground">One more step: an email you can open</p>
          <p className="mt-1">
            Sign-in now also asks for a code sent by email, and your account&apos;s address can&apos;t receive one. Enter an address you can open: it becomes
            your sign-in email once you enter the code sent to it.
          </p>
        </div>
        <Field label="Your email address" error={error}>
          {(id, describedBy) => (
            <Input
              ref={input}
              id={id}
              name="email"
              type="email"
              autoComplete="email"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="lg" className="min-w-0 flex-1" loading={busy === "address"} disabled={!!busy || !address.trim()}>
            Send the code
          </Button>
          {cancelButton}
        </div>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
      className={cn("space-y-5", className)}
      noValidate
    >
      <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-muted px-3.5 py-3 text-sm leading-relaxed text-muted">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <p className="min-w-0">
          We sent a 6-digit code to <strong className="font-medium text-foreground"><EmailText email={step.email} /></strong>. It works for 10 minutes.
        </p>
      </div>
      <Field label="Code from the email" error={error}>
        {(id, describedBy) => (
          <Input
            ref={input}
            id={id}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            spellCheck={false}
            required
            value={code}
            onChange={(e) => type(e.target.value)}
            placeholder="000000"
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className="h-14 text-center font-mono text-2xl tracking-[0.45em] placeholder:tracking-[0.45em] pointer-coarse:text-2xl"
          />
        )}
      </Field>
      {notice && !error && <p role="status" className="text-sm text-success-ink">{notice}</p>}
      <Button type="submit" size="lg" className="w-full" loading={busy === "verify"} disabled={(!!busy && busy !== "verify") || code.length !== 6}>
        Verify
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Button type="button" variant="ghost" className="-ml-3" onClick={resend} loading={busy === "resend"} disabled={(!!busy && busy !== "resend") || resendIn > 0}>
          {resendIn > 0 ? (
            <>
              Send a new code <span className="num tabular-nums" aria-hidden>({clock(resendIn)})</span>
              <span className="sr-only">(possible in {resendIn} seconds)</span>
            </>
          ) : "Send a new code"}
        </Button>
        {cancelButton}
      </div>
      <p className="text-xs text-subtle">No email? Look in your spam folder too.</p>
    </form>
  );
}
