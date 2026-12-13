"use client";

import { useState } from "react";
import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { GoogleSignInConfig } from "@bizfinder/shared/types";
import { GoogleMark } from "@/components/auth/google-mark";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { ClientError, send } from "@/lib/client";
import { live } from "@/lib/live";
import { SwitchRow } from "@/components/ui/switch";
import { CopyValue, PanelHeader, Step, type Status } from "./parts";

/**
 * Settings → Accounts & security → Google sign-in. An administrator registers BizFinder in Google Cloud
 * once (three steps, shown until it is done); then each staff member connects their own Google account in
 * My account. The client secret is write-only.
 */

const API = "/api/admin/auth/google";
const CREDENTIALS = "https://console.cloud.google.com/apis/credentials";

export const googleReady = (c: GoogleSignInConfig | null) => !!c && c.source !== "none" && c.enabled;

export function googleStatus(c: GoogleSignInConfig | null): Status {
  if (!c || c.source === "none") return { tone: "warning", label: "Not set up" };
  if (!c.enabled) return { tone: "neutral", label: "Off" };
  return { tone: "success", label: c.linkedAccounts ? `On · ${c.linkedAccounts} connected` : "On" };
}

export function GooglePanel({ view, onChange }: { view: GoogleSignInConfig; onChange: (c: GoogleSignInConfig) => void }) {
  const fromEnv = view.source === "env";
  const ready = view.source !== "none";
  const [editing, setEditing] = useState(!ready);
  const [clientId, setClientId] = useState(fromEnv ? "" : view.clientId);
  const [secret, setSecret] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"save" | "switch" | "remove" | null>(null);

  const update = (next: GoogleSignInConfig) => {
    onChange(next);
    live.announce("settings_changed");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setErrors({});
    try {
      const next = await send<GoogleSignInConfig>(API, "PUT", {
        clientId: clientId.trim(),
        ...(secret.trim() ? { clientSecret: secret.trim() } : {}),
        // Set up for the first time: on at once.
        enabled: ready ? view.enabled : true,
        autoLink: view.autoLink,
      });
      update(next);
      setSecret("");
      setEditing(false);
      toast.success(next.enabled ? "Sign-in with Google is on" : "Saved", { description: next.enabled ? "Staff can connect Google in Settings → My account." : undefined });
    } catch (err) {
      const error = err as ClientError;
      setErrors(error.fieldErrors ?? { _: error.message });
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (change: { enabled?: boolean; autoLink?: boolean }) => {
    setBusy("switch");
    try {
      const next = await send<GoogleSignInConfig>(API, "PUT", { enabled: change.enabled ?? view.enabled, autoLink: change.autoLink ?? view.autoLink });
      update(next);
      toast.success(change.enabled !== undefined ? `Sign-in with Google ${next.enabled ? "on" : "off"}` : `Connecting by email ${next.autoLink ? "on" : "off"}`);
    } catch (err) {
      toast.error("That didn't work", { description: (err as ClientError).message });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirm("Remove the Google setup? Staff can no longer sign in with Google (their connections are kept for when you set it up again).")) return;
    setBusy("remove");
    try {
      update(await send<GoogleSignInConfig>(API, "DELETE"));
      setClientId("");
      setSecret("");
      setEditing(true);
      toast.success("Google setup removed");
    } catch (err) {
      toast.error("That didn't work", { description: (err as ClientError).message });
    } finally {
      setBusy(null);
    }
  };

  const addresses = (
    <>
      <span className="mt-2 block text-[13px] text-muted">Authorized JavaScript origin</span>
      <CopyValue value={view.origin} label="JavaScript origin" />
      <span className="mt-2.5 block text-[13px] text-muted">Authorized redirect URI</span>
      <CopyValue value={view.redirectUri} label="redirect URI" />
      <span className="mt-2.5 block text-xs leading-relaxed text-subtle">
        Both come from <code className="font-mono">APP_URL</code> on the API. When the site moves to its own domain, update APP_URL and these two entries in Google Cloud.
      </span>
    </>
  );

  return (
    <div className="card overflow-hidden">
      <PanelHeader icon={<GoogleMark />} plainIcon title="Sign in with Google" status={googleStatus(view)}>
        Staff connect their own Google account in <strong className="font-medium text-foreground">Settings → My account</strong>, then use “Continue with Google” on the sign-in page. It needs no code: Google already checked it&apos;s them.
      </PanelHeader>

      {ready && !editing ? (
        <div className="space-y-4 px-4 py-5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-muted/40 px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">{fromEnv ? "Set on the server" : "Client saved"}</p>
              <p className="mt-0.5 truncate font-mono text-xs text-subtle" title={view.clientId}>{view.clientId}</p>
            </div>
            {!fromEnv && (
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={busy !== null}><Pencil /> Change</Button>
                <Button size="sm" variant="ghost" onClick={() => void remove()} loading={busy === "remove"} disabled={busy !== null && busy !== "remove"}><Trash2 /> Remove</Button>
              </div>
            )}
          </div>
          {fromEnv && (
            <p className="text-xs leading-relaxed text-subtle">
              The client ID and secret come from <code className="font-mono">GOOGLE_CLIENT_ID</code> and <code className="font-mono">GOOGLE_CLIENT_SECRET</code> on the API; change them there.
            </p>
          )}
          <div className="grid gap-2.5">
            <SwitchRow
              label="Allow sign-in with Google"
              help="Turn off to pause it without removing the setup."
              checked={view.enabled}
              onChange={(on) => void toggle({ enabled: on })}
              disabled={busy !== null}
            />
            <SwitchRow
              label="Connect automatically by email"
              help="A staff member who hasn't connected Google yet can still use “Continue with Google” when their Google account has the same, verified email as their staff account. Off: each person connects Google in My account first."
              checked={view.autoLink}
              onChange={(on) => void toggle({ autoLink: on })}
              disabled={busy !== null}
            />
          </div>
          <details className="group rounded-xl border border-line">
            <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl px-3.5 text-[13px] font-medium text-muted hover:text-foreground [&::-webkit-details-marker]:hidden">
              Addresses for Google Cloud
              <span className="ml-auto text-xs font-normal text-subtle group-open:hidden">Show</span>
            </summary>
            <div className="border-t border-line px-3.5 pb-3.5 pt-1">
              {addresses}
              <span className="mt-2.5 block text-xs leading-relaxed text-subtle">
                Google says <strong className="font-medium">redirect_uri_mismatch</strong>? The redirect URI must be listed exactly like this under <em>Authorized redirect URIs</em> of the same client.
              </span>
            </div>
          </details>
        </div>
      ) : (
        <ol className="divide-y divide-line">
          <Step n={1} title="Create an OAuth client in Google Cloud">
            <p className="text-[13px] leading-relaxed text-muted">
              Open{" "}
              <a href={CREDENTIALS} target="_blank" rel="noreferrer" className="link">
                Google Cloud Console → <span className="whitespace-nowrap">Credentials<ExternalLink aria-hidden className="ml-0.5 inline size-3 align-[-1px]" /></span>
              </a>{" "}
              and create an <strong className="font-medium text-foreground">OAuth client ID</strong> of type <strong className="font-medium text-foreground">Web application</strong>.
            </p>
          </Step>
          <Step n={2} title="Add this site's addresses to the client">
            <div className="max-w-xl">{addresses}</div>
          </Step>
          <Step n={3} title="Paste the client ID and secret here">
            <form onSubmit={save} className="max-w-xl space-y-3.5" noValidate>
              <Field label="Client ID" error={errors.clientId}>
                {(id) => <Input id={id} aria-invalid={!!errors.clientId} value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234567890-abc.apps.googleusercontent.com" spellCheck={false} autoComplete="off" autoCapitalize="none" />}
              </Field>
              <Field label="Client secret" hint={view.hasSecret ? "Saved. Leave it empty to keep it; it is never shown again." : "Shown in Google Cloud when you create the client."} error={errors.clientSecret}>
                {(id) => <Input id={id} aria-invalid={!!errors.clientSecret} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={view.hasSecret ? "••••••••••••••••" : "GOCSPX-…"} autoComplete="new-password" spellCheck={false} data-1p-ignore data-lpignore="true" />}
              </Field>
              {errors._ && <p role="alert" className="text-sm text-danger-ink">{errors._}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={busy === "save"} disabled={!clientId.trim() || (!view.hasSecret && !secret.trim())}>Save</Button>
                {ready && <Button type="button" variant="ghost" onClick={() => { setEditing(false); setErrors({}); }}>Cancel</Button>}
              </div>
            </form>
          </Step>
        </ol>
      )}
    </div>
  );
}
