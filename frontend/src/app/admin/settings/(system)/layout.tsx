import Link from "next/link";
import { can } from "@bizfinder/shared/permissions";
import { SettingsNav } from "@/components/admin/settings-nav";
import { getMe } from "@/lib/access";
import { settingsSections } from "@/lib/settings-nav";

/**
 * System settings. Each role sees only the groups it may change: administrators everything,
 * data managers the data settings (see SETTING_GROUP_ACCESS). My account has its own page.
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const sections = settingsSections(me.role);
  // A role without any settings gets the page's own "no access" message, not an empty settings frame.
  if (!sections.length) return <>{children}</>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Settings</h1>
        <p className="mt-1.5 max-w-3xl text-sm text-muted">
          {can(me.role, "settings.manage")
            ? "Everything that shapes how BizFinder behaves, grouped by area."
            : "The data settings your role looks after. Site-wide settings such as branding, sign-in and security are managed by administrators."}{" "}
          Your own profile and password are in <Link href="/admin/settings/account" className="link">My account</Link>.
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <SettingsNav sections={sections} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
