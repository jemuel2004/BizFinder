import { can } from "@bizfinder/shared/permissions";
import type { DataSource } from "@bizfinder/shared/types";
import { NoAccess } from "@/components/admin/no-access";
import { SourcesTable } from "@/components/admin/sources-admin";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Sources & versions" };

export default async function SourcesPage() {
  const { me, allowed } = await pageAccess("sources.view");
  if (!allowed) return <NoAccess role={me.role} area="Sources & versions" />;
  const sources = await api<{ items: DataSource[] }>("/api/admin/sources", { auth: true });
  return (
    <div className="space-y-6">
      <PageHeader title="Sources & versions" description="Where every record comes from. Each import creates a dataset version, so you can see what was added, changed or disappeared between snapshots." />
      <SourcesTable sources={sources.items} canManage={can(me.role, "sources.manage")} />
    </div>
  );
}
