import { can } from "@bizfinder/shared/permissions";
import { NoAccess } from "@/components/admin/no-access";
import { ReportsExplorer } from "@/components/admin/reports-explorer";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Reports & exports" };

export default async function ReportsPage() {
  const { me, allowed } = await pageAccess("analytics.view");
  if (!allowed) return <NoAccess role={me.role} area="Reports & exports" />;
  const [types, meta] = await Promise.all([
    api<{ items: { key: string; title: string }[] }>("/api/admin/reports", { auth: true }),
    getMeta()
  ]);
  const exportBase = "/api/exports/pois";
  return (
    <div className="space-y-6">
      <PageHeader title="Reports & exports" description="Statistical reports by category, area and date, ready to download or print. Every download includes the data attribution." />
      <ReportsExplorer types={types.items} categories={meta?.categories ?? []} canExport={can(me.role, "exports.run")} />
      {can(me.role, "exports.run") && (
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Download records</h2>
          <p className="mt-1 text-sm text-muted">Full exports of the directory with source, license and PSGC codes on every row. For filtered downloads, filter the Places list or the public directory and use its download buttons.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(["csv", "xlsx", "geojson"] as const).map((f) => (
              <a key={f} href={`${exportBase}.${f}?scope=staff`} className="inline-flex h-9 items-center rounded-xl border border-line px-4 text-sm font-medium hover:bg-surface-muted">All records · {f.toUpperCase()}</a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
