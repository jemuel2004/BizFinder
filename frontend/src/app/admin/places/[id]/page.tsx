import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { FIELD_LABELS, ISSUES, REPORT_KIND_LABELS, type IssueCode, type ReportKind } from "@bizfinder/shared/constants";
import { can } from "@bizfinder/shared/permissions";
import { formatDateTime, placePath } from "@bizfinder/shared/format";
import type { ChangeEntry, PoiDetail } from "@bizfinder/shared/types";
import { NoAccess } from "@/components/admin/no-access";
import { PlacePhotoCard } from "@/components/admin/place-photo-card";
import { PoiForm, VerifyPanel } from "@/components/admin/poi-form";
import { Badge } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Edit place" };

type Detail = { poi: PoiDetail; history: ChangeEntry[]; reports: { id: number; kind: ReportKind; status: string; message: string | null; createdAt: string }[]; duplicates: { id: number; otherId: number; score: number; distanceM: number; status: string }[] };
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

export default async function AdminPlacePage({ params }: { params: Promise<{ id: string }> }) {
  const { me, allowed } = await pageAccess("pois.viewAll");
  if (!allowed) return <NoAccess role={me.role} area="Places" />;
  const { id } = await params;
  const [d, meta] = await Promise.all([
    api<Detail>(`/api/admin/pois/${Number(id) || 0}`, { auth: true }),
    getMeta()
  ]);
  const p = d.poi;
  return (
    <div className="space-y-6">
      <Link href="/admin/places" className="-my-2 inline-flex items-center gap-1.5 py-2 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" /> Places</Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={p.status === "active" ? "success" : "neutral"}>{p.status}</Badge>
            {p.issues.map((i) => <Badge key={i} tone="warning">{ISSUES[i as IssueCode] ?? i}</Badge>)}
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{p.name}</h1>
          <p className="mt-1 text-sm text-muted">#{p.id} · {p.source?.name ?? "Staff"}{p.sourceRef ? ` · ${p.sourceRef}` : ""} · completeness {p.completeness}%</p>
        </div>
        <Link href={placePath(p)} target="_blank" className="-my-2 inline-flex items-center gap-1.5 self-start py-2 text-sm font-medium text-primary sm:self-auto">View public page <ExternalLink className="size-3.5" /></Link>
      </div>
      {p.status === "merged" && p.mergedInto && <p className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning-ink">This record was merged into <Link className="underline" href={`/admin/places/${p.mergedInto}`}>#{p.mergedInto}</Link>. It is kept to preserve its source reference.</p>}

      <PoiForm poi={p} categories={meta?.categories ?? []} canEdit={can(me.role, "pois.edit")} canDelete={can(me.role, "pois.delete")} />

      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="card overflow-hidden">
          <h2 className="border-b border-line px-6 py-4 text-sm font-semibold">History</h2>
          <ol className="divide-y divide-line">
            {d.history.map((h) => (
              <li key={h.id} className="px-6 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium capitalize">{h.action}{h.user ? <span className="font-normal text-muted"> by {h.user}</span> : h.importJobId ? <span className="font-normal text-muted"> by import {can(me.role, "imports.manage") ? <Link className="link" href="/admin/imports">#{h.importJobId}</Link> : `#${h.importJobId}`}</span> : null}</p>
                  <time className="text-xs text-subtle">{formatDateTime(h.createdAt)}</time>
                </div>
                {h.reason && <p className="mt-1 text-sm text-muted">“{h.reason}”</p>}
                {Object.keys(h.changes).length > 0 && (
                  <dl className="mt-2 space-y-1 text-xs">
                    {Object.entries(h.changes).map(([f, [a, b]]) => (
                      <div key={f} className="grid grid-cols-[120px_1fr] gap-2">
                        <dt className="text-subtle">{FIELD_LABELS[f as keyof typeof FIELD_LABELS] ?? f.replace(/_/g, " ")}</dt>
                        <dd className="min-w-0 truncate"><span className="text-danger-ink line-through decoration-danger/40">{show(a)}</span> → <span className="text-success-ink">{show(b)}</span></dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
            {!d.history.length && <li className="px-6 py-8 text-center text-sm text-muted">No changes recorded yet.</li>}
          </ol>
        </div>
        <div className="space-y-6">
          <PlacePhotoCard poi={p} canEdit={can(me.role, "pois.edit")} />
          {can(me.role, "pois.verify") && <VerifyPanel poi={p} />}
          <div className="card p-5">
            <h2 className="text-sm font-semibold">Reports from visitors</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {d.reports.map((r) => <li key={r.id} className="flex justify-between gap-2"><Link href="/admin/corrections" className="link truncate">{REPORT_KIND_LABELS[r.kind]}</Link><Badge tone={r.status === "pending" ? "warning" : "neutral"}>{r.status}</Badge></li>)}
              {!d.reports.length && <li className="text-muted">None.</li>}
            </ul>
          </div>
          <div className="card p-5">
            <h2 className="text-sm font-semibold">Duplicates merged</h2>
            <p className="mt-0.5 text-xs text-muted">Records found to be this same place and merged automatically.</p>
            <ul className="mt-3 space-y-2 text-sm">
              {d.duplicates.filter((x) => x.status === "merged").map((x) => <li key={x.id} className="flex justify-between gap-2"><Link href={`/admin/places/${x.otherId}`} className="link">#{x.otherId}</Link><span className="text-xs text-muted">{Math.round(x.distanceM)} m apart</span></li>)}
              {!d.duplicates.some((x) => x.status === "merged") && <li className="text-muted">None.</li>}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
