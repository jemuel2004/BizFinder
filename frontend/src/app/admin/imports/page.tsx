import Link from "next/link";
import { formatNumber, formatRelative } from "@bizfinder/shared/format";
import type { DataSource, ImportBatch } from "@bizfinder/shared/types";
import { ImportCenter } from "@/components/admin/import-center";
import { NoAccess } from "@/components/admin/no-access";
import { ImportStatus } from "@/components/admin/status";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Imports" };

export default async function ImportsPage() {
  const { me, allowed } = await pageAccess("imports.manage");
  if (!allowed) return <NoAccess role={me.role} area="Imports" />;
  const [sources, presets, batches] = await Promise.all([
    api<{ items: DataSource[] }>("/api/admin/sources", { auth: true }),
    api<{ items: { key: string; label: string; url: string; recommended: boolean; description: string }[] }>("/api/admin/imports/presets", { auth: true }),
    api<{ items: ImportBatch[] }>("/api/admin/imports?limit=15", { auth: true }),
  ]);
  return (
    <div className="space-y-8">
      <PageHeader title="Imports" description="Add or update places from files, links and ready-made datasets. Large files upload in resumable pieces and are processed in the background, several at once." />
      <ImportCenter sources={sources.items.filter((s) => s.slug !== "manual")} presets={presets.items} />
      <div className="card overflow-hidden">
        <h2 className="border-b border-line px-6 py-4 text-sm font-semibold">Import history</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-subtle">
                <th className="px-6 py-3 font-medium">Import</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 text-right font-medium">New</th>
                <th className="px-3 py-3 text-right font-medium">Updated</th>
                <th className="px-3 py-3 text-right font-medium">Duplicates</th>
                <th className="px-3 py-3 text-right font-medium">Rejected</th>
                <th className="px-6 py-3 text-right font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {batches.items.map((b) => (
                <tr key={b.id} className="border-b border-line/60 last:border-0 hover:bg-surface-muted/60">
                  <td className="px-6 py-3">
                    <Link href={`/admin/imports/${b.id}`} className="font-medium hover:text-primary">{b.label}</Link>
                    <span className="block text-xs text-subtle">{b.source?.name} · {b.jobCount} file{b.jobCount === 1 ? "" : "s"}{b.isFullSnapshot ? " · snapshot" : ""}</span>
                  </td>
                  <td className="px-3 py-3"><ImportStatus status={b.status} /></td>
                  <td className="num px-3 py-3 text-right">{formatNumber(b.totals.inserted)}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(b.totals.updated)}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(b.totals.duplicates)}</td>
                  <td className="num px-3 py-3 text-right">{formatNumber(b.totals.rejected)}</td>
                  <td className="px-6 py-3 text-right text-xs text-muted">{formatRelative(b.finishedAt ?? b.createdAt)}</td>
                </tr>
              ))}
              {!batches.items.length && <tr><td colSpan={7} className="px-6 py-10 text-center text-muted">No imports yet. Your first import appears here.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
