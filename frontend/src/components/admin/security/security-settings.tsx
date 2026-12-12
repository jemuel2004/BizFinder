"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Tabs } from "radix-ui";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import type { EmailSettingsView, GoogleSignInConfig } from "@bizfinder/shared/types";
import { SettingsForm } from "@/components/admin/settings-form";
import { GoogleMark } from "@/components/auth/google-mark";
import { cn } from "@/lib/utils";
import { EmailCodesPanel, emailStatus } from "./email-codes-panel";
import { GooglePanel, googleReady, googleStatus } from "./google-panel";
import { Facts, PanelHeader, type Status } from "./parts";

/**
 * Settings → Accounts & security: four sections, each with its state on its tab, so what needs doing is
 * visible at a glance. The open section is in the address (#email, #google, #protection, #passwords), so
 * links can open one and a reload keeps it.
 */

type Changed = Record<string, { at: string; by: string | null }>;

const TABS = ["email", "google", "protection", "passwords"] as const;
type Tab = (typeof TABS)[number];
const TAB_EVENT = "bizfinder:security-tab";

function subscribe(onChange: () => void) {
  for (const type of ["hashchange", "popstate", TAB_EVENT]) window.addEventListener(type, onChange);
  return () => {
    for (const type of ["hashchange", "popstate", TAB_EVENT]) window.removeEventListener(type, onChange);
  };
}
const readHash = () => window.location.hash.slice(1);

