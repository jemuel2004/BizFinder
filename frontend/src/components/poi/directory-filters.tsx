"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { BadgeCheck, Check, X } from "lucide-react";
import type { AreaStat, Category } from "@bizfinder/shared/types";
import { formatCompact } from "@bizfinder/shared/format";
import { Select } from "@/components/ui/form";
import { getJson } from "@/lib/client";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";

/** Reads and writes the directory's filters in the URL, so every view is shareable. */
export function useFilterParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (changes: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!keepPage) next.delete("page");
    start(() => router.push(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false }));
  };
  return { params, set, pending };
}

const HAS = [
  { key: "phone", label: "Phone number" },
  { key: "website", label: "Website" },
  { key: "hours", label: "Opening hours" },
  { key: "address", label: "Street address" },
];

export function DirectoryFilters({ categories, regions }: { categories: Category[]; regions: { code: string; name: string; shortName: string | null; count: number }[] }) {
  const { params, set } = useFilterParams();
  const cat = Number(params.get("cat") ?? 0) || null;
  const sub = Number(params.get("sub") ?? 0) || null;
  const region = params.get("region");
  const province = params.get("province");
  const city = params.get("city");
  const has = (params.get("has") ?? "").split(",").filter(Boolean);
  const verified = params.get("verified") === "1";
  const selected = categories.find((c) => c.id === cat) ?? (sub ? categories.find((c) => c.subcategories.some((s) => s.id === sub)) : undefined);
  const [provinces, setProvinces] = useState<AreaStat[]>([]);
  const [cities, setCities] = useState<AreaStat[]>([]);

  useEffect(() => {
    if (!region) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing dependent options
      setProvinces([]);
      return;
    }
    getJson<{ items: AreaStat[] }>(`/api/areas?level=province&parent=${region}`).then((r) => setProvinces(r.items.sort((a, b) => a.name.localeCompare(b.name)))).catch(() => {});
  }, [region]);
  useEffect(() => {
    if (!province) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing dependent options
      setCities([]);
      return;
    }
    getJson<{ items: AreaStat[] }>(`/api/areas?level=city&parent=${province}`).then((r) => setCities(r.items.sort((a, b) => a.name.localeCompare(b.name)))).catch(() => {});
  }, [province]);

  const toggleHas = (k: string) => set({ has: (has.includes(k) ? has.filter((h) => h !== k) : [...has, k]).join(",") || null });

  return (
    <div className="space-y-8">
      <section>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-subtle">Category</h3>
        <ul className="space-y-0.5">
          <li>
            <button type="button" onClick={() => set({ cat: null, sub: null })} aria-pressed={!selected} className={cn("flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors pointer-coarse:py-2.5", !selected ? "bg-primary-soft font-medium text-primary-ink" : "text-muted hover:bg-surface-muted hover:text-foreground")}>
              All categories
            </button>
          </li>
          {categories.filter((c) => c.count > 0 || selected?.id === c.id).map((c) => {
            const active = selected?.id === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => set({ cat: active ? null : String(c.id), sub: null })}
                  aria-pressed={active}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors pointer-coarse:py-2", active ? "bg-primary-soft font-medium text-primary-ink" : "text-muted hover:bg-surface-muted hover:text-foreground")}
                >
                  <CategoryIcon category={c} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="num text-xs text-subtle">{formatCompact(c.count)}</span>
                </button>
                {active && c.subcategories.length > 1 && (
                  <ul className="my-1.5 ml-[22px] space-y-0.5 border-l border-line pl-3">
                    {c.subcategories.filter((s) => s.count > 0).map((s) => (
                      <li key={s.id}>
                        <button type="button" onClick={() => set({ sub: sub === s.id ? null : String(s.id), cat: String(c.id) })} aria-pressed={sub === s.id} className={cn("flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors pointer-coarse:py-2.5", sub === s.id ? "font-medium text-primary" : "text-muted hover:text-foreground")}>
                          <span className="truncate">{s.name}</span>
                          <span className="num text-xs text-subtle">{formatCompact(s.count)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-2.5">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-subtle">Location</h3>
        <Select aria-label="Region" value={region ?? ""} onChange={(e) => set({ region: e.target.value || null, province: null, city: null })}>
          <option value="">All regions</option>
          {regions.map((r) => <option key={r.code} value={r.code}>{r.shortName && r.shortName !== r.name ? `${r.name} (${r.shortName})` : r.name}</option>)}
        </Select>
        {region && (
          <Select aria-label="Province" value={province ?? ""} onChange={(e) => set({ province: e.target.value || null, city: null })}>
            <option value="">All provinces</option>
            {provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          </Select>
        )}
        {province && (
          <Select aria-label="City or municipality" value={city ?? ""} onChange={(e) => set({ city: e.target.value || null })}>
            <option value="">All cities and municipalities</option>
            {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
        )}
      </section>

      <section>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-subtle">Has</h3>
        <div className="space-y-1">
          {HAS.map((h) => (
            <button key={h.key} type="button" role="checkbox" aria-checked={has.includes(h.key)} onClick={() => toggleHas(h.key)} className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left text-sm text-muted hover:text-foreground pointer-coarse:py-2.5">
              <span className={cn("grid size-[18px] place-items-center rounded-md border transition-colors", has.includes(h.key) ? "border-primary bg-primary text-primary-foreground" : "border-line-strong")}>
                {has.includes(h.key) && <Check className="size-3" strokeWidth={3} />}
              </span>
              {h.label}
            </button>
          ))}
          <button type="button" role="checkbox" aria-checked={!!verified} onClick={() => set({ verified: verified ? null : "1" })} className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left text-sm text-muted hover:text-foreground pointer-coarse:py-2.5">
            <span className={cn("grid size-[18px] place-items-center rounded-md border transition-colors", verified ? "border-primary bg-primary text-primary-foreground" : "border-line-strong")}>
              {verified && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className="inline-flex items-center gap-1.5">Verified only <BadgeCheck className="size-3.5 text-primary" /></span>
          </button>
        </div>
      </section>
    </div>
  );
}

/** Removable chips for the filters in effect. */
export function ActiveFilters({ labels }: { labels: { key: string; label: string }[] }) {
  const { set } = useFilterParams();
  if (!labels.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {labels.map((l) => (
        <button key={l.key + l.label} type="button" onClick={() => set(l.key === "location" ? { region: null, province: null, city: null } : l.key === "category" ? { cat: null, sub: null } : { [l.key]: null })} title="Remove this filter" className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface pl-3 pr-2 text-xs font-medium text-foreground transition-colors hover:border-danger/40 hover:text-danger-ink pointer-coarse:h-9 pointer-coarse:pl-3.5 pointer-coarse:pr-2.5">
          {l.label}
          <X className="size-3.5 text-subtle" aria-hidden />
          <span className="sr-only">(remove this filter)</span>
        </button>
      ))}
      <button type="button" onClick={() => set({ cat: null, sub: null, region: null, province: null, city: null, has: null, verified: null, q: null })} className="inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium text-muted hover:bg-surface-muted hover:text-foreground pointer-coarse:h-9">
        Clear all
      </button>
    </div>
  );
}
