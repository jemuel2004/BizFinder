"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Plus, Search } from "lucide-react";
import { ISSUES, POI_STATUS_LABELS, VERIFICATION_LABELS } from "@bizfinder/shared/constants";
import { formatNumber, formatRelative } from "@bizfinder/shared/format";
import type { Category, DataSource, Paged, PoiSummary } from "@bizfinder/shared/types";
import { CategoryIcon } from "@/components/poi/category-icon";
import { Badge, Pagination } from "@/components/ui/bits";
import { Button, ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { act, send } from "@/lib/client";
import { cn } from "@/lib/utils";

/** What the signed-in role may do with the listed records (see shared/permissions). */
export type PlacesAccess = { verify: boolean; edit: boolean; delete: boolean };

export function PlacesAdmin({ data, categories, sources, access }: { data: Paged<PoiSummary>; categories: Category[]; sources: DataSource[]; access: PlacesAccess }) {
  const canEdit = access.edit;
  // Selecting records is only offered when there is something the role can do with them.
  const canSelect = access.verify || access.edit || access.delete;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [sel, setSel] = useState<number[]>([]);
  const [recat, setRecat] = useState("");
  const setMany = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    start(() => router.push(`${pathname}?${next}`));
  };
  const set = (k: string, v: string | null) => setMany({ [k]: v });
  const bulk = async (action: string, extra: Record<string, unknown> = {}) => {
    if (action === "delete" && !confirm(`Delete ${sel.length} record(s) permanently? This can't be undone.`)) return;
    const r = await act(() => send<{ affected: number; skipped: number }>("/api/admin/pois/bulk", "POST", { ids: sel, action, ...extra }), {});
    if (r) {
      setSel([]);
      router.refresh();
      const { toast } = await import("sonner");
      toast.success(`${formatNumber(r.affected)} record(s) updated${r.skipped ? `, ${r.skipped} outside your scope` : ""}`);
    }
  };
  const allOnPage = data.items.length > 0 && data.items.every((p) => sel.includes(p.id));

  return (
    <div className="space-y-4">
      {/* The search above the filters (one row of five from 1024px); side by side only on wide screens (1536px). */}
      <div className="card flex flex-col gap-3 p-3 2xl:flex-row 2xl:items-center">
        <form role="search" onSubmit={(e) => { e.preventDefault(); set("q", q.trim() || null); }} className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-line px-3 focus-within:border-primary 2xl:flex-1">
          <Search className="size-4 shrink-0 text-subtle" />
          <input type="search" enterKeyHint="search" aria-label="Search places" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, street or area…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </form>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 2xl:flex [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
          <Select aria-label="Category" value={params.get("cat") ?? ""} onChange={(e) => set("cat", e.target.value || null)} className="h-10 2xl:w-44">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select aria-label="Status" value={params.get("status") ?? ""} onChange={(e) => set("status", e.target.value || null)} className="h-10 2xl:w-36">
            <option value="">Any status</option>
            {Object.entries(POI_STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <Select aria-label="Verification" value={params.get("verification") ?? ""} onChange={(e) => set("verification", e.target.value || null)} className="h-10 2xl:w-44">
            <option value="">Any verification</option>
            {Object.entries(VERIFICATION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <Select aria-label="Issue" value={params.get("issue") ?? (params.get("incomplete") ? "_incomplete" : "")} onChange={(e) => { const v = e.target.value; setMany(v === "_incomplete" ? { issue: null, incomplete: "1" } : { issue: v || null, incomplete: null }); }} className="h-10 2xl:w-48">
            <option value="">Any quality</option>
            <option value="_incomplete">Incomplete</option>
            {Object.entries(ISSUES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <Select aria-label="Source" value={params.get("source") ?? ""} onChange={(e) => set("source", e.target.value || null)} className="h-10 2xl:w-44">
            <option value="">All sources</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted"><span className="num font-semibold text-foreground">{formatNumber(data.total)}{data.totalCapped ? "+" : ""}</span> records {pending && <span className="text-xs text-subtle">· updating…</span>}</p>
        {canEdit && <ButtonLink href="/admin/places/new" size="sm"><Plus /> Add a place</ButtonLink>}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          {/* Phones show the place and its verification (the area goes under the name); the other columns from 640/768px.
              Each checkbox sits in a label that fills its cell, so the whole cell can be tapped. */}
          <table className={cn("w-full text-sm transition-opacity md:min-w-[880px]", pending && "opacity-60")}>
            <thead>
              <tr className="border-b border-line text-left text-xs text-subtle">
                {canSelect && <th className="w-10 p-0"><label className="flex min-h-11 cursor-pointer items-center px-4"><input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={() => setSel(allOnPage ? [] : data.items.map((p) => p.id))} className="accent-[var(--primary)]" /></label></th>}
                <th className={cn("py-3 font-medium", canSelect ? "px-2" : "px-4")}>Place</th>
                <th className="hidden px-3 py-3 font-medium md:table-cell">Area</th>
                <th className="px-3 py-3 font-medium">Verification</th>
                <th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Complete</th>
                <th className="hidden px-4 py-3 text-right font-medium md:table-cell">Updated</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className={cn("border-b border-line/60 last:border-0 hover:bg-surface-muted/60", sel.includes(p.id) && "bg-primary-soft/50")}>
                  {canSelect && <td className="p-0"><label className="flex min-h-14 cursor-pointer items-center px-4"><input type="checkbox" aria-label={`Select ${p.name}`} checked={sel.includes(p.id)} onChange={() => setSel((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))} className="accent-[var(--primary)]" /></label></td>}
                  <td className={cn("py-2.5", canSelect ? "px-2" : "px-4")}>
                    <Link href={`/admin/places/${p.id}`} className="flex items-center gap-3">
                      <CategoryIcon category={p.category} size="sm" />
                      <span className="min-w-0">
                        <span className="block max-w-[320px] truncate font-medium hover:text-primary">{p.name}</span>
                        <span className="block text-xs text-subtle">{p.subcategory?.name}</span>
                        <span className="block truncate text-xs text-muted md:hidden">{p.area || "—"}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden max-w-[220px] truncate px-3 py-2.5 text-muted md:table-cell">{p.area || "—"}</td>
                  <td className="px-3 py-2.5"><Badge tone={p.verification === "verified" ? "success" : p.verification === "unverified" ? "neutral" : "warning"}>{p.verification.replace("_", " ")}</Badge></td>
                  <td className="num hidden px-3 py-2.5 text-right sm:table-cell">{p.completeness}%</td>
                  <td className="hidden px-4 py-2.5 text-right text-xs text-muted md:table-cell">{formatRelative(p.updatedAt)}</td>
                </tr>
              ))}
              {!data.items.length && <tr><td colSpan={canSelect ? 6 : 5} className="px-6 py-12 text-center text-muted">No records match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <Pagination page={data.page} pages={data.pages} href={(n) => { const p = new URLSearchParams(params.toString()); p.set("page", String(n)); return `${pathname}?${p}`; }} />

      <AnimatePresence>
        {sel.length > 0 && (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} className="fixed inset-x-0 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-[min(96vw,980px)] flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3 shadow-lg">
            <span className="px-2 text-sm font-medium">{sel.length} selected</span>
            {access.verify && (
              <>
                <Button size="sm" variant="soft" onClick={() => bulk("verify")}>Verify</Button>
                <Button size="sm" variant="secondary" onClick={() => bulk("needs_review")}>Needs review</Button>
              </>
            )}
            {access.edit && (
              <>
                <Button size="sm" variant="secondary" onClick={() => bulk("hide")}>Hide</Button>
                <Button size="sm" variant="secondary" onClick={() => bulk("activate")}>List again</Button>
                <Button size="sm" variant="secondary" onClick={() => bulk("archive")}>Archive</Button>
                <div className="flex items-center gap-1.5">
                  <select aria-label="Move to category" value={recat} onChange={(e) => setRecat(e.target.value)} className="h-8 rounded-lg border border-line bg-surface px-2 text-xs">
                    <option value="">Move to…</option>
                    {categories.map((c) => <optgroup key={c.id} label={c.name}>{c.subcategories.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
                  </select>
                  <Button size="sm" variant="secondary" disabled={!recat} onClick={() => bulk("recategorize", { subcategoryId: Number(recat) })}>Move</Button>
                </div>
              </>
            )}
            {access.delete && <Button size="sm" variant="danger" onClick={() => bulk("delete")}>Delete</Button>}
            <button type="button" onClick={() => setSel([])} className="ml-auto px-2 text-xs text-muted hover:text-foreground">Clear</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
