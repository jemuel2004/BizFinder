import type { Role } from "@bizfinder/shared/constants";
import { can, canSettingGroup } from "@bizfinder/shared/permissions";
import { SETTING_GROUPS } from "@bizfinder/shared/settings";

export type SettingsSection = { title: string; items: { href: string; label: string }[] };

/**
 * The system settings pages a role may open, grouped as in the settings menu. Empty for roles
 * that don't configure the system (reviewers and analysts); they only have My account.
 */
export function settingsSections(role: Role): SettingsSection[] {
  const sections: SettingsSection[] = [
    { title: "Configuration", items: SETTING_GROUPS.filter((g) => canSettingGroup(role, g.id)).map((g) => ({ href: `/admin/settings/${g.id}`, label: g.label })) },
    {
      title: "Data model",
      items: [
        ...(can(role, "taxonomy.manage") ? [{ href: "/admin/settings/taxonomy", label: "Categories & classification" }] : []),
        ...(can(role, "geography.manage") ? [{ href: "/admin/settings/geography", label: "Geography" }] : []),
      ],
    },
    { title: "Operations", items: can(role, "jobs.run") ? [{ href: "/admin/settings/system", label: "System & jobs" }] : [] },
  ];
  return sections.filter((s) => s.items.length > 0);
}
