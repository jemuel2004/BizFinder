import { formatDateTime, formatNumber } from "@bizfinder/shared/format";
import type { AuditEntry } from "@bizfinder/shared/types";
import { NoAccess } from "@/components/admin/no-access";
import { PageHeader, Pagination } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api, flatParams, qs, type SearchParams } from "@/lib/api";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  const { me, allowed } = await pageAccess("audit.view");
  if (!allowed) return <NoAccess role={me.role} area="The audit log" />;
  const p = await flatParams(searchParams);
  const data = await api<{ items: AuditEntry[]; total: number; page: number; pages: number; areas: string[] }>(`/api/admin/audit${qs({ ...p, limit: 50 })}`, { auth: true });
  return (
    <div className="space-y-6">
      <PageHeader title="Audit log" description="Every sign-in, edit, import, approval, export and settings change, with who did it and from where." />
      <form className="card flex flex-wrap items-end gap-3 p-4">
        <label className="space-y-1.5"><span className="text-[13px] font-medium">Area</span>
          <select name="action" defaultValue={p.action ?? ""} className="block h-10 rounded-xl border border-line bg-surface px-3 text-sm">
            <option value="">Everything</option>
            {data.areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="space-y-1.5"><span className="text-[13px] font-medium">Contains</span><input name="q" defaultValue={p.q ?? ""} className="block h-10 rounded-xl border border-line bg-surface px-3 text-sm" /></label>
        <label className="space-y-1.5"><span className="text-[13px] font-medium">From</span><input type="date" name="from" defaultValue={p.from ?? ""} className="block h-10 rounded-xl border border-line bg-surface px-3 text-sm" /></label>
        <label className="space-y-1.5"><span className="text-[13px] font-medium">Until</span><input type="date" name="to" defaultValue={p.to ?? ""} className="block h-10 rounded-xl border border-line bg-surface px-3 text-sm" /></label>
        <button className="h-10 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground">Filter</button>
        <span className="ml-auto text-sm text-muted">{formatNumber(data.total)} entries</span>
      </form>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="px-6 py-3 font-medium">When</th><th className="px-3 py-3 font-medium">Who</th><th className="px-3 py-3 font-medium">What</th><th className="px-6 py-3 font-medium">IP</th></tr></thead>
            <tbody>
              {data.items.map((e) => (
                <tr key={e.id} className="border-b border-line/60 last:border-0 align-top">
                  <td className="whitespace-nowrap px-6 py-2.5 text-xs text-muted">{formatDateTime(e.createdAt)}</td>
                  <td className="px-3 py-2.5">{e.user ? <><p className="font-medium">{e.user.name}</p><p className="text-xs text-subtle">{e.user.email}</p></> : <span className="text-muted">System</span>}</td>
                  <td className="px-3 py-2.5"><p>{e.summary}</p><p className="font-mono text-[11px] text-subtle">{e.action}{e.entityType ? ` · ${e.entityType}${e.entityId ? ` #${e.entityId.slice(0, 8)}` : ""}` : ""}</p></td>
                  <td className="px-6 py-2.5 font-mono text-xs text-muted">{e.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Pagination page={data.page} pages={data.pages} href={(n) => `/admin/audit${qs({ ...p, page: n })}`} />
    </div>
  );
}
