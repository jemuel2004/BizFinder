import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";
import { COVERAGE_CAVEAT } from "@bizfinder/shared/constants";
import { formatDate, formatDecimal, formatNumber, formatPercent } from "@bizfinder/shared/format";
import type { InsightsOverview } from "@bizfinder/shared/types";
import { BarList } from "@/components/charts/bar-list";
import { CoveragePill, InsightsExplorer } from "@/components/insights/insights-explorer";
import { StatTile } from "@/components/ui/bits";
import { ButtonLink } from "@/components/ui/button";
import { Reveal } from "@/components/ui/motion";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = { title: "Insights", description: "How mapped places are distributed across Philippine regions, provinces and towns." };

export default async function InsightsPage() {
  const [o, meta, coverage] = await Promise.all([
    api<InsightsOverview>("/api/insights/overview", { revalidate: 300 }),
    getMeta(),
    api<{ counts: Record<string, number> }>("/api/insights/coverage", { revalidate: 300 }).catch(() => null),
  ]);
  const t = o.totals;
  return (
    <div className="page py-8 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Insights</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Where places are mapped</h1>
          <p className="mt-2 max-w-2xl text-[15px] text-muted">The distribution of the directory&apos;s records across the country{o.lastUpdated ? `, as of ${formatDate(o.lastUpdated)}` : ""}.</p>
        </div>
        <ButtonLink href="/map?heat=1" variant="secondary">Open the density heatmap <ArrowRight /></ButtonLink>
      </div>

      <p className="mt-6 flex gap-3 rounded-2xl border border-line bg-surface p-4 text-[13px] leading-relaxed text-muted">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        {COVERAGE_CAVEAT}
      </p>

      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Places in the directory" value={t.pois} />
        <StatTile label="Cities & towns with records" value={`${formatNumber(t.citiesCovered)} of ${formatNumber(t.cities)}`} note={formatPercent(t.citiesCovered / Math.max(1, t.cities))} />
        <StatTile label="With opening hours" value={t.withHours} note={formatPercent(t.withHours / Math.max(1, t.pois))} />
        <StatTile label="With contact details" value={t.withContact} note={formatPercent(t.withContact / Math.max(1, t.pois))} />
      </div>

      <Reveal className="mt-8">
        <InsightsExplorer categories={meta?.categories ?? []} />
      </Reveal>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Reveal className="card p-6">
          <h2 className="text-sm font-semibold">Records by category</h2>
          <p className="mt-0.5 text-xs text-muted">Share of all records</p>
          <BarList className="mt-5" items={o.byCategory.filter((c) => c.count > 0).map((c) => ({ key: c.slug, label: c.name, value: c.count, dot: c.color, href: `/directory?cat=${c.categoryId}` }))} share />
        </Reveal>
        <div className="space-y-6">
          <Reveal className="card p-6" delay={0.05}>
            <h2 className="text-sm font-semibold">Records by region</h2>
            <p className="mt-0.5 text-xs text-muted">Number of records</p>
            <BarList className="mt-5" items={o.byRegion.map((r) => ({ key: r.code, label: r.name, value: r.count, href: `/areas/${r.code}` }))} limit={8} />
            <Link href="/areas" className="-mb-2 mt-2 inline-flex items-center gap-1.5 py-2 text-sm font-medium text-primary">All regions <ArrowRight className="size-4" /></Link>
          </Reveal>
          <Reveal className="card p-6" delay={0.1}>
            <h2 className="text-sm font-semibold">How complete the records are</h2>
            <p className="mt-0.5 text-xs text-muted">Records by completeness score</p>
            <BarList className="mt-5" items={o.completeness.map((b) => ({ key: b.bucket, label: `${b.bucket}%`, value: b.count }))} share />
          </Reveal>
        </div>
      </div>

      <Reveal className="card mt-8 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold">Where coverage is still thin</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">Cities and municipalities whose record density is well below the median town. These are places to map next, not places with fewer establishments.</p>
          </div>
          {coverage && (
            <div className="flex flex-wrap gap-2 text-xs">
              {(["none", "limited", "typical", "high"] as const).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5"><CoveragePill level={k} /> <span className="num text-muted">{formatNumber(coverage.counts[k] ?? 0)}</span></span>
              ))}
            </div>
          )}
        </div>
        {/* On phones the province and the density move under the name and the count, so the table fits the screen. */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm sm:min-w-[560px]">
            <thead>
              <tr className="border-b border-line text-left text-xs text-subtle">
                <th className="px-4 py-3 font-medium sm:px-6">City / municipality</th>
                <th className="hidden px-3 py-3 font-medium sm:table-cell">Province</th>
                <th className="px-3 py-3 text-right font-medium">Records</th>
                <th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Per 100 km²</th>
                <th className="px-4 py-3 text-right font-medium sm:px-6">Coverage</th>
              </tr>
            </thead>
            <tbody>
              {o.leastCovered.map((a) => (
                <tr key={a.code} className="border-b border-line/60 last:border-0 hover:bg-surface-muted/60">
                  <td className="px-4 py-2.5 sm:px-6">
                    <Link href={`/areas/${a.code}`} className="hover:text-primary pointer-coarse:-my-2 pointer-coarse:inline-block pointer-coarse:py-2">{a.name}</Link>
                    <span className="block text-xs text-muted sm:hidden">{a.parentName}</span>
                  </td>
                  <td className="hidden px-3 py-2.5 text-muted sm:table-cell">{a.parentName}</td>
                  <td className="num px-3 py-2.5 text-right">
                    {formatNumber(a.count)}
                    <span className="block text-xs text-muted sm:hidden">{formatDecimal(a.density, 1)}/100 km²</span>
                  </td>
                  <td className="num hidden px-3 py-2.5 text-right text-muted sm:table-cell">{formatDecimal(a.density, 1)}</td>
                  <td className="px-4 py-2.5 text-right sm:px-6"><CoveragePill level={a.coverage} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Reveal>
    </div>
  );
}
