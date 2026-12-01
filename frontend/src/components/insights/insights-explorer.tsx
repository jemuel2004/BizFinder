"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { AREA_LEVEL_LABELS } from "@bizfinder/shared/constants";
import { formatDecimal, formatNumber } from "@bizfinder/shared/format";
import type { AreaDetail, AreaStat, Category, CoverageLevel } from "@bizfinder/shared/types";
import { BarList } from "@/components/charts/bar-list";
import { LazyChoropleth } from "@/components/map/lazy";
import { Segmented, Skeleton } from "@/components/ui/bits";
import { ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { getJson } from "@/lib/client";
import { cn } from "@/lib/utils";

type Level = "region" | "province" | "city";

export const COVERAGE_STYLE: Record<CoverageLevel, { label: string; cls: string }> = {
  none: { label: "No records", cls: "bg-surface-sunken text-muted" },
  limited: { label: "Limited", cls: "bg-warning-soft text-warning-ink" },
  typical: { label: "Typical", cls: "bg-primary-soft text-primary-ink" },
  high: { label: "High", cls: "bg-success-soft text-success-ink" },
};

export function CoveragePill({ level }: { level: CoverageLevel }) {
  const s = COVERAGE_STYLE[level];
  return <span className={cn("inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium", s.cls)}>{s.label}</span>;
}

const display = (name: string) => name.replace(/^NCR /, "Metro Manila – ");

/**
 * Choropleth + ranked list for one administrative level and (optionally) one category.
 * Selecting an area (on the map or in the list) lights it up in place and shows its figures
 * beside the map; the full area page is one click away.
 */
export function InsightsExplorer({ categories }: { categories: Category[] }) {
  const [level, setLevel] = useState<Level>("province");
  const [cat, setCat] = useState<number | null>(null);
  const [items, setItems] = useState<AreaStat[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<AreaDetail | null>(null);

  useEffect(() => {
    let live = true;
    getJson<{ items: AreaStat[] }>(`/api/insights/distribution?level=${level}${cat ? `&cat=${cat}` : ""}`).then((r) => live && setItems(r.items)).catch(() => {});
    return () => {
      live = false;
    };
  }, [level, cat]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    getJson<AreaDetail>(`/api/areas/${selected}`).then((d) => live && setDetail(d)).catch(() => live && setDetail(null));
    return () => {
      live = false;
    };
  }, [selected]);

  const choose = (code: string | null) => {
    setDetail(null);
    setSelected((cur) => (code && cur === code ? null : code));
  };
  const changeLevel = (l: Level) => {
    setLevel(l);
    choose(null);
  };

  const top = (items ?? []).filter((i) => i.count > 0).slice(0, 10);
  const stat = selected ? items?.find((i) => i.code === selected) : undefined;
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold">Density of mapped places</h2>
          <p className="text-xs text-muted">Records per 100 km². <span className="pointer-coarse:hidden">Click</span><span className="hidden pointer-coarse:inline">Tap</span> an area to light it up and see its figures.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<Level> size="sm" value={level} onChange={changeLevel} options={[{ value: "region", label: "Regions" }, { value: "province", label: "Provinces" }, { value: "city", label: "Cities & towns" }]} />
          <div className="w-full sm:w-48">
            <Select aria-label="Category" value={cat ?? ""} onChange={(e) => setCat(Number(e.target.value) || null)} className="h-8 text-[13px] pointer-coarse:h-10">
              <option value="">All categories</option>
              {categories.filter((c) => c.count > 0).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        </div>
      </div>
      <div className={cn("grid transition-opacity lg:grid-cols-[1fr_360px]", !items && "opacity-60")}>
        <div className="p-4">
          <LazyChoropleth
            key={level}
            level={level}
            category={cat}
            densities={(items ?? []).map((i) => i.density ?? 0)}
            selected={selected}
            onSelect={(code) => choose(code)}
            // Only the map has a fixed height; the legend below it takes the room it needs (it wraps on phones).
            className="[&>div:first-child]:h-[320px] [&>div:first-child]:rounded-xl sm:[&>div:first-child]:h-[420px]"
          />
        </div>
        <div className="min-h-[300px] border-t border-line p-4 lg:border-l lg:border-t-0">
          <AnimatePresence mode="wait" initial={false}>
            {selected ? (
              <motion.div key={`area-${selected}`} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.22 }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">{AREA_LEVEL_LABELS[level]}</p>
                    <h3 className="mt-1 text-lg font-semibold leading-snug tracking-tight">{display(detail?.name ?? stat?.name ?? "…")}</h3>
                    {(detail?.parents.length || stat?.parentName) && (
                      <p className="text-xs text-muted">{detail ? detail.parents.map((p) => display(p.name)).reverse().join(", ") : stat?.parentName}</p>
                    )}
                  </div>
                  <button type="button" onClick={() => choose(null)} aria-label="Clear selection" className="-mr-1 grid size-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10">
                    <X className="size-4" />
                  </button>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-surface-muted p-3">
                    <dt className="text-xs text-muted">Places</dt>
                    <dd className="num mt-0.5 text-xl font-semibold">{formatNumber(detail?.count ?? stat?.count ?? 0)}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <dt className="text-xs text-muted">Per 100 km²</dt>
                    <dd className="num mt-0.5 text-xl font-semibold">{formatDecimal(detail?.density ?? stat?.density ?? null, 1)}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <dt className="text-xs text-muted">{detail?.rankInParent ? `Rank among ${formatNumber(detail.siblings ?? 0)}` : "Rank"}</dt>
                    <dd className="num mt-0.5 text-xl font-semibold">{detail?.rankInParent ? `#${detail.rankInParent}` : "—"}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-3">
                    <dt className="text-xs text-muted">Data coverage</dt>
                    <dd className="mt-1.5">{detail ? <CoveragePill level={detail.coverage} /> : stat ? <CoveragePill level={stat.coverage} /> : null}</dd>
                  </div>
                </dl>
                <h4 className="mt-5 text-xs font-semibold uppercase tracking-wider text-subtle">Top categories</h4>
                {detail ? (
                  <BarList className="mt-3" limit={5} share items={detail.categories.filter((c) => c.count > 0).map((c) => ({ key: c.slug, label: c.name, value: c.count, dot: c.color }))} />
                ) : (
                  <div className="mt-3 space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-7 w-full" />)}</div>
                )}
                <ButtonLink href={`/areas/${selected}`} variant="secondary" className="mt-5 w-full">
                  Open the full area page <ArrowRight />
                </ButtonLink>
              </motion.div>
            ) : (
              <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">Most records</h3>
                <ol className="mt-2">
                  {top.map((a, i) => (
                    <li key={a.code}>
                      <button type="button" onClick={() => choose(a.code)} className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm transition-colors hover:bg-surface-muted">
                        <span className="num w-5 shrink-0 text-subtle">{i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate group-hover:text-primary">{display(a.name)}</span>
                          {a.parentName && <span className="block truncate text-xs text-subtle">{a.parentName}</span>}
                        </span>
                        <span className="num shrink-0 font-medium">{formatNumber(a.count)}</span>
                        <span className="num w-12 shrink-0 text-right text-xs text-muted">{formatDecimal(a.density, 0)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
