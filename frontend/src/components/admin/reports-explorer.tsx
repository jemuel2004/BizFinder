"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { formatDate, formatDateTime, formatNumber } from "@bizfinder/shared/format";
import type { Category, ReportTable } from "@bizfinder/shared/types";
import { BarList } from "@/components/charts/bar-list";
import { PrintButton, PrintDocument } from "@/components/print/print-document";
import { buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { getJson, toQuery } from "@/lib/client";
import { cn } from "@/lib/utils";
import { AreaPicker, type PickedArea } from "./area-picker";

export function ReportsExplorer({ types, categories, canExport }: { types: { key: string; title: string }[]; categories: Category[]; canExport: boolean }) {
  const [type, setType] = useState(types[0]?.key ?? "category-distribution");
  const [area, setArea] = useState<PickedArea | null>(null);
  const [cat, setCat] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(25);
  const [table, setTable] = useState<ReportTable | null>(null);
  const [loading, setLoading] = useState(false);
  const query = useMemo(() => toQuery({ area: area?.code, cat: cat || null, from: from || null, to: to || null, limit }), [area, cat, from, to, limit]);

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show the refetch state
    setLoading(true);
    getJson<ReportTable>(`/api/admin/reports/${type}${query}`).then((t) => live && setTable(t)).catch(() => {}).finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [type, query]);

  const chart = table?.chart;
  const catName = categories.find((c) => String(c.id) === cat)?.name;
  const period = from || to ? `${from ? formatDate(from) : "the beginning"} to ${to ? formatDate(to) : "today"}` : "Any time";
  const cell = (c: ReportTable["columns"][number], v: string | number | null | undefined) =>
    v === null || v === undefined ? "—" : c.percent ? `${v}%` : typeof v === "number" ? formatNumber(v) : String(v);
  const download = (format: string) => `/api/admin/reports/${type}${query}${query ? "&" : "?"}format=${format}`;
  return (
    <div className="space-y-5">
      {/* Filters: one row above the report they scope */}
      <div className="card grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_0.8fr_0.8fr_0.6fr]">
        <Field label="Report">{(id) => <Select id={id} value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}</Select>}</Field>
        <div className="space-y-1.5"><span className="text-[13px] font-medium">Area</span><AreaPicker value={area} onChange={setArea} placeholder="Whole country" /></div>
        <Field label="Category">{(id) => <Select id={id} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
        <Field label="Added from">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label="Added until">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        <Field label="Top">{(id) => <Input id={id} type="number" min={5} max={200} value={limit} onChange={(e) => setLimit(Number(e.target.value) || 25)} />}</Field>
      </div>

      {table && (
        <PrintDocument
          kind="Statistical report"
          title={table.title}
          subtitle={table.description}
          details={[
            { label: "Area", value: area?.name ?? "Whole country" },
            { label: "Category", value: catName ?? "All categories" },
            { label: "Records added", value: period },
            { label: "Rows", value: formatNumber(table.rows.length) },
          ]}
          signatures
          footnote={<p>Generated {formatDateTime(table.generatedAt)} from the BizFinder database.</p>}
        >
          {chart && table.rows.length > 0 && (
            <>
              <h2 className="print-h2">At a glance{table.rows.length > 12 ? " (top 12)" : ""}</h2>
              <table className="print-table">
                <tbody>
                  {(() => {
                    const top = table.rows.slice(0, 12);
                    const max = Math.max(1, ...top.map((r) => Number(r[chart.valueKey] ?? 0)));
                    return top.map((r, i) => {
                      const v = Number(r[chart.valueKey] ?? 0);
                      const color = (chart.colorKey && String(r[chart.colorKey] ?? "")) || "#2370cd";
                      return (
                        <tr key={i}>
                          <td style={{ width: "38%" }}>{String(r[chart.labelKey] ?? "")}</td>
                          <td><div className="print-bar"><i style={{ width: `${(v / max) * 100}%`, background: color }} /></div></td>
                          <td className="n" style={{ width: "16%" }}>{formatNumber(v)}</td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </>
          )}
          <h2 className="print-h2">Data</h2>
          <table className="print-table">
            <thead><tr>{table.columns.map((c) => <th key={c.key} className={c.numeric || c.percent ? "n" : undefined}>{c.label}</th>)}</tr></thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>{table.columns.map((c) => <td key={c.key} className={c.numeric || c.percent ? "n" : undefined}>{cell(c, r[c.key])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </PrintDocument>
      )}
      {table && (
        <div className={cn("card overflow-hidden transition-opacity", loading && "opacity-60")}>
          <div className="flex flex-col gap-3 border-b border-line px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{table.title}</h2>
              <p className="mt-1 max-w-3xl text-sm text-muted">{table.description}</p>
              <p className="mt-1 text-xs text-subtle">Generated {formatDateTime(table.generatedAt)} · {formatNumber(table.rows.length)} rows</p>
            </div>
            <div className="no-print flex flex-wrap gap-2">
              {canExport && <a href={download("csv")} className={buttonClass("secondary", "sm")}><Download /> CSV</a>}
              {canExport && <a href={download("xlsx")} className={buttonClass("secondary", "sm")}><Download /> Excel</a>}
              <PrintButton size="sm" variant="ghost" />
            </div>
          </div>
          {chart && table.rows.length > 0 && (
            <div className="border-b border-line p-6">
              <BarList items={table.rows.slice(0, 15).map((r, i) => ({ key: String(r[chart.labelKey] ?? i), label: String(r[chart.labelKey] ?? ""), value: Number(r[chart.valueKey] ?? 0), dot: chart.colorKey ? String(r[chart.colorKey] ?? "") || undefined : undefined }))} />
            </div>
          )}
          <div className="max-h-[560px] overflow-auto scrollbar-thin">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 bg-surface"><tr className="border-b border-line text-left text-xs text-subtle">{table.columns.map((c) => <th key={c.key} className={cn("px-4 py-2.5 font-medium first:pl-6 last:pr-6", (c.numeric || c.percent) && "text-right")}>{c.label}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className="border-b border-line/60 last:border-0 hover:bg-surface-muted/50">
                    {table.columns.map((c) => <td key={c.key} className={cn("px-4 py-2 first:pl-6 last:pr-6", (c.numeric || c.percent) && "num text-right")}>{cell(c, r[c.key])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
