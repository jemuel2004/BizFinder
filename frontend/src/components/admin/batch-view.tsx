"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, Download, RotateCcw, Square, Wand2 } from "lucide-react";
import { IMPORT_FORMATS, IMPORT_STAGES, MAPPING_FIELDS, REJECT_REASONS, type ColumnMapping, type MappingField } from "@bizfinder/shared/constants";
import { formatBytes, formatDateTime, formatDuration, formatNumber } from "@bizfinder/shared/format";
import type { ImportBatch, ImportJob } from "@bizfinder/shared/types";
import { Progress } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { act, getJson, send } from "@/lib/client";
import { cn } from "@/lib/utils";
import { ImportStatus } from "./status";

const ACTIVE = new Set(["queued", "running", "finalizing", "downloading", "reading", "processing"]);

export function BatchView({ initial }: { initial: ImportBatch }) {
  const router = useRouter();
  const [batch, setBatch] = useState(initial);
  const [mapping, setMapping] = useState<ImportJob | null>(null);
  const live = ACTIVE.has(batch.status) || (batch.jobs ?? []).some((j) => ACTIVE.has(j.status));

  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      getJson<ImportBatch>(`/api/admin/imports/${batch.id}`).then(setBatch).catch(() => {});
    }, 1500);
    return () => clearInterval(t);
  }, [live, batch.id]);

  const jobs = (batch.jobs ?? []).filter((j) => j.status !== "expanded");
  const done = jobs.filter((j) => !ACTIVE.has(j.status)).length;
  const t = batch.totals;
  const tiles = [
    { label: "Rows read", value: t.rowsRead },
    { label: "New", value: t.inserted, tone: "text-success-ink" },
    { label: "Updated", value: t.updated },
    { label: "Unchanged", value: t.unchanged },
    { label: "Duplicates", value: t.duplicates, tone: "text-warning-ink" },
    { label: "Rejected", value: t.rejected, tone: "text-danger-ink" },
  ];
  const refresh = async () => setBatch(await getJson<ImportBatch>(`/api/admin/imports/${batch.id}`));

  return (
    <div className="space-y-6">
      <Link href="/admin/imports" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" /> Imports</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ImportStatus status={batch.status} />
            {batch.isFullSnapshot && <span className="text-xs text-muted">Full snapshot</span>}
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{batch.label}</h1>
          <p className="mt-1 text-sm text-muted">{batch.source?.name} · started {formatDateTime(batch.startedAt ?? batch.createdAt)}{batch.createdBy ? ` by ${batch.createdBy}` : ""}{batch.finishedAt && batch.startedAt ? ` · took ${formatDuration(new Date(batch.finishedAt).getTime() - new Date(batch.startedAt).getTime())}` : ""}</p>
        </div>
        {live && <Button variant="secondary" onClick={() => act(() => send(`/api/admin/imports/${batch.id}/cancel`, "POST").then(refresh), { success: "Import stopped" })}><Square /> Stop import</Button>}
      </div>

      <div className="card p-5">
        <div className="flex items-baseline justify-between text-sm">
          <span>{done} of {jobs.length} file{jobs.length === 1 ? "" : "s"} done</span>
          {live && <span className="text-xs text-muted">Updating live</span>}
        </div>
        <Progress className="mt-3" value={jobs.length ? jobs.reduce((s, j) => s + (ACTIVE.has(j.status) ? j.progress : 1), 0) / jobs.length : 0} />
        <dl className="mt-5 grid grid-cols-3 gap-4 sm:grid-cols-6">
          {tiles.map((x) => (
            <div key={x.label}>
              <dt className="text-xs text-muted">{x.label}</dt>
              <dd className={cn("mt-1 text-xl font-semibold tracking-tight", x.tone)}>{formatNumber(x.value)}</dd>
            </div>
          ))}
        </dl>
        {batch.missingCount !== null && batch.missingCount > 0 && (
          <p className="mt-4 rounded-xl bg-warning-soft px-4 py-2.5 text-sm text-warning-ink">
            {formatNumber(batch.missingCount)} records from this source weren&apos;t in the snapshot. <Link href="/admin/places?issue=missing_in_latest" className="underline">Review them</Link>.
          </p>
        )}
      </div>

      <div className="space-y-3">
        {jobs.map((j) => (
          <div key={j.id} className="card p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-medium">{j.fileName}</p>
                <p className="text-xs text-muted">{j.format ? IMPORT_FORMATS[j.format] : "Detecting format"}{j.fileSize ? ` · ${formatBytes(j.fileSize)}` : ""}{j.timings.total ? ` · ${formatDuration(j.timings.total)}` : ""}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ImportStatus status={j.status} />
                {j.hasErrorReport && <a href={`/api/admin/import-jobs/${j.id}/errors.csv`} className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-medium hover:bg-surface-muted"><Download className="size-3.5" /> Error report</a>}
                {j.status === "needs_mapping" && <Button size="sm" onClick={() => setMapping(j)}><Wand2 /> Choose columns</Button>}
                {(j.status === "failed" || j.status === "cancelled") && <Button size="sm" variant="secondary" onClick={() => act(() => send(`/api/admin/import-jobs/${j.id}/retry`, "POST", {}).then(refresh), { success: "Running again" })}><RotateCcw /> Retry</Button>}
              </div>
            </div>
            {ACTIVE.has(j.status) && (
              <div className="mt-4">
                <div className="flex justify-between text-xs text-muted"><span>{IMPORT_STAGES[j.stage] ?? j.stage}</span><span className="num">{Math.round(j.progress * 100)}%{j.rowsRead ? ` · ${formatNumber(j.rowsRead)} rows` : ""}</span></div>
                <Progress className="mt-2" value={j.progress} indeterminate={j.status === "queued"} />
              </div>
            )}
            {j.errorMessage && <p className="mt-3 flex items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {j.errorMessage}</p>}
            {(j.status === "completed" || j.rowsRead > 0) && !ACTIVE.has(j.status) && (
              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4 text-sm sm:grid-cols-6">
                {[["Rows", j.rowsRead], ["New", j.inserted], ["Updated", j.updated], ["Unchanged", j.unchanged], ["Duplicates", j.duplicates], ["Rejected", j.rejected]].map(([l, v]) => (
                  <div key={l as string}><dt className="text-xs text-subtle">{l}</dt><dd className="num font-medium">{formatNumber(v as number)}</dd></div>
                ))}
              </dl>
            )}
            {Object.keys(j.rejectReasons).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {Object.entries(j.rejectReasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => (
                  <span key={r} className="rounded-full bg-surface-muted px-2.5 py-1 text-xs text-muted">{REJECT_REASONS[r as keyof typeof REJECT_REASONS] ?? r}: <span className="num font-medium text-foreground">{formatNumber(n)}</span></span>
                ))}
              </div>
            )}
            {j.warnings.length > 0 && <ul className="mt-3 space-y-1 text-xs text-warning-ink">{j.warnings.map((w) => <li key={w}>• {w}</li>)}</ul>}
          </div>
        ))}
      </div>
      {mapping && <MappingDialog job={mapping} onClose={() => setMapping(null)} onSaved={() => { setMapping(null); void refresh(); router.refresh(); }} />}
    </div>
  );
}

