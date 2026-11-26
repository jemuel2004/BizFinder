"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { GoogleSignInConfig } from "@bizfinder/shared/types";
import { GoogleMark } from "@/components/auth/google-mark";
import { Badge } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Toggle } from "@/components/ui/switch";
import { act, ClientError, send } from "@/lib/client";
import { live } from "@/lib/live";

/**
 * Settings → Accounts & security → Sign in with Google. An administrator registers BizFinder in
 * Google Cloud once; then each staff member connects their own Google account in My account.
 */
export function GoogleSignInCard({ initial, canEdit }: { initial: GoogleSignInConfig; canEdit: boolean }) {
  const [cfg, setCfg] = useState(initial);
  const [clientId, setClientId] = useState(initial.source === "env" ? "" : initial.clientId);
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(initial.enabled);
  const [autoLink, setAutoLink] = useState(initial.autoLink);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fromEnv = cfg.source === "env";
  const ready = cfg.source !== "none";
  const status = !ready ? { tone: "warning" as const, label: "Not set up" } : cfg.enabled ? { tone: "success" as const, label: "On" } : { tone: "neutral" as const, label: "Off" };
  const dirty = enabled !== cfg.enabled || autoLink !== cfg.autoLink || (!fromEnv && (clientId.trim() !== cfg.clientId || secret.trim() !== ""));

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const next = await send<GoogleSignInConfig>("/api/admin/auth/google", "PUT", {
        ...(fromEnv ? {} : { clientId: clientId.trim(), ...(secret.trim() ? { clientSecret: secret.trim() } : {}) }),
        enabled,
        autoLink,
      });
      setCfg(next);
      setSecret("");
      live.announce("settings_changed");
      toast.success(next.enabled && next.source !== "none" ? "Sign-in with Google is on" : "Saved", {
        description: next.enabled && next.source !== "none" ? "Staff can connect Google in Settings → My account." : undefined,
      });
    } catch (e) {
      const err = e as ClientError;
      setErrors(err.fieldErrors ?? { _: err.message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm("Remove the Google setup? Staff can no longer sign in with Google (their connections are kept for when you set it up again).")) return;
    const next = await act(() => send<GoogleSignInConfig>("/api/admin/auth/google", "DELETE"), { success: "Google setup removed" });
    if (next) {
      setCfg(next);
      setClientId("");
      setSecret("");
      setEnabled(next.enabled);
      setAutoLink(next.autoLink);
      live.announce("settings_changed");
    }
  };

  return (
    <div id="google" className="card scroll-mt-24 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white"><GoogleMark className="size-5" /></span>
          <div>
            <h3 className="flex items-center gap-2 text-[15px] font-semibold">Sign in with Google <Badge tone={status.tone}>{status.label}</Badge></h3>
            <p className="mt-0.5 max-w-2xl text-[13px] text-muted">
              Staff connect their own Google account in <strong className="font-medium text-foreground">Settings → My account</strong>, then use “Continue with Google” on the sign-in page.
              {cfg.linkedAccounts > 0 && <> {cfg.linkedAccounts} staff account{cfg.linkedAccounts === 1 ? " is" : "s are"} connected.</>}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 px-5 py-5 lg:grid-cols-[1fr_1.1fr]">
        <ol className="space-y-3 text-[13px] leading-relaxed text-muted">
          <Step n={1}>
            In <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">Google Cloud Console → Credentials <ExternalLink className="size-3" /></a>,
            create an <strong className="font-medium text-foreground">OAuth client ID</strong> of type <strong className="font-medium text-foreground">Web application</strong>.
          </Step>
          <Step n={2}>
            Add this <strong className="font-medium text-foreground">Authorized JavaScript origin</strong>:
            <CopyValue value={cfg.origin} />
            and this <strong className="font-medium text-foreground">Authorized redirect URI</strong>:
            <CopyValue value={cfg.redirectUri} />
          </Step>
          <Step n={3}>Paste the client ID and client secret here and save.</Step>
          <li className="rounded-lg bg-surface-muted px-3 py-2 text-xs">
            The address comes from <code className="font-mono">APP_URL</code> on the server. When you move the site to its own domain, update APP_URL and these two entries in Google Cloud.
          </li>
        </ol>

        <div className="space-y-4">
          {fromEnv ? (
            <p className="rounded-xl border border-line bg-surface-muted p-3 text-[13px] text-muted">
              The client ID and secret are set on the server (<code className="font-mono">GOOGLE_CLIENT_ID</code>, <code className="font-mono">GOOGLE_CLIENT_SECRET</code>).
              <span className="mt-1 block truncate font-mono text-xs text-foreground">{cfg.clientId}</span>
            </p>
          ) : (
            <>
              <Field label="Client ID" error={errors.clientId}>
                {(id) => <Input id={id} value={clientId} disabled={!canEdit} onChange={(e) => setClientId(e.target.value)} placeholder="1234567890-abc.apps.googleusercontent.com" spellCheck={false} autoComplete="off" />}
              </Field>
              <Field label="Client secret" hint={cfg.hasSecret ? "Saved. Leave empty to keep it; it is never shown again." : "Shown once in Google Cloud when you create the client."} error={errors.clientSecret}>
                {(id) => <Input id={id} type="password" value={secret} disabled={!canEdit} onChange={(e) => setSecret(e.target.value)} placeholder={cfg.hasSecret ? "••••••••••••••••" : "GOCSPX-…"} autoComplete="new-password" spellCheck={false} />}
              </Field>
            </>
          )}
          <label className="flex items-start justify-between gap-4 rounded-xl border border-line p-3">
            <span>
              <span className="block text-sm font-medium">Allow sign-in with Google</span>
              <span className="block text-xs text-muted">Turn off to pause it without removing the setup.</span>
            </span>
            <Toggle checked={enabled} onChange={setEnabled} disabled={!canEdit} label="Allow sign-in with Google" />
          </label>
          <label className="flex items-start justify-between gap-4 rounded-xl border border-line p-3">
            <span>
              <span className="block text-sm font-medium">Connect automatically by email</span>
              <span className="block text-xs text-muted">
                A staff member who hasn&apos;t connected Google yet can still use “Continue with Google” if their Google account has the same, verified email address as their staff account. Off: each person connects Google from My account first.
              </span>
            </span>
            <Toggle checked={autoLink} onChange={setAutoLink} disabled={!canEdit} label="Connect automatically by email" />
          </label>
          {errors._ && <p className="text-sm text-danger-ink">{errors._}</p>}
          {canEdit && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {cfg.source === "settings" && <Button variant="ghost" size="sm" onClick={() => void remove()}><Trash2 /> Remove setup</Button>}
              <Button onClick={() => void save()} loading={busy} disabled={!dirty}>Save</Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary-ink">{n}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function CopyValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy it by hand", { description: value });
    }
  };
  return (
    <span className="my-1.5 flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{value}</code>
      <button type="button" onClick={() => void copy()} className="shrink-0 rounded-md p-1 text-subtle hover:bg-surface-muted hover:text-foreground" aria-label="Copy">
        {copied ? <Check className="size-3.5 text-success-ink" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}
