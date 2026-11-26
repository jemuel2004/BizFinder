import type { Role } from "@bizfinder/shared/constants";
import type { StaffUser } from "@bizfinder/shared/types";
import { NoAccess } from "@/components/admin/no-access";
import { RoleAccessTable } from "@/components/admin/role-access";
import { UsersAdmin } from "@/components/admin/users-admin";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Users & roles" };

export default async function UsersPage() {
  const { me, allowed } = await pageAccess("users.manage");
  if (!allowed) return <NoAccess role={me.role} area="Users & roles" />;
  const [users, meta] = await Promise.all([api<{ items: StaffUser[] }>("/api/admin/users", { auth: true }), getMeta()]);
  const counts: Partial<Record<Role, number>> = {};
  for (const u of users.items) if (u.status === "active") counts[u.role] = (counts[u.role] ?? 0) + 1;
  return (
    <div className="space-y-6">
      <PageHeader title="Users & roles" description="Staff accounts, what each role can do, and which categories or regions a person manages." />
      <UsersAdmin users={users.items} categories={meta?.categories ?? []} regions={(meta?.regions ?? []).map((r) => ({ code: r.code, name: r.name }))} meId={me.id} />
      <RoleAccessTable counts={counts} />
    </div>
  );
}