function MappingDialog({ job, onClose, onSaved }: { job: ImportJob; onClose: () => void; onSaved: () => void }) {
  const [m, setM] = useState<ColumnMapping>(job.mapping ?? {});
  const [busy, setBusy] = useState(false);
  const cols = job.detectedColumns ?? [];
  const fields = Object.keys(MAPPING_FIELDS) as MappingField[];
  const save = async () => {
    setBusy(true);
    const ok = await act(() => send(`/api/admin/import-jobs/${job.id}/retry`, "POST", { mapping: m }), { success: "Running the file with these columns" });
    setBusy(false);
    if (ok) onSaved();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title="Choose the columns" description={`Tell BizFinder which columns of “${job.fileName}” hold each piece of information. A name and a location are required.`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy} disabled={!m.name || !((m.lat && m.lon) || m.coordinates)}>Import with these columns</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <label key={f} className="space-y-1">
            <span className={cn("text-[13px] font-medium", (f === "name" || f === "lat" || f === "lon") && "after:ml-0.5 after:text-danger after:content-['*']")}>{MAPPING_FIELDS[f]}</span>
            <Select value={m[f] ?? ""} onChange={(e) => setM((x) => ({ ...x, [f]: e.target.value || undefined }))}>
              <option value="">Not in this file</option>
              {cols.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </label>
        ))}
      </div>
    </Dialog>
  );
}
