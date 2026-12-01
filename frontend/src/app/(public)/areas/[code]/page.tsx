import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AREA_LEVEL_LABELS } from "@bizfinder/shared/constants";
import { formatDecimal, formatNumber } from "@bizfinder/shared/format";
import type { AreaDetail } from "@bizfinder/shared/types";
import { BarList } from "@/components/charts/bar-list";
import { AreaPrintSheet } from "@/components/insights/area-print-sheet";
import { CoveragePill } from "@/components/insights/insights-explorer";
import { LazyAreaMap } from "@/components/map/lazy";
import { PrintButton } from "@/components/print/print-document";
import { StatTile } from "@/components/ui/bits";
import { ButtonLink } from "@/components/ui/button";
import { Reveal } from "@/components/ui/motion";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

type Params = { params: Promise<{ code: string }> };
const getArea = (code: string) => api<AreaDetail>(`/api/areas/${encodeURIComponent(code)}`, { revalidate: 300 });
const display = (name: string) => name.replace(/^NCR /, "Metro Manila – ");

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const a = await getArea((await params).code).catch(() => null);
  return a ? { title: display(a.name), description: `${formatNumber(a.count)} places in ${display(a.name)}.` } : { title: "Area" };
}

export default async function AreaPage({ params }: Params) {
  const a = await getArea((await params).code);
  const meta = await getMeta();
  const filterKey = a.level === "barangay" ? null : a.level;
  return (
    <div className="page py-8 sm:py-10">
      {/* The links keep their look; the padding (cancelled by the negative margin) makes them easier to tap. */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
        <Link href="/areas" className="-my-2 py-2 hover:text-foreground">Areas</Link>
        {a.parents.map((p) => (
          <span key={p.code} className="inline-flex items-center gap-1.5"><span className="text-subtle">/</span><Link href={`/areas/${p.code}`} className="-my-2 py-2 hover:text-foreground">{display(p.name)}</Link></span>
        ))}
      </nav>
      <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">{a.kind ? a.kind.replace(/^\w/, (c) => c.toUpperCase()) : AREA_LEVEL_LABELS[a.level]}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{display(a.name)}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintButton label="Print profile" />
          {filterKey && <ButtonLink href={`/directory?${filterKey}=${a.code}`}>Browse its places <ArrowRight /></ButtonLink>}
        </div>
      </div>

      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Places" value={a.count} />
        <StatTile label="Per 100 km²" value={a.density !== null ? formatDecimal(a.density, 1) : "—"} note={a.areaKm2 ? `${formatNumber(Math.round(a.areaKm2))} km² of land` : undefined} />
        <StatTile label={a.rankInParent ? `Rank among ${formatNumber(a.siblings ?? 0)}` : "Rank"} value={a.rankInParent ? `#${a.rankInParent}` : "—"} note="by number of records" />
        <div className="card p-4">
          <span className="text-[13px] text-muted">Data coverage</span>
          <div className="mt-3"><CoveragePill level={a.coverage} /></div>
          <p className="mt-2 text-xs text-subtle">Compared with similar areas; it reflects mapping, not the number of establishments.</p>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        {a.bbox && (
          <Reveal className="card overflow-hidden">
            <LazyAreaMap code={a.code} level={a.level} bbox={a.bbox} categories={meta?.categories ?? []} className="h-[320px] sm:h-[440px]" />
          </Reveal>
        )}
        <Reveal className="card p-6" delay={0.05}>
          <h2 className="text-sm font-semibold">Places by category</h2>
          <p className="mt-0.5 text-xs text-muted">Number of records in {display(a.name)}</p>
          <BarList className="mt-5" items={a.categories.filter((c) => c.count > 0).map((c) => ({ key: c.slug, label: c.name, value: c.count, dot: c.color, href: filterKey ? `/directory?${filterKey}=${a.code}&cat=${c.categoryId}` : undefined }))} share />
        </Reveal>
      </div>

      {a.topSubcategories.length > 0 && (
        <Reveal className="mt-6 card p-6">
          <h2 className="text-sm font-semibold">Most common kinds of places</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {a.topSubcategories.map((s) => (
              <Link key={s.id} href={filterKey ? `/directory?${filterKey}=${a.code}&sub=${s.id}` : "#"} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[13px] transition-colors hover:border-primary hover:text-primary">
                {s.name} <span className="num text-xs text-subtle">{formatNumber(s.count)}</span>
              </Link>
            ))}
          </div>
        </Reveal>
      )}

      {a.children.length > 0 && a.childLevel && (
        <Reveal className="card mt-6 overflow-hidden">
          <h2 className="border-b border-line px-6 py-4 text-sm font-semibold">{a.childLevel === "city" ? "Cities and municipalities" : a.childLevel === "province" ? "Provinces and districts" : "Barangays"} <span className="font-normal text-subtle">({formatNumber(a.children.length)})</span></h2>
          <div className="max-h-[520px] overflow-auto scrollbar-thin">
            {/* On phones the density moves under the count, so the table fits the screen. */}
            <table className="w-full text-sm sm:min-w-[520px]">
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-line text-left text-xs text-subtle">
                  <th className="px-4 py-3 font-medium sm:px-6">Name</th>
                  <th className="px-3 py-3 text-right font-medium">Records</th>
                  {a.childLevel !== "barangay" && <th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Per 100 km²</th>}
                  <th className="px-4 py-3 text-right font-medium sm:px-6">Coverage</th>
                </tr>
              </thead>
              <tbody>
                {a.children.map((c) => (
                  <tr key={c.code} className="border-b border-line/60 last:border-0 hover:bg-surface-muted/60">
                    <td className="px-4 py-2.5 sm:px-6">{a.childLevel === "barangay" ? c.name : <Link href={`/areas/${c.code}`} className="hover:text-primary pointer-coarse:-my-2 pointer-coarse:inline-block pointer-coarse:py-2">{display(c.name)}</Link>}</td>
                    <td className="num px-3 py-2.5 text-right">
                      {formatNumber(c.count)}
                      {a.childLevel !== "barangay" && <span className="block text-xs text-muted sm:hidden">{formatDecimal(c.density, 1)}/100 km²</span>}
                    </td>
                    {a.childLevel !== "barangay" && <td className="num hidden px-3 py-2.5 text-right text-muted sm:table-cell">{formatDecimal(c.density, 1)}</td>}
                    <td className="px-4 py-2.5 text-right sm:px-6"><CoveragePill level={c.coverage} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      )}
      <AreaPrintSheet area={a} />
    </div>
  );
}
