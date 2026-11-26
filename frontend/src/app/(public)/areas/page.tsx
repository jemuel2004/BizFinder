import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { formatCompact, formatDecimal, formatPercent } from "@bizfinder/shared/format";
import type { AreaStat } from "@bizfinder/shared/types";
import { CoveragePill } from "@/components/insights/insights-explorer";
import { Stagger } from "@/components/ui/motion";
import { api } from "@/lib/api";

export const metadata: Metadata = { title: "Areas", description: "Browse places by region, province, city and municipality." };

const GROUPS: Record<string, string> = { luzon: "Luzon", visayas: "Visayas", mindanao: "Mindanao" };
const GROUP_OF = (code: string) => {
  const r = Number(code.slice(0, 2));
  if ([1, 2, 3, 4, 5, 13, 14, 17].includes(r)) return "luzon";
  if ([6, 7, 8, 18].includes(r)) return "visayas";
  return "mindanao";
};

export default async function AreasPage() {
  const { items } = await api<{ items: AreaStat[] }>("/api/areas?level=region", { revalidate: 300 });
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="page py-8 sm:py-10">
      <p className="eyebrow">Areas</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Browse by region</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">Every region, province, city, municipality and barangay, following the Philippine Standard Geographic Code.</p>
      {Object.entries(GROUPS).map(([key, label]) => {
        const regions = items.filter((r) => GROUP_OF(r.code) === key).sort((a, b) => a.code.localeCompare(b.code));
        return (
          <section key={key} className="mt-12">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-subtle">{label}</h2>
            <Stagger className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" step={0.04}>
              {regions.map((r) => (
                <Link key={r.code} href={`/areas/${r.code}`} className="card group block p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold tracking-tight group-hover:text-primary">{r.name}</h3>
                      <p className="mt-0.5 text-xs text-subtle">{formatDecimal(r.density, 0)} records per 100 km²</p>
                    </div>
                    <ArrowUpRight className="size-4 shrink-0 text-subtle transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </div>
                  <div className="mt-5 flex items-end justify-between gap-4">
                    <div>
                      <p className="text-2xl font-semibold tracking-tight">{formatCompact(r.count)}</p>
                      <p className="text-xs text-muted">{formatPercent(r.share)} of all places</p>
                    </div>
                    <CoveragePill level={r.coverage} />
                  </div>
                  <div className="mt-4 h-1.5 rounded-r-[4px] bg-surface-sunken/70">
                    <div className="h-full rounded-r-[4px] bg-[var(--series-1)]" style={{ width: `${(r.count / max) * 100}%` }} />
                  </div>
                </Link>
              ))}
            </Stagger>
          </section>
        );
      })}
    </div>
  );
}
