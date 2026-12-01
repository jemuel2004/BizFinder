import { formatDateTime, formatNumber, formatRelative } from "@bizfinder/shared/format";
import { JobButton } from "@/components/admin/job-button";
import { NoAccess } from "@/components/admin/no-access";
import { ImportStatus } from "@/components/admin/status";
import { Badge } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "System & jobs" };

type System = {
  workers: { id: string; running: number; lastSeen: string; online: boolean }[];
  jobs: { id: number; type: string; status: string; progress: number; message: string | null; createdAt: string; finishedAt: string | null }[];
  database: { size: string; version: string; postgis: string };
  tables: { name: string; size: string; rows: number }[];
  node: string;
};

export default async function SystemPage() {
  const { me, allowed } = await pageAccess("jobs.run");
  if (!allowed) return <NoAccess role={me.role} area="System & jobs" />;
  const s = await api<System>("/api/admin/system", { auth: true });
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">System & jobs</h2>
          <p className="text-sm text-muted">Background workers, the job queue and the database.</p>
        </div>
        <JobButton url="/api/admin/system/refresh-stats" label="Refresh statistics now" success="Statistics refresh queued" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5">
          <h3 className="text-sm font-semibold">Workers</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {s.workers.map((w) => <li key={w.id} className="flex items-center justify-between gap-2"><span className="truncate font-mono text-xs">{w.id}</span><Badge tone={w.online ? "success" : "neutral"}>{w.online ? `online · ${w.running} running` : `last seen ${formatRelative(w.lastSeen)}`}</Badge></li>)}
            {!s.workers.length && <li className="text-muted">No worker has started yet.</li>}
          </ul>
        </div>
        <div className="card p-5">
          <h3 className="text-sm font-semibold">Database</h3>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Size</dt><dd>{s.database.size}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">PostgreSQL</dt><dd>{s.database.version}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">PostGIS</dt><dd>{s.database.postgis}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Node.js (API)</dt><dd>{s.node}</dd></div>
          </dl>
        </div>
        <div className="card p-5">
          <h3 className="text-sm font-semibold">Largest tables</h3>
          <ul className="mt-3 space-y-1.5 text-sm">
            {s.tables.slice(0, 6).map((t) => <li key={t.name} className="flex justify-between gap-2"><span className="font-mono text-xs">{t.name}</span><span className="text-muted">{t.size} · {formatNumber(t.rows)} rows</span></li>)}
          </ul>
        </div>
      </div>
      <div className="card overflow-hidden">
        <h3 className="border-b border-line px-4 py-4 text-sm font-semibold sm:px-6">Recent jobs</h3>
        {/* Phones: the job type (with when it was queued under it) and its status; the rest from 640/768px. */}
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="hidden px-6 py-3 font-medium sm:table-cell">#</th><th className="px-4 py-3 font-medium sm:px-3">Type</th><th className="px-3 py-3 font-medium">Status</th><th className="hidden px-3 py-3 font-medium md:table-cell">Message</th><th className="hidden px-6 py-3 text-right font-medium sm:table-cell">Queued</th></tr></thead>
          <tbody>
            {s.jobs.map((j) => (
              <tr key={j.id} className="border-b border-line/60 last:border-0">
                <td className="num hidden px-6 py-2.5 text-subtle sm:table-cell">{j.id}</td>
                <td className="px-4 py-2.5 sm:px-3"><span className="break-all font-mono text-xs">{j.type}</span><span className="block text-xs text-muted sm:hidden">{formatDateTime(j.createdAt)}</span></td>
                <td className="px-3 py-2.5"><ImportStatus status={j.status === "running" ? "processing" : j.status} /></td>
                <td className="hidden max-w-[320px] truncate px-3 py-2.5 text-xs text-muted md:table-cell">{j.message ?? (j.status === "running" ? `${Math.round(j.progress * 100)}%` : "")}</td>
                <td className="hidden px-6 py-2.5 text-right text-xs text-muted sm:table-cell">{formatDateTime(j.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
