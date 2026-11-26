"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CheckCircle2, FileUp, FolderOpen, Link2, Plus, RotateCcw, Sparkles, Trash2, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { IMPORT_EXTENSIONS, SOURCE_KIND_LABELS, SOURCE_KINDS, type SourceKind } from "@bizfinder/shared/constants";
import { formatBytes } from "@bizfinder/shared/format";
import type { DataSource } from "@bizfinder/shared/types";
import { Progress } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { send } from "@/lib/client";
import { uploadFile } from "@/lib/uploader";
import { cn } from "@/lib/utils";

type Item = { key: string; file: File; status: "waiting" | "uploading" | "done" | "failed"; loaded: number; uploadId?: string; error?: string };
type Preset = { key: string; label: string; url: string; recommended: boolean; description: string };

const accepted = (name: string) => IMPORT_EXTENSIONS.some((e) => name.toLowerCase().endsWith(e)) || name.toLowerCase().endsWith(".kmz");
const kindOf = (name: string) => {
  const n = name.toLowerCase();
  if (n.endsWith(".zip") || n.endsWith(".kmz")) return "Archive";
  if (/\.(csv|tsv|txt)$/.test(n)) return "CSV";
  if (n.endsWith(".xlsx")) return "Excel";
  if (/\.(geojson|geojsonl|geojsons)$/.test(n)) return "GeoJSON";
  if (/\.(json|ndjson|jsonl)$/.test(n)) return "JSON";
  if (n.endsWith(".kml")) return "KML";
  if (n.endsWith(".osm")) return "OSM XML";
  if (n.endsWith(".gpkg")) return "GeoPackage";
  if (/\.(shp|dbf|prj|cpg|shx)$/.test(n)) return "Shapefile part";
  return "File";
};

