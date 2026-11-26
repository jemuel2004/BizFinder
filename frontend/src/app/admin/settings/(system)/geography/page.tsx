import { formatNumber } from "@bizfinder/shared/format";
import { JobButton } from "@/components/admin/job-button";
import { NoAccess } from "@/components/admin/no-access";
import { StatTile } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Geography" };

export default async function GeographyPage() {
  const { me, allowed } = await pageAccess("geography.manage");
  if (!allowed) return <NoAccess role={me.role} area="Geography" />;
  const g = await api<{ counts: Record<string, number>; source: string; command: string }>("/api/admin/geography", { auth: true });
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Geography</h2>
        <p className="text-sm text-muted">Administrative areas from the Philippine Standard Geographic Code, used to place every record in its barangay, city or municipality, province and region.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Regions" value={g.counts.regions} />
        <StatTile label="Provinces & districts" value={g.counts.provinces} />
        <StatTile label="Cities & municipalities" value={g.counts.cities} />
        <StatTile label="Barangays" value={g.counts.barangays} />
      </div>
      <div className="card space-y-4 p-6 text-sm">
        <p><span className="text-muted">Boundary source:</span> {g.source}</p>
        <p><span className="text-muted">Records outside the mapped boundaries:</span> {formatNumber(g.counts.unassigned)}</p>
        <p className="text-muted">To load or update boundaries, run <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs">{g.command}</code> on the server, then match all records to their areas again.</p>
        <JobButton url="/api/admin/geography/reassign" label="Match all records to their areas again" success="Started in the background" confirmText="Re-match every record to its barangay, city, province and region? This runs in the background." />
      </div>
    </div>
  );
}