function useTab(): [Tab, (tab: string) => void] {
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  const tab = (TABS as readonly string[]).includes(hash) ? (hash as Tab) : "email";
  const select = useCallback((next: string) => {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${next}`);
    window.dispatchEvent(new Event(TAB_EVENT));
  }, []);
  return [tab, select];
}

const DOT: Record<Status["tone"], string> = { success: "bg-success", warning: "bg-warning", neutral: "bg-subtle", primary: "bg-primary" };

export function SecuritySettings({ email: emailFromServer, google: googleFromServer, values, defaults, changed }: {
  email: EmailSettingsView | null;
  google: GoogleSignInConfig | null;
  values: Record<string, unknown>;
  defaults: Record<string, unknown>;
  changed: Changed;
}) {
  const [tab, setTab] = useTab();
  const list = useRef<HTMLDivElement>(null);
  // For links inside a section that open another one: the link disappears with its section, so the focus
  // moves to the opened section's tab, and the page scrolls back up to the tabs (the link can be far down).
  const openSection = useCallback((next: Tab) => {
    setTab(next);
    list.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus({ preventScroll: true });
    requestAnimationFrame(() => list.current?.scrollIntoView({ block: "start" }));
  }, [setTab]);
  const [email, setEmail] = useState(emailFromServer);
  const [google, setGoogle] = useState(googleFromServer);
  // Fresh data from the server (after a change here, in another tab or by another administrator) wins.
  const [fromServer, setFromServer] = useState({ emailFromServer, googleFromServer });
  if (fromServer.emailFromServer !== emailFromServer || fromServer.googleFromServer !== googleFromServer) {
    setFromServer({ emailFromServer, googleFromServer });
    setEmail(emailFromServer);
    setGoogle(googleFromServer);
  }

  const maxTries = Number(values["security.maxLoginAttempts"]);
  const tiles: { id: Tab; icon: React.ReactNode; label: string; status: Status }[] = [
    { id: "email", icon: <Mail />, label: "Email codes", status: emailStatus(email) },
    { id: "google", icon: <GoogleMark />, label: "Google sign-in", status: googleStatus(google) },
    { id: "protection", icon: <ShieldCheck />, label: "Sign-in protection", status: { tone: "success", label: `Blocks after ${maxTries} tries` } },
    {
      id: "passwords",
      icon: <KeyRound />,
      label: "Passwords & sessions",
      status: { tone: "neutral", label: `${values["security.passwordMinLength"]}+ characters · ${values["security.sessionDays"]} days` },
    },
  ];
  const form = { group: "security" as const, values, defaults, changed, canEdit: true };

  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="space-y-4">
      {/* scroll-mt clears the sticky header (h-14) when openSection scrolls here. */}
      <Tabs.List ref={list} aria-label="Accounts & security" className="grid scroll-mt-20 grid-cols-2 gap-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <Tabs.Trigger
            key={t.id}
            value={t.id}
            data-tab={t.id}
            className={cn(
              "group flex min-w-0 flex-col items-start gap-2 rounded-xl border border-line bg-surface p-3 text-left shadow-xs transition-[border-color,background-color,box-shadow]",
              "hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              "data-[state=active]:border-primary data-[state=active]:bg-primary-soft/50 data-[state=active]:shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_12%,transparent)]",
            )}
          >
            <span className="grid size-8 place-items-center rounded-lg bg-surface-muted text-muted group-data-[state=active]:bg-surface group-data-[state=active]:text-primary-ink [&_svg]:size-4">{t.icon}</span>
            <span className="text-[13px] font-semibold leading-tight text-foreground">{t.label}</span>
            <span className="flex items-start gap-1.5 text-xs leading-snug text-muted">
              <span aria-hidden className={cn("mt-1 size-2 shrink-0 rounded-full", DOT[t.status.tone])} />
              <span className="min-w-0">{t.status.label}</span>
            </span>
          </Tabs.Trigger>
        ))}
      </Tabs.List>

      {/* Kept mounted, so a half-filled form survives a look at another section. */}
      <Tabs.Content value="email" forceMount className="outline-none data-[state=inactive]:hidden">
        {email ? (
          <EmailCodesPanel view={email} onChange={setEmail} googleReady={googleReady(google)} onOpenGoogle={() => openSection("google")} />
        ) : (
          <Unavailable />
        )}
      </Tabs.Content>

      <Tabs.Content value="google" forceMount className="outline-none data-[state=inactive]:hidden">
        {google ? <GooglePanel view={google} onChange={setGoogle} /> : <Unavailable />}
      </Tabs.Content>

      <Tabs.Content value="protection" forceMount className="space-y-4 outline-none data-[state=inactive]:hidden">
        <div className="card overflow-hidden">
          <PanelHeader icon={<ShieldCheck />} title="Sign-in protection" status={{ tone: "success", label: "Always on" }}>
            Wrong passwords and wrong codes are counted for each email address. Too many in a row, and sign-in with that address waits a few minutes.
          </PanelHeader>
          <Facts
            title="Always on"
            items={[
              `After ${maxTries} wrong passwords or codes in a row, sign-in with that email is blocked for 5 minutes, then 10, then 15. Even the right password waits until the block ends.`,
              "One connection can try at most 60 sign-ins in 15 minutes, whatever the email.",
              "An administrator's password reset (Users & roles) lifts a block at once.",
              email?.alertsActive ? "The account's owner gets an email at the first block (sign-in alerts are on)." : "With sign-in alerts on (Email codes), the account's owner also gets an email at the first block.",
              "Changes sent from other websites are refused, and scripts can't read the sign-in cookie.",
            ]}
          />
        </div>
        <SettingsForm {...form} only={["security.maxLoginAttempts"]} />
      </Tabs.Content>

      <Tabs.Content value="passwords" forceMount className="space-y-4 outline-none data-[state=inactive]:hidden">
        <div className="card overflow-hidden">
          <PanelHeader icon={<KeyRound />} title="Passwords and sessions">
            How long new passwords must be, and how long staff stay signed in.
          </PanelHeader>
          <Facts
            title="Always on"
            items={[
              "Passwords are stored only as scrypt hashes, never as text.",
              "A temporary password from an administrator opens nothing until its owner chooses their own.",
              "Changing a password signs the account out on its other devices.",
              "Each staff member sees their signed-in devices in My account, and can sign them out.",
            ]}
          />
        </div>
        <SettingsForm {...form} only={["security.passwordMinLength", "security.sessionDays"]} />
      </Tabs.Content>
    </Tabs.Root>
  );
}

function Unavailable() {
  return <p className="card px-5 py-4 text-sm text-muted">This section couldn&apos;t be loaded. Reload the page to try again.</p>;
}
