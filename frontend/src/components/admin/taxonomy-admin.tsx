"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { formatNumber } from "@bizfinder/shared/format";
import type { Category, Subcategory } from "@bizfinder/shared/types";
import { CATEGORY_ICONS, CategoryIcon } from "@/components/poi/category-icon";
import { Badge } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { act, send } from "@/lib/client";
import { cn } from "@/lib/utils";

type Rule = { id: number; tagKey: string; tagValue: string; subcategoryId: number | null; action: "include" | "exclude" };
type Cat = Omit<Category, "subcategories"> & { subcategories: (Subcategory & { synonyms: string[]; isActive: boolean })[] };

export function TaxonomyAdmin({ categories, rules, canEdit }: { categories: Cat[]; rules: Rule[]; canEdit: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState(categories[0]?.id ?? 0);
  const [catDialog, setCatDialog] = useState<Cat | "new" | null>(null);
  const [rule, setRule] = useState({ tagKey: "amenity", tagValue: "", target: "" });
  const cat = categories.find((c) => c.id === sel);
  const subIds = new Set(cat?.subcategories.map((s) => s.id));
  const catRules = rules.filter((r) => r.subcategoryId && subIds.has(r.subcategoryId));
  const excludes = rules.filter((r) => r.action === "exclude");
  const refresh = () => router.refresh();

  const saveSub = (s: Cat["subcategories"][number], patch: Partial<{ name: string; synonyms: string[]; isActive: boolean }>) =>
    act(() => send(`/api/admin/subcategories/${s.id}`, "PATCH", { categoryId: s.categoryId, name: patch.name ?? s.name, synonyms: patch.synonyms ?? s.synonyms, sortOrder: s.sortOrder ?? 100, isActive: patch.isActive ?? s.isActive }), { success: "Saved" }).then(refresh);
  const addRule = async () => {
    const body = { tagKey: rule.tagKey.trim(), tagValue: rule.tagValue.trim() || "*", subcategoryId: rule.target === "exclude" ? null : Number(rule.target), action: rule.target === "exclude" ? "exclude" : "include" };
    if (await act(() => send("/api/admin/rules", "POST", body), { success: "Rule saved" })) {
      setRule({ ...rule, tagValue: "" });
      refresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{categories.length} categories · {categories.reduce((s, c) => s + c.subcategories.length, 0)} subcategories · {rules.length} rules</p>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => act(() => send("/api/admin/taxonomy/reclassify", "POST"), { success: "Reclassifying in the background" })}><RefreshCw /> Reclassify imported records</Button>
            <Button onClick={() => setCatDialog("new")}><Plus /> Add category</Button>
          </div>
        )}
      </div>
      <div className="grid gap-6 xl:grid-cols-[300px_1fr]">
        <ul className="card max-h-[70dvh] overflow-y-auto p-2 scrollbar-thin">
          {categories.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setSel(c.id)} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors", sel === c.id ? "bg-primary-soft" : "hover:bg-surface-muted", !c.isActive && "opacity-50")}>
                <CategoryIcon category={c} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                <span className="num text-xs text-subtle">{formatNumber(c.count)}</span>
              </button>
            </li>
          ))}
        </ul>
        {cat && (
          <div className="space-y-6">
            <div className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CategoryIcon category={cat} size="lg" />
                  <div>
                    <h2 className="font-semibold">{cat.name} {!cat.isActive && <Badge>Hidden</Badge>}</h2>
                    <p className="text-sm text-muted">{cat.description}</p>
                  </div>
                </div>
                {canEdit && <Button variant="secondary" size="sm" onClick={() => setCatDialog(cat)}>Edit category</Button>}
              </div>
              <table className="mt-5 w-full text-sm">
                <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="py-2 font-medium">Subcategory</th><th className="px-2 py-2 font-medium">Search synonyms</th><th className="px-2 py-2 text-right font-medium">Records</th><th className="py-2 text-right font-medium">Shown</th></tr></thead>
                <tbody>
                  {cat.subcategories.map((s) => <SubRow key={s.id} s={s} canEdit={canEdit} onSave={saveSub} />)}
                </tbody>
              </table>
              {canEdit && <AddSub categoryId={cat.id} onDone={refresh} />}
            </div>
            <div className="card p-5">
              <h3 className="text-sm font-semibold">Classification rules</h3>
              <p className="mt-0.5 text-xs text-muted">OpenStreetMap-style tags (and text categories) that put imported records into {cat.name.toLowerCase()}. Exact values win over “*”.</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {catRules.map((r) => (
                  <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-muted px-2.5 py-1 font-mono text-xs">
                    {r.tagKey}={r.tagValue} <span className="font-sans text-subtle">→ {cat.subcategories.find((s) => s.id === r.subcategoryId)?.name}</span>
                    {canEdit && <button type="button" aria-label="Delete rule" onClick={() => act(() => send(`/api/admin/rules/${r.id}`, "DELETE")).then(refresh)} className="-my-1 -mr-1.5 grid size-7 shrink-0 place-items-center rounded-full text-subtle hover:bg-danger-soft hover:text-danger-ink pointer-coarse:size-9"><Trash2 className="size-3.5" /></button>}
                  </span>
                ))}
              </div>
              {canEdit && (
                <div className="mt-5 grid gap-2 sm:grid-cols-[1fr_1fr_1.3fr_auto]">
                  <Input value={rule.tagKey} onChange={(e) => setRule({ ...rule, tagKey: e.target.value })} placeholder="Key (amenity)" className="font-mono text-xs" aria-label="Tag key" />
                  <Input value={rule.tagValue} onChange={(e) => setRule({ ...rule, tagValue: e.target.value })} placeholder="Value or *" className="font-mono text-xs" aria-label="Tag value" />
                  <Select value={rule.target} onChange={(e) => setRule({ ...rule, target: e.target.value })} aria-label="Maps to">
                    <option value="">Maps to…</option>
                    {cat.subcategories.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    <option value="exclude">Not a place (exclude)</option>
                  </Select>
                  <Button onClick={addRule} disabled={!rule.tagKey || !rule.target}><Plus /> Add</Button>
                </div>
              )}
            </div>
            <div className="card p-5">
              <h3 className="text-sm font-semibold">Excluded tags</h3>
              <p className="mt-0.5 text-xs text-muted">Infrastructure that isn&apos;t a place people look for; matching rows are rejected during imports.</p>
              <p className="mt-3 font-mono text-xs leading-relaxed text-muted">{excludes.map((r) => `${r.tagKey}=${r.tagValue}`).join("  ·  ")}</p>
            </div>
          </div>
        )}
      </div>
      {catDialog && <CategoryDialog cat={catDialog === "new" ? null : catDialog} onClose={() => setCatDialog(null)} onSaved={() => { setCatDialog(null); refresh(); }} />}
    </div>
  );
}

