import { can } from "@bizfinder/shared/permissions";
import { NoAccess } from "@/components/admin/no-access";
import { TaxonomyAdmin } from "@/components/admin/taxonomy-admin";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Categories & classification" };

export default async function TaxonomyPage() {
  const { me, allowed } = await pageAccess("taxonomy.manage");
  if (!allowed) return <NoAccess role={me.role} area="Categories & classification" />;
  const t = await api<{ categories: Parameters<typeof TaxonomyAdmin>[0]["categories"]; rules: Parameters<typeof TaxonomyAdmin>[0]["rules"] }>("/api/admin/taxonomy", { auth: true });
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Categories & classification</h2>
        <p className="text-sm text-muted">The categories visitors browse, and the rules that classify imported records automatically.</p>
      </div>
      <TaxonomyAdmin categories={t.categories} rules={t.rules} canEdit={can(me.role, "taxonomy.manage")} />
    </div>
  );
}
