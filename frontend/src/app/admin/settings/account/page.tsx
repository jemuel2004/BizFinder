import type { AccountOverview } from "@bizfinder/shared/types";
import { AccountSettings } from "@/components/admin/account/account-settings";
import { PageHeader } from "@/components/ui/bits";
import { api } from "@/lib/api";

export const metadata = { title: "My account" };

/** Every staff member's own account, whatever their role. System settings are a separate area. */
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const [{ google }, data] = await Promise.all([searchParams, api<AccountOverview>("/api/auth/me/account", { auth: true })]);
  return (
    <div className="max-w-[920px] space-y-6">
      <PageHeader title="My account" description="Your profile, how you sign in, and the devices you're signed in on." />
      <AccountSettings key={data.user.id} initial={data} notice={google ?? null} />
    </div>
  );
}
