import Link from "next/link";
import { GitMerge } from "lucide-react";
import { ISSUES, REJECT_REASONS, type IssueCode, type RejectReason } from "@bizfinder/shared/constants";
import { formatNumber, formatPercent, formatRelative } from "@bizfinder/shared/format";
import { can, canSettingGroup } from "@bizfinder/shared/permissions";
import { JobButton } from "@/components/admin/job-button";
import { NoAccess } from "@/components/admin/no-access";
import { BarList } from "@/components/charts/bar-list";
import { PageHeader, StatTile } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Data quality" };

type Quality = {
  fields: Record<string, number>;
  issues: { issue: string; n: number }[];
  bySource: { id: number; name: string; n: number; avg: number; verified: number; incomplete: number }[];
  completeness: { bucket: string; count: number }[];
  recentRejections: { reason: string; n: number }[];
  incompleteBelow: number;
};

export default async function QualityPage() {
  const { me, allowed } = await pageAccess("quality.view");
  if (!allowed) return <NoAccess role={me.role} area="Data quality" />;
  const [q, dup] = await Promise.all([
    api<Quality>("/api/admin/quality", { auth: true }),
    api<{ merged: number; mergedLast30Days: number; lastMergedAt: string | null }>("/api/admin/duplicates/summary", { auth: true }).catch(() => null),
  ]);
  const f = q.fields;
  const pct = (n: number) => (f.total ? n / f.total : 0);
  return (
    <div className="space-y-6">
      <PageHeader title="Data quality" description="How complete and consistent the directory is, and where to focus clean-up." actions={can(me.role, "quality.manage") ? <JobButton url="/api/admin/duplicates/merge" label="Check for duplicates now" success="Duplicate check started. It runs in the background." /> : undefined} />
      <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-ink"><GitMerge className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Duplicates are merged automatically</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
            When two records are the same place (the same kind of place, the same or nearly the same name, a few meters apart), the more complete one is kept and the other is merged into it. This happens during every import and in a daily check.{" "}
            {canSettingGroup(me.role, "quality") ? <>The thresholds are in <Link href="/admin/settings/quality" className="link">Settings → Data quality</Link>.</> : "Data managers and administrators set the thresholds."}
          </p>
        </div>
        {dup && (
          <dl className="flex shrink-0 gap-6 text-right">
            <div><dt className="text-xs text-muted">Merged</dt><dd className="num text-xl font-semibold">{formatNumber(dup.merged)}</dd></div>
            <div><dt className="text-xs text-muted">Last 30 days</dt><dd className="num text-xl font-semibold">{formatNumber(dup.mergedLast30Days)}</dd></div>
            {dup.lastMergedAt && <div className="hidden md:block"><dt className="text-xs text-muted">Latest</dt><dd className="mt-1.5 text-sm">{formatRelative(dup.lastMergedAt)}</dd></div>}
          </dl>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Average completeness" value={`${f.avg_completeness ?? 0}%`} />
        <StatTile label={`Incomplete (under ${q.incompleteBelow}%)`} value={f.incomplete} tone="warning" href="/admin/places?incomplete=1" note={formatPercent(pct(f.incomplete))} />
        <StatTile label="Matched to a barangay" value={formatPercent(pct(f.barangay))} note={`${formatNumber(f.barangay)} records`} />
        <StatTile label="Matched to a city or town" value={formatPercent(pct(f.city))} note={`${formatNumber(f.city)} records`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Field coverage</h2>
          <p className="text-xs text-muted">Share of active records that have each piece of information</p>
          <BarList className="mt-5" max={1} format="percent" items={[
            { key: "address", label: "Street address", value: pct(f.address) },
            { key: "hours", label: "Opening hours", value: pct(f.hours) },
            { key: "phone", label: "Phone", value: pct(f.phone) },
            { key: "website", label: "Website", value: pct(f.website) },
            { key: "email", label: "Email", value: pct(f.email) },
            { key: "postcode", label: "ZIP code", value: pct(f.postcode) },
          ]} />
        </div>
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Open issues</h2>
          <p className="text-xs text-muted">Click to see the records</p>
          <ul className="mt-4 divide-y divide-line">
            {q.issues.map((i) => (
              <li key={i.issue}>
                <Link href={`/admin/places?issue=${i.issue}`} className="flex items-center justify-between py-3 text-sm hover:text-primary">
                  {ISSUES[i.issue as IssueCode] ?? i.issue}
                  <span className="num font-medium">{formatNumber(i.n)}</span>
                </Link>
              </li>
            ))}
            {!q.issues.length && <li className="py-6 text-center text-sm text-muted">No open issues.</li>}
          </ul>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Completeness</h2>
          <p className="text-xs text-muted">Records by completeness score</p>
          <BarList className="mt-5" items={q.completeness.map((b) => ({ key: b.bucket, label: `${b.bucket}%`, value: b.count }))} share />
        </div>
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Why rows were rejected</h2>
          <p className="text-xs text-muted">Imports of the last 90 days</p>
          <BarList className="mt-5" items={q.recentRejections.map((r) => ({ key: r.reason, label: REJECT_REASONS[r.reason as RejectReason] ?? r.reason, value: r.n }))} emptyLabel="No rejected rows." />
        </div>
      </div>
      <div className="card overflow-hidden">
        <h2 className="border-b border-line px-4 py-4 text-sm font-semibold sm:px-6">Quality by source</h2>
        {/* Phones: source, records and completeness; verified and incomplete counts from 640px. */}
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="px-4 py-3 font-medium sm:px-6">Source</th><th className="px-3 py-3 text-right font-medium">Records</th><th className="px-3 py-3 text-right font-medium">Avg. completeness</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Verified</th><th className="hidden px-6 py-3 text-right font-medium sm:table-cell">Incomplete</th></tr></thead>
          <tbody>
            {q.bySource.map((s) => (
              <tr key={s.id} className="border-b border-line/60 last:border-0">
                <td className="px-4 py-3 sm:px-6">{can(me.role, "sources.view") ? <Link href={`/admin/sources/${s.id}`} className="hover:text-primary">{s.name}</Link> : s.name}</td>
                <td className="num px-3 py-3 text-right">{formatNumber(s.n)}</td>
                <td className="num px-3 py-3 text-right">{s.avg}%</td>
                <td className="num hidden px-3 py-3 text-right sm:table-cell">{formatNumber(s.verified)}</td>
                <td className="num hidden px-6 py-3 text-right sm:table-cell">{formatNumber(s.incomplete)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