export function ImportCenter({ sources, presets }: { sources: DataSource[]; presets: Preset[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [urls, setUrls] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [sourceId, setSourceId] = useState<string>(String(sources.find((s) => s.kind !== "manual" && s.slug !== "uploaded-files")?.id ?? ""));
  const [newSource, setNewSource] = useState({ name: "", kind: "government" as SourceKind, license: "", attribution: "" });
  const [label, setLabel] = useState("");
  const [snapshot, setSnapshot] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const add = (files: FileList | File[]) => {
    const list = [...files];
    const skipped = list.filter((f) => !accepted(f.name));
    const ok = list.filter((f) => accepted(f.name));
    if (skipped.length) toast.warning(`${skipped.length} file${skipped.length === 1 ? "" : "s"} skipped`, { description: "Only CSV, Excel, JSON, GeoJSON, KML/KMZ, OSM, Shapefile, GeoPackage and ZIP files can be imported." });
    setItems((cur) => [...cur, ...ok.filter((f) => !cur.some((c) => c.file.name === f.name && c.file.size === f.size)).map((file) => ({ key: `${file.name}:${file.size}:${file.lastModified}`, file, status: "waiting" as const, loaded: 0 }))]);
  };
  const update = (key: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const totalBytes = items.reduce((s, i) => s + i.file.size, 0);
  const loadedBytes = items.reduce((s, i) => s + (i.status === "done" ? i.file.size : i.loaded), 0);
  const linkList = [...picked.map((k) => presets.find((p) => p.key === k)!.url), ...urls.split(/\s+/).map((u) => u.trim()).filter(Boolean)];
  const ready = (items.length > 0 || linkList.length > 0) && (sourceId === "new" ? newSource.name.trim().length >= 2 : true);

  const start = async () => {
    setBusy(true);
    abort.current = new AbortController();
    const signal = abort.current.signal;
    // Upload two files at a time (each one several pieces at a time).
    const pending = items.filter((i) => i.status !== "done");
    const ids = new Map(items.filter((i) => i.uploadId && i.status === "done").map((i) => [i.key, i.uploadId!]));
    let failed = 0;
    const worker = async () => {
      while (pending.length) {
        const item = pending.shift()!;
        update(item.key, { status: "uploading", error: undefined });
        try {
          const id = await uploadFile(item.file, (p) => update(item.key, { loaded: p.loaded }), signal, item.uploadId);
          ids.set(item.key, id);
          update(item.key, { status: "done", uploadId: id, loaded: item.file.size });
        } catch (err) {
          failed++;
          update(item.key, { status: "failed", error: (err as Error).message });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (failed) {
      setBusy(false);
      toast.error(`${failed} file${failed === 1 ? "" : "s"} didn't upload`, { description: "Retry them, or remove them to import the rest." });
      return;
    }
    try {
      const result = await send<{ batchId: number }>("/api/admin/imports", "POST", {
        label: label || null,
        sourceId: sourceId && sourceId !== "new" ? Number(sourceId) : null,
        newSource: sourceId === "new" ? { name: newSource.name, kind: newSource.kind, license: newSource.license || null, attribution: newSource.attribution || null } : null,
        isFullSnapshot: snapshot,
        uploadIds: [...ids.values()],
        urls: linkList,
      });
      toast.success("Import started", { description: "Files are processed in the background. You can leave this page." });
      router.push(`/admin/imports/${result.batchId}`);
    } catch (err) {
      toast.error("The import couldn't start", { description: (err as Error).message });
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
      <div className="space-y-6">
        {/* Drop zone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
          className={cn("relative overflow-hidden rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-300", drag ? "scale-[1.01] border-primary bg-primary-soft" : "border-line-strong bg-surface")}
        >
          <motion.div animate={drag ? { y: -4, scale: 1.05 } : { y: 0, scale: 1 }} className="mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-primary to-[#1a36a8] text-white shadow-glow">
            <UploadCloud className="size-6" />
          </motion.div>
          <h2 className="mt-4 text-base font-semibold">Drop files or a whole folder here</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">CSV, Excel, JSON, GeoJSON, KML/KMZ, OpenStreetMap, Shapefile (with its .dbf and .prj), GeoPackage or ZIP. As many files as you like, up to several gigabytes each.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={() => fileInput.current?.click()}><FileUp /> Choose files</Button>
            <Button variant="ghost" onClick={() => folderInput.current?.click()}><FolderOpen /> Choose a folder</Button>
          </div>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
          <input ref={folderInput} type="file" multiple hidden {...({ webkitdirectory: "", directory: "" } as object)} onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
        </div>

        <AnimatePresence initial={false}>
          {items.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-3">
                <p className="text-sm"><span className="font-semibold">{items.length}</span> file{items.length === 1 ? "" : "s"} · {formatBytes(totalBytes)}</p>
                {!busy && <button type="button" onClick={() => setItems([])} className="text-xs font-medium text-muted hover:text-danger-ink">Clear all</button>}
              </div>
              {busy && <Progress value={totalBytes ? loadedBytes / totalBytes : 0} className="rounded-none" />}
              <ul className="max-h-80 divide-y divide-line overflow-y-auto scrollbar-thin">
                {items.map((i) => (
                  <motion.li layout key={i.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-3 px-5 py-3">
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl text-[10px] font-semibold", i.status === "done" ? "bg-success-soft text-success-ink" : i.status === "failed" ? "bg-danger-soft text-danger-ink" : "bg-surface-muted text-muted")}>
                      {i.status === "done" ? <CheckCircle2 className="size-4" /> : kindOf(i.file.name).slice(0, 4).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{i.file.webkitRelativePath || i.file.name}</p>
                      {i.status === "uploading" ? (
                        <Progress value={i.loaded / i.file.size} className="mt-1.5" />
                      ) : (
                        <p className={cn("text-xs", i.status === "failed" ? "text-danger-ink" : "text-subtle")}>{i.error ?? `${kindOf(i.file.name)} · ${formatBytes(i.file.size)}${i.status === "done" ? " · uploaded" : ""}`}</p>
                      )}
                    </div>
                    {i.status === "failed" && <button type="button" onClick={() => update(i.key, { status: "waiting" })} className="rounded-lg p-1.5 text-muted hover:text-foreground" aria-label="Retry"><RotateCcw className="size-4" /></button>}
                    {!busy && <button type="button" onClick={() => setItems((cur) => cur.filter((c) => c.key !== i.key))} className="rounded-lg p-1.5 text-subtle hover:text-danger-ink" aria-label={`Remove ${i.file.name}`}><X className="size-4" /></button>}
                  </motion.li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="card p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-accent" /> Ready-made datasets</h2>
          <p className="mt-1 text-xs text-muted">Always the latest snapshot, downloaded by the server. OpenStreetMap data, ODbL.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {presets.map((p) => {
              const on = picked.includes(p.key);
              return (
                <button key={p.key} type="button" onClick={() => setPicked((x) => (on ? x.filter((k) => k !== p.key) : [...x, p.key]))} aria-pressed={on} className={cn("rounded-xl border p-3 text-left transition-all", on ? "border-primary bg-primary-soft shadow-xs" : "border-line hover:border-line-strong")}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{p.label}</span>
                    {on ? <CheckCircle2 className="size-4 text-primary" /> : <Plus className="size-4 text-subtle" />}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-xs text-muted">{p.description}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-5">
            <Field label={<span className="inline-flex items-center gap-1.5"><Link2 className="size-3.5" /> Or paste links (one per line)</span>} hint="Direct links to files (CSV, GeoJSON, ZIP…) or an Overpass API query URL.">
              {(id) => <Textarea id={id} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://example.gov.ph/hospitals.csv" className="min-h-20 font-mono text-xs" />}
            </Field>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        <div className="card space-y-5 p-5 xl:sticky xl:top-20">
          <h2 className="text-sm font-semibold">Where the data comes from</h2>
          <Field label="Data source">
            {(id) => (
              <Select id={id} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="new">+ A new source…</option>
              </Select>
            )}
          </Field>
          {sourceId === "new" && (
            <div className="space-y-4 rounded-xl bg-surface-muted p-4">
              <Field label="Name">{(id) => <Input id={id} value={newSource.name} onChange={(e) => setNewSource((s) => ({ ...s, name: e.target.value }))} placeholder="e.g. DOH Health Facility Registry" />}</Field>
              <Field label="Type">{(id) => <Select id={id} value={newSource.kind} onChange={(e) => setNewSource((s) => ({ ...s, kind: e.target.value as SourceKind }))}>{SOURCE_KINDS.filter((k) => k !== "manual").map((k) => <option key={k} value={k}>{SOURCE_KIND_LABELS[k]}</option>)}</Select>}</Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="License">{(id) => <Input id={id} value={newSource.license} onChange={(e) => setNewSource((s) => ({ ...s, license: e.target.value }))} placeholder="e.g. CC BY 4.0" />}</Field>
                <Field label="Attribution">{(id) => <Input id={id} value={newSource.attribution} onChange={(e) => setNewSource((s) => ({ ...s, attribution: e.target.value }))} />}</Field>
              </div>
            </div>
          )}
          <Field label="Label (optional)" hint="Shown in the import history and the source's versions.">{(id) => <Input id={id} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. November 2026 update" />}</Field>
          <div className="rounded-xl border border-line p-4">
            <Checkbox checked={snapshot} onChange={(e) => setSnapshot(e.target.checked)} label={<span className="font-medium">This is the source&apos;s complete data</span>} />
            <p className="mt-1.5 pl-6.5 text-xs leading-relaxed text-muted">Records from this source that aren&apos;t in these files will be flagged as possibly removed (never deleted), so you can review them.</p>
          </div>
          <ul className="space-y-1.5 text-xs text-muted">
            <li>• Re-importing is safe: existing records are matched and only changes are applied.</li>
            <li>• Fields staff corrected are kept unless Settings → Imports says otherwise.</li>
            <li>• Rejected rows are listed in a downloadable report.</li>
          </ul>
          <Button size="lg" className="w-full" disabled={!ready} loading={busy} onClick={start}>
            {busy ? "Uploading…" : `Import ${items.length + linkList.length || ""} ${items.length + linkList.length === 1 ? "file" : "files"}`.replace("  ", " ")}
          </Button>
          {busy && <Button variant="ghost" className="w-full" onClick={() => { abort.current?.abort(); setBusy(false); }}><Trash2 /> Cancel upload</Button>}
        </div>
      </div>
    </div>
  );
}
