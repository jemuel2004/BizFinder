"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { ClientError, send } from "@/lib/client";
import { live } from "@/lib/live";

export type DemoAccounts = { password: string; accounts: { role: string; email: string }[] };

/**
 * The sign-in form. The values are read from the fields when the form is sent, so what the browser
 * shows (typed, pasted, or filled in by a password manager) is exactly what is checked. Warns when
 * Caps Lock is on. In demo mode (BIZFINDER_DEMO=1, local only) each demo account signs in with a click.
 */
export function LoginForm({ next, compact, demo }: { next: string; compact?: boolean; demo?: DemoAccounts | null }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [show, setShow] = useState(false);
  const [phase, setPhase] = useState<"idle" | "checking" | "opening">("idle");
  const [error, setError] = useState<string | null>(null);
  const [caps, setCaps] = useState(false);
  const busy = phase !== "idle";

  const signIn = async (email: string, password: string) => {
    setPhase("checking");
    setError(null);
    try {
      await send("/api/auth/login", "POST", { email, password });
      // Signed in: the console opens (the first visit can take a few seconds while it loads).
      setPhase("opening");
      // Other open tabs show the dashboard button, and live updates start carrying staff events.
      live.announce("session_changed");
      live.reconnect();
      router.replace(next);
    } catch (err) {
      setError((err as ClientError).message);
      setPhase("idle");
    }
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void signIn(String(data.get("email") ?? ""), String(data.get("password") ?? ""));
  };

  const signInAs = (email: string) => {
    const fields = form.current?.elements;
    if (!fields || !demo) return;
    (fields.namedItem("email") as HTMLInputElement).value = email;
    (fields.namedItem("password") as HTMLInputElement).value = demo.password;
    void signIn(email, demo.password);
  };

  const trackCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState("CapsLock"));

  return (
    <>
      <form ref={form} onSubmit={submit} className={compact ? "mt-6 space-y-5" : "mt-8 space-y-5"}>
        <Field label="Email">
          {(id) => <Input id={id} name="email" type="email" autoComplete="username" required autoFocus onKeyDown={trackCaps} onKeyUp={trackCaps} />}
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
                  className="pr-10"
                  onKeyDown={trackCaps}
                  onKeyUp={trackCaps}
                  aria-describedby={caps ? `${id}-caps` : describedBy}
                />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground">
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
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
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
                  className="group flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface-muted disabled:opacity-60 pointer-coarse:py-2.5"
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
