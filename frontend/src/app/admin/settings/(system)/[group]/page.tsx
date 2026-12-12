import { notFound } from "next/navigation";
import { canSettingGroup } from "@bizfinder/shared/permissions";
import { SETTING_GROUPS } from "@bizfinder/shared/settings";
import type { EmailStatus, GoogleSignInConfig } from "@bizfinder/shared/types";
import { EmailSignInCard } from "@/components/admin/account/email-signin-card";
import { GoogleSignInCard } from "@/components/admin/account/google-signin-card";
import { BrandingCard } from "@/components/admin/branding-card";
import { NoAccess } from "@/components/admin/no-access";
import { SettingsForm } from "@/components/admin/settings-form";
import { getMe } from "@/lib/access";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Settings" };

type Settings = { values: Record<string, unknown>; defaults: Record<string, unknown>; changed: Record<string, { at: string; by: string | null }> };

export default async function SettingsGroupPage({ params }: { params: Promise<{ group: string }> }) {
  const [{ group }, me] = await Promise.all([params, getMe()]);
  const def = SETTING_GROUPS.find((g) => g.id === group);
  if (!def) notFound();
  // Whoever may open a group may also change it; the API applies the same rule to every key.
  if (!canSettingGroup(me.role, def.id)) return <NoAccess role={me.role} area={`${def.label} settings`} />;
  const [s, meta, google, email] = await Promise.all([
    api<Settings>("/api/admin/settings", { auth: true }),
    def.id === "general" ? getMeta() : null,
    def.id === "security" ? api<GoogleSignInConfig>("/api/admin/auth/google", { auth: true }).catch(() => null) : null,
    def.id === "security" ? api<EmailStatus>("/api/admin/auth/email", { auth: true }).catch(() => null) : null,
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{def.label}</h2>
        <p className="text-sm text-muted">{def.description}</p>
      </div>
      {def.id === "general" && <BrandingCard siteName={String(s.values["site.name"] ?? "BizFinder")} logoUrl={meta?.branding.logoUrl ?? null} canEdit />}
      {def.id === "security" && email && <EmailSignInCard status={email} />}
      {def.id === "security" && google && <GoogleSignInCard initial={google} canEdit />}
      <SettingsForm key={def.id} group={def.id} values={s.values} defaults={s.defaults} changed={s.changed} canEdit />
    </div>
  );
}
