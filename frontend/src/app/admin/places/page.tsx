import { can } from "@bizfinder/shared/permissions";
import type { DataSource, Paged, PoiSummary } from "@bizfinder/shared/types";
import { NoAccess } from "@/components/admin/no-access";
import { PlacesAdmin, type PlacesAccess } from "@/components/admin/places-admin";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api, flatParams, qs, type SearchParams } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Places" };

export default async function AdminPlacesPage({ searchParams }: { searchParams: SearchParams }) {
  const { me, allowed } = await pageAccess("pois.viewAll");
  if (!allowed) return <NoAccess role={me.role} area="Places" />;
  const p = await flatParams(searchParams);
  const [data, meta, sources] = await Promise.all([
    api<Paged<PoiSummary>>(`/api/admin/pois${qs({ ...p, limit: 50 })}`, { auth: true }),
    getMeta(),
    api<{ items: DataSource[] }>("/api/admin/sources", { auth: true }),
  ]);
  const access: PlacesAccess = { verify: can(me.role, "pois.verify"), edit: can(me.role, "pois.edit"), delete: can(me.role, "pois.delete") };
  const bulkHint = access.edit
    ? "Select records to verify, recategorize or archive them in bulk."
    : access.verify
      ? "Select records to verify them or mark them for review in bulk."
      : "";
  return (
    <div className="space-y-6">
      <PageHeader title="Places" description={`Every record in the directory, including hidden and archived ones. ${bulkHint}`.trim()} />
      <PlacesAdmin data={data} categories={meta?.categories ?? []} sources={sources.items} access={access} />
    </div>
  );
}
