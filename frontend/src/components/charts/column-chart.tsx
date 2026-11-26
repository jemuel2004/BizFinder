"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatNumber } from "@bizfinder/shared/format";

/**
 * One measure over ordered categories (months, buckets). Single series: no
 * legend (the card title names it). Thin columns, rounded data end, square base,
 * hairline grid, a tooltip per column.
 */
export function ColumnChart({ data, height = 220, label = "Records" }: { data: { label: string; value: number }[]; height?: number; label?: string }) {
  if (!data.length) return <p className="grid place-items-center text-sm text-muted" style={{ height }}>No data for this period yet.</p>;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeWidth={1} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--chart-ink-2)", fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--chart-ink-2)", fontSize: 11 }} tickFormatter={(v: number) => (v >= 10_000 ? formatCompact(v) : formatNumber(v))} width={48} />
          <Tooltip
            cursor={{ fill: "var(--surface-muted)" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 shadow-md">
                  <p className="text-sm font-semibold">{formatNumber(Number(payload[0].value))}</p>
                  <p className="text-xs text-muted">{label} · {String(payload[0].payload.label)}</p>
                </div>
              ) : null
            }
          />
          <Bar dataKey="value" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive animationDuration={700} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
