"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatDecimal, formatNumber, formatPercent } from "@bizfinder/shared/format";
import type { AreaStat, Category } from "@bizfinder/shared/types";
import { BarList } from "@/components/charts/bar-list";
import { CoveragePill } from "@/components/insights/insights-explorer";
import { Segmented } from "@/components/ui/bits";
import { Select } from "@/components/ui/form";
import { getJson } from "@/lib/client";
import { AreaPicker, type PickedArea } from "./area-picker";

type Level = "region" | "province" | "city";
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

export function AnalyticsExplorer({ categories, regions }: { categories: Category[]; regions: { code: string; name: string }[] }) {
  const [level, setLevel] = useState<Level>("region");
  const [parent, setParent] = useState("");
  const [cat, setCat] = useState("");
  const [items, setItems] = useState<AreaStat[]>([]);
  const [compare, setCompare] = useState<(PickedArea | null)[]>([null, null]);
  const [cmp, setCmp] = useState<{ areas: { code: string; name: string; total: number; byCategory: Record<string, number> }[]; categories: { id: number; short: string }[] } | null>(null);
  const [asTable, setAsTable] = useState(false);

  useEffect(() => {
    getJson<{ items: AreaStat[] }>(`/api/admin/analytics/distribution?level=${level}${parent && level !== "region" ? `&parent=${parent}` : ""}${cat ? `&cat=${cat}` : ""}`).then((r) => setItems(r.items)).catch(() => {});
  }, [level, parent, cat]);
  const picked = compare.filter(Boolean) as PickedArea[];
  useEffect(() => {
    if (picked.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- comparison needs two areas
      setCmp(null);
      return;
    }
    getJson<typeof cmp>(`/api/admin/analytics/compare?areas=${picked.map((p) => p.code).join(",")}`).then(setCmp).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked.map((p) => p.code).join(",")]);

  const chartData = cmp ? cmp.categories.map((c) => ({ name: c.short, ...Object.fromEntries(cmp.areas.map((a) => [a.code, a.byCategory[c.id] ?? 0])) })).filter((row) => cmp.areas.some((a) => Number((row as Record<string, unknown>)[a.code]) > 0)) : [];

  return (
    <div className="space-y-6">
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-sm font-semibold">Distribution by area</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented<Level> size="sm" value={level} onChange={(l) => { setLevel(l); if (l === "region") setParent(""); }} options={[{ value: "region", label: "Regions" }, { value: "province", label: "Provinces" }, { value: "city", label: "Cities & towns" }]} />
            {level !== "region" && (
              <Select aria-label="Within region" value={parent} onChange={(e) => setParent(e.target.value)} className="h-8 w-52 text-[13px]">
                <option value="">All regions</option>
                {regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
              </Select>
            )}
            <Select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)} className="h-8 w-48 text-[13px]">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid lg:grid-cols-[1fr_380px]">
          <div className="max-h-[540px] overflow-auto scrollbar-thin">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="sticky top-0 bg-surface"><tr className="border-b border-line text-left text-xs text-subtle"><th className="px-5 py-2.5 font-medium">#</th><th className="px-2 py-2.5 font-medium">Area</th><th className="px-2 py-2.5 text-right font-medium">Records</th><th className="px-2 py-2.5 text-right font-medium">Share</th><th className="px-2 py-2.5 text-right font-medium">Per 100 km²</th><th className="px-5 py-2.5 text-right font-medium">Coverage</th></tr></thead>
              <tbody>
                {items.map((a, i) => (
                  <tr key={a.code} className="border-b border-line/60 last:border-0">
                    <td className="num px-5 py-2 text-subtle">{i + 1}</td>
                    <td className="px-2 py-2">{a.name}{a.parentName && <span className="block text-xs text-subtle">{a.parentName}</span>}</td>
                    <td className="num px-2 py-2 text-right">{formatNumber(a.count)}</td>
                    <td className="num px-2 py-2 text-right text-muted">{formatPercent(a.share)}</td>
                    <td className="num px-2 py-2 text-right text-muted">{formatDecimal(a.density, 1)}</td>
                    <td className="px-5 py-2 text-right"><CoveragePill level={a.coverage} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line p-5 lg:border-l lg:border-t-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-subtle">Top 12 by records</p>
            <BarList className="mt-4" items={items.slice(0, 12).map((a) => ({ key: a.code, label: a.name, value: a.count }))} />
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-sm font-semibold">Compare areas</h2>
            <p className="text-xs text-muted">Records per category in up to four areas of any level.</p>
          </div>
          <Segmented size="sm" value={asTable ? "table" : "chart"} onChange={(v) => setAsTable(v === "table")} options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: SERIES[i] }} />
              <div className="flex-1"><AreaPicker value={compare[i] ?? null} onChange={(a) => setCompare((c) => { const n = [...c]; n[i] = a; return n.length < 4 && i === n.length - 1 && a ? [...n, null] : n; })} placeholder={`Area ${i + 1}`} /></div>
            </div>
          ))}
        </div>
        {cmp && (
          <div className="border-t border-line p-4">
            {asTable ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="py-2 pr-3 font-medium">Category</th>{cmp.areas.map((a) => <th key={a.code} className="px-3 py-2 text-right font-medium">{a.name}</th>)}</tr></thead>
                  <tbody>{chartData.map((row) => <tr key={row.name} className="border-b border-line/60"><td className="py-2 pr-3">{row.name}</td>{cmp.areas.map((a) => <td key={a.code} className="num px-3 py-2 text-right">{formatNumber(Number((row as Record<string, unknown>)[a.code]))}</td>)}</tr>)}</tbody>
                </table>
              </div>
            ) : (
              <div className="h-[340px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -8 }} barGap={2}>
                    <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                    <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--chart-ink-2)", fontSize: 11 }} interval={0} angle={-30} textAnchor="end" height={60} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--chart-ink-2)", fontSize: 11 }} tickFormatter={(v: number) => formatCompact(v)} />
                    <Tooltip cursor={{ fill: "var(--surface-muted)" }} contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, fontSize: 12 }} formatter={(v) => formatNumber(Number(v))} />
                    <Legend wrapperStyle={{ fontSize: 12, color: "var(--chart-ink-2)" }} />
                    {cmp.areas.map((a, i) => <Bar key={a.code} dataKey={a.code} name={a.name} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={22} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