function SubRow({ s, canEdit, onSave }: { s: Cat["subcategories"][number]; canEdit: boolean; onSave: (s: Cat["subcategories"][number], p: Partial<{ name: string; synonyms: string[]; isActive: boolean }>) => void }) {
  const [name, setName] = useState(s.name);
  const [syn, setSyn] = useState(s.synonyms.join(", "));
  const dirty = name !== s.name || syn !== s.synonyms.join(", ");
  return (
    <tr className="border-b border-line/60 last:border-0">
      <td className="py-2 pr-2">{canEdit ? <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Subcategory name" className="h-8 text-[13px] pointer-coarse:h-10" /> : name}</td>
      <td className="px-2 py-2">
        <div className="flex gap-1.5">
          {canEdit ? <Input value={syn} onChange={(e) => setSyn(e.target.value)} aria-label={`Other names for ${s.name}`} className="h-8 text-xs pointer-coarse:h-10" placeholder="comma, separated" /> : <span className="text-xs text-muted">{syn}</span>}
          {dirty && <Button size="icon-sm" onClick={() => onSave(s, { name, synonyms: syn.split(",").map((x) => x.trim()).filter(Boolean) })} aria-label="Save"><Save /></Button>}
        </div>
      </td>
      <td className="num px-2 py-2 text-right text-muted">{formatNumber(s.count)}</td>
      <td className="p-0 text-right"><label className="flex min-h-10 cursor-pointer items-center justify-end pl-3"><input type="checkbox" checked={s.isActive} disabled={!canEdit} onChange={(e) => onSave(s, { isActive: e.target.checked })} className="accent-[var(--primary)]" aria-label={`Show ${s.name}`} /></label></td>
    </tr>
  );
}

function AddSub({ categoryId, onDone }: { categoryId: number; onDone: () => void }) {
  const [name, setName] = useState("");
  return (
    <div className="mt-4 flex gap-2">
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New subcategory" className="h-9" />
      <Button size="sm" variant="secondary" disabled={name.trim().length < 2} onClick={async () => { if (await act(() => send("/api/admin/subcategories", "POST", { categoryId, name, synonyms: [] }), { success: "Subcategory added" })) { setName(""); onDone(); } }}><Plus /> Add</Button>
    </div>
  );
}

function CategoryDialog({ cat, onClose, onSaved }: { cat: Cat | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: cat?.name ?? "", short: cat?.short ?? "", description: cat?.description ?? "", color: cat?.color ?? "#2349D6", icon: cat?.icon ?? "map-pin", sortOrder: cat?.sortOrder ?? 200, isActive: cat?.isActive ?? true });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await act(() => send(cat ? `/api/admin/categories/${cat.id}` : "/api/admin/categories", cat ? "PATCH" : "POST", f), { success: "Category saved" });
    setBusy(false);
    if (ok) onSaved();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={cat ? `Edit ${cat.name}` : "Add a category"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        <Field label="Short name" hint="Map chips and charts">{(id) => <Input id={id} value={f.short} onChange={(e) => setF({ ...f, short: e.target.value })} />}</Field>
        <Field label="Description" className="sm:col-span-2">{(id) => <Input id={id} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
        <Field label="Map color">{(id) => <div className="flex gap-2"><input id={id} type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value.toUpperCase() })} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="font-mono" /></div>}</Field>
        <Field label="Icon">{(id) => <Select id={id} value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })}>{Object.keys(CATEGORY_ICONS).map((k) => <option key={k} value={k}>{k}</option>)}</Select>}</Field>
        <Field label="Order">{(id) => <Input id={id} type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} />}</Field>
        <div className="flex items-end pb-2"><Checkbox checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} label="Shown to visitors" /></div>
        <div className="flex items-center gap-3 sm:col-span-2"><CategoryIcon category={{ icon: f.icon, color: f.color }} /> <span className="text-sm text-muted">Preview</span></div>
      </div>
    </Dialog>
  );
}
