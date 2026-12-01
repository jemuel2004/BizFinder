import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { SOURCE_KIND_LABELS } from "@bizfinder/shared/constants";
import { can } from "@bizfinder/shared/permissions";
import { formatDateTime, formatNumber } from "@bizfinder/shared/format";
import type { DataSource, DatasetVersion, ImportBatch } from "@bizfinder/shared/types";
import { NoAccess } from "@/components/admin/no-access";
import { SourceActions } from "@/components/admin/sources-admin";
import { ImportStatus } from "@/components/admin/status";
import { StatTile } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Source" };

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { me, allowed } = await pageAccess("sources.view");
  if (!allowed) return <NoAccess role={me.role} area="Sources & versions" />;
  const { id } = await params;
  const d = await api<{ source: DataSource; versions: DatasetVersion[]; batches: ImportBatch[]; presence: { current: number; missing: number } }>(`/api/admin/sources/${Number(id) || 0}`, { auth: true });
  const s = d.source;
  const batchStatus = new Map(d.batches.map((b) => [b.id, b.status]));
  return (
    <div className="space-y-6">
      <Link href="/admin/sources" className="-my-2 inline-flex items-center gap-1.5 self-start py-2 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" /> Sources</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">{SOURCE_KIND_LABELS[s.kind]}</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{s.name}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{s.description ?? "No description."} {s.homepageUrl && <a href={s.homepageUrl} target="_blank" rel="noreferrer" className="link -my-2 inline-flex items-center gap-1 py-2">Website <ExternalLink className="size-3" /></a>}</p>
        </div>
        <SourceActions source={s} canManage={can(me.role, "sources.manage")} canImport={can(me.role, "imports.manage")} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Records" value={s.recordCount} />
        <StatTile label="In the latest snapshot" value={d.presence.current} />
        <StatTile label="Missing from the latest snapshot" value={d.presence.missing} tone={d.presence.missing ? "warning" : "default"} href={d.presence.missing ? `/admin/places?source=${s.id}&issue=missing_in_latest` : undefined} />
        <StatTile label="License" value={s.license ?? "—"} note={s.attribution ?? undefined} />
      </div>
      <div className="card overflow-hidden">
        <h2 className="border-b border-line px-6 py-4 text-sm font-semibold">Versions</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="px-6 py-3 font-medium">Version</th><th className="px-3 py-3 font-medium">Import</th><th className="px-3 py-3 text-right font-medium">New</th><th className="px-3 py-3 text-right font-medium">Modified</th><th className="px-3 py-3 text-right font-medium">Unchanged</th><th className="px-3 py-3 text-right font-medium">Possibly removed</th><th className="px-6 py-3 text-right font-medium">Date</th></tr></thead>
            <tbody>
              {d.versions.map((v) => (
                <tr key={v.id} className="border-b border-line/60 last:border-0">
                  <td className="px-6 py-3"><span className="font-medium">{v.label}</span>{v.isFullSnapshot && <span className="ml-2 text-xs text-subtle">snapshot</span>}</td>
                  <td className="px-3 py-3">{v.batchId ? <Link href={`/admin/imports/${v.batchId}`} className="-my-2 inline-flex py-2"><ImportStatus status={batchStatus.get(v.batchId) ?? "completed"} /></Link> : "—"}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(v.stats.inserted)}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(v.stats.updated)}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(v.stats.unchanged)}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(v.stats.missing)}</td>
                  <td className="px-6 py-3 text-right text-xs text-muted">{formatDateTime(v.createdAt)}</td>
                </tr>
              ))}
              {!d.versions.length && <tr><td colSpan={7} className="px-6 py-10 text-center text-muted">No imports into this source yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
