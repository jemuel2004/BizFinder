"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useState } from "react";
import { formatNumber, formatPercent } from "@bizfinder/shared/format";
import { cn } from "@/lib/utils";

export type BarItem = { key: string; label: string; value: number; href?: string; hint?: string; dot?: string };

/**
 * Horizontal bars for one measure across categories (a single series, so no
 * legend; the title names it). Thin bars with a rounded data end and a square
 * base, value at the tip in text ink, hover/focus lift with a readout.
 */
export function BarList({ items, max, className, format = "number", share, limit, emptyLabel = "No data yet" }: {
  items: BarItem[]; max?: number; className?: string; /** How values are written (a name, so server pages can pass it). */ format?: "number" | "percent"; share?: boolean; limit?: number; emptyLabel?: string;
}) {
  const valueFormat = format === "percent" ? (n: number) => formatPercent(n) : formatNumber;
  const [hover, setHover] = useState<string | null>(null);
  const shown = limit ? items.slice(0, limit) : items;
  const top = max ?? Math.max(1, ...shown.map((i) => i.value));
  const total = items.reduce((s, i) => s + i.value, 0);
  if (!shown.length) return <p className="py-6 text-center text-sm text-muted">{emptyLabel}</p>;
  return (
    <ul className={cn("space-y-3", className)}>
      {shown.map((item, i) => {
        const w = Math.max(0.5, (item.value / top) * 100);
        const row = (
          <>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                {item.dot && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: item.dot }} />}
                <span className="truncate text-foreground">{item.label}</span>
              </span>
              <span className="num shrink-0 font-medium text-foreground">
                {valueFormat(item.value)}
                {share && total > 0 && <span className="ml-1.5 font-normal text-subtle">{formatPercent(item.value / total)}</span>}
              </span>
            </div>
            <div className="h-2 w-full rounded-r-[4px] bg-surface-sunken/70">
              <motion.div
                className={cn("h-full rounded-r-[4px] transition-[filter] duration-200", hover && hover !== item.key ? "bg-[var(--series-1)] opacity-55" : "bg-[var(--series-1)]")}
                initial={{ width: 0 }}
                whileInView={{ width: `${w}%` }}
                viewport={{ once: true }}
                transition={{ duration: 0.9, delay: Math.min(i, 10) * 0.04, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            {item.hint && <div className="mt-1 text-xs text-subtle">{item.hint}</div>}
          </>
        );
        const common = {
          onMouseEnter: () => setHover(item.key),
          onMouseLeave: () => setHover(null),
          onFocus: () => setHover(item.key),
          onBlur: () => setHover(null),
          title: `${item.label}: ${valueFormat(item.value)}`,
          // The padding (cancelled by the negative margin) gives each row a taller tap area without moving it.
          className: "-my-1 block rounded-lg py-1 outline-offset-2",
        };
        return <li key={item.key}>{item.href ? <Link href={item.href} {...common}>{row}</Link> : <div tabIndex={0} {...common}>{row}</div>}</li>;
      })}
    </ul>
  );
}
