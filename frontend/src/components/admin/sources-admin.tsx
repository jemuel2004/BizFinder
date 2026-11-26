"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pencil, Plus, RefreshCw } from "lucide-react";
import { SOURCE_KIND_LABELS, SOURCE_KINDS, type SourceKind } from "@bizfinder/shared/constants";
import { formatNumber, formatRelative } from "@bizfinder/shared/format";
import type { DataSource } from "@bizfinder/shared/types";
import { Badge } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { act, ClientError, send } from "@/lib/client";

type Form = { name: string; kind: SourceKind; homepageUrl: string; license: string; attribution: string; description: string; updateUrl: string; isAuthoritative: boolean };
const empty: Form = { name: "", kind: "government", homepageUrl: "", license: "", attribution: "", description: "", updateUrl: "", isAuthoritative: false };

export function SourceDialog({ source, trigger }: { source?: DataSource; trigger: (open: () => void) => React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Form>(source ? { name: source.name, kind: source.kind, homepageUrl: source.homepageUrl ?? "", license: source.license ?? "", attribution: source.attribution ?? "", description: source.description ?? "", updateUrl: source.updateUrl ?? "", isAuthoritative: source.isAuthoritative } : empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      await send(source ? `/api/admin/sources/${source.id}` : "/api/admin/sources", source ? "PATCH" : "POST", f);
      setOpen(false);
      router.refresh();
    } catch (e) {
      const err = e as ClientError;
      setErrors(err.fieldErrors ?? { _: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {trigger(() => setOpen(true))}
      <Dialog open={open} onOpenChange={setOpen} title={source ? "Edit data source" : "Add a data source"} size="lg" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={errors.name} className="sm:col-span-2">{(id) => <Input id={id} value={f.name} onChange={set("name")} />}</Field>
          <Field label="Type">{(id) => <Select id={id} value={f.kind} onChange={set("kind")}>{SOURCE_KINDS.map((k) => <option key={k} value={k}>{SOURCE_KIND_LABELS[k]}</option>)}</Select>}</Field>
          <Field label="License">{(id) => <Input id={id} value={f.license} onChange={set("license")} placeholder="e.g. ODbL 1.0, CC BY 4.0" />}</Field>
          <Field label="Attribution" className="sm:col-span-2">{(id) => <Input id={id} value={f.attribution} onChange={set("attribution")} placeholder="Shown with the data, e.g. © OpenStreetMap contributors" />}</Field>
          <Field label="Website" className="sm:col-span-2">{(id) => <Input id={id} value={f.homepageUrl} onChange={set("homepageUrl")} />}</Field>
          <Field label="Update link" hint="A direct download of the latest complete dataset, for one-click updates." className="sm:col-span-2">{(id) => <Input id={id} value={f.updateUrl} onChange={set("updateUrl")} className="font-mono text-xs" />}</Field>
          <Field label="Description" className="sm:col-span-2">{(id) => <Textarea id={id} value={f.description} onChange={set("description")} className="min-h-16" />}</Field>
          <div className="sm:col-span-2"><Checkbox checked={f.isAuthoritative} onChange={(e) => setF((x) => ({ ...x, isAuthoritative: e.target.checked }))} label="An authoritative source (official registry, the establishment itself)" /></div>
          {errors._ && <p className="text-sm text-danger-ink sm:col-span-2">{errors._}</p>}
        </div>
      </Dialog>
    </>
  );
}

export function SourcesTable({ sources, canManage }: { sources: DataSource[]; canManage: boolean }) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <h2 className="text-sm font-semibold">{sources.length} sources</h2>
        {canManage && <SourceDialog trigger={(open) => <Button size="sm" onClick={open}><Plus /> Add source</Button>} />}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="px-6 py-3 font-medium">Source</th><th className="px-3 py-3 font-medium">Type</th><th className="px-3 py-3 font-medium">License</th><th className="px-3 py-3 text-right font-medium">Records</th><th className="px-3 py-3 text-right font-medium">Versions</th><th className="px-6 py-3 text-right font-medium">Last import</th></tr></thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.id} className="border-b border-line/60 last:border-0 hover:bg-surface-muted/60">
                <td className="px-6 py-3"><Link href={`/admin/sources/${s.id}`} className="font-medium hover:text-primary">{s.name}</Link>{s.isAuthoritative && <Badge tone="primary" className="ml-2">Authoritative</Badge>}</td>
                <td className="px-3 py-3 text-muted">{SOURCE_KIND_LABELS[s.kind]}</td>
                <td className="px-3 py-3 text-muted">{s.license ?? "—"}</td>
                <td className="num px-3 py-3 text-right">{formatNumber(s.recordCount)}</td>
                <td className="num px-3 py-3 text-right">{s.versionCount}</td>
                <td className="px-6 py-3 text-right text-xs text-muted">{s.lastImportAt ? formatRelative(s.lastImportAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SourceActions({ source, canManage, canImport }: { source: DataSource; canManage: boolean; canImport: boolean }) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap gap-2">
      {canImport && source.updateUrl && (
        <Button onClick={async () => { const r = await act(() => send<{ batchId: number }>(`/api/admin/sources/${source.id}/refresh`, "POST"), { success: "Update started" }); if (r) router.push(`/admin/imports/${r.batchId}`); }}>
          <RefreshCw /> Update from link
        </Button>
      )}
      {canManage && <SourceDialog source={source} trigger={(open) => <Button variant="secondary" onClick={open}><Pencil /> Edit</Button>} />}
    </div>
  );
}
