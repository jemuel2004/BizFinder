"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { ClientError, send } from "@/lib/client";
import { live } from "@/lib/live";

/** The temporary password, the new one twice. Saving it signs out every other device. */
export function NewPasswordForm({ next, minLength }: { next: string; minLength: number }) {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState<"save" | "out" | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!current) local.currentPassword = "Enter the temporary password you signed in with.";
    if (password.length < minLength) local.newPassword = `Use at least ${minLength} characters.`;
    else if (password === current) local.newPassword = "Choose a password different from the temporary one.";
    if (!local.newPassword && repeat !== password) local.repeat = "The two passwords don't match.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy("save");
    try {
      await send("/api/auth/password", "POST", { currentPassword: current, newPassword: password });
      toast.success("Password saved", { description: "Other devices were signed out." });
      router.replace(next);
      router.refresh();
    } catch (err) {
      const e2 = err as ClientError;
      setErrors(e2.fieldErrors ?? { _: e2.message });
      setBusy(null);
    }
  };

  const signOut = async () => {
    setBusy("out");
    await send("/api/auth/logout", "POST").catch(() => {});
    live.announce("session_changed");
    router.replace("/login");
    router.refresh();
  };

  return (
    <form onSubmit={save} className="mt-7 space-y-5" noValidate>
      <Field label="Temporary password" error={errors.currentPassword}>
        {(id, describedBy) => (
          <Input id={id} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} aria-invalid={errors.currentPassword ? true : undefined} aria-describedby={describedBy} autoFocus />
        )}
      </Field>
      <Field label="New password" hint={`At least ${minLength} characters. Use one you don't use anywhere else.`} error={errors.newPassword}>
        {(id, describedBy) => (
          <Input id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={errors.newPassword ? true : undefined} aria-describedby={describedBy} />
        )}
      </Field>
      <Field label="New password again" error={errors.repeat}>
        {(id, describedBy) => (
          <Input id={id} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-invalid={errors.repeat ? true : undefined} aria-describedby={describedBy} />
        )}
      </Field>
      {errors._ && <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">{errors._}</p>}
      <Button type="submit" size="lg" className="w-full" loading={busy === "save"} disabled={busy === "out"}>Save and continue</Button>
      <Button type="button" variant="ghost" className="w-full" onClick={signOut} loading={busy === "out"} disabled={busy === "save"}>Sign out</Button>
    </form>
  );
}
