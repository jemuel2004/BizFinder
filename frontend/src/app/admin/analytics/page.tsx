import { AnalyticsExplorer } from "@/components/admin/analytics-explorer";
import { NoAccess } from "@/components/admin/no-access";
import { PageHeader } from "@/components/ui/bits";
import { ButtonLink } from "@/components/ui/button";
import { pageAccess } from "@/lib/access";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const { me, allowed } = await pageAccess("analytics.view");
  if (!allowed) return <NoAccess role={me.role} area="Analytics" />;
  const meta = await getMeta();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="How records are distributed across the country. Fewer records means fewer mapped places, not necessarily fewer establishments."
        actions={<><ButtonLink href="/insights" variant="secondary">Public insights</ButtonLink><ButtonLink href="/map?heat=1" variant="secondary">Density heatmap</ButtonLink></>}
      />
      <AnalyticsExplorer categories={meta?.categories ?? []} regions={(meta?.regions ?? []).map((r) => ({ code: r.code, name: r.name }))} />
    </div>
  );
}
