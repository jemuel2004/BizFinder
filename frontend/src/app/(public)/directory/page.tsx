import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import { SORTS, type SortKey } from "@bizfinder/shared/constants";
import { formatNumber } from "@bizfinder/shared/format";
import type { Paged, PoiSummary } from "@bizfinder/shared/types";
import { ActiveFilters, DirectoryFilters } from "@/components/poi/directory-filters";
import { DirectoryToolbar } from "@/components/poi/directory-toolbar";
import { PoiCard } from "@/components/poi/poi-card";
import { SearchBox } from "@/components/poi/search-box";
import { EmptyState, Pagination } from "@/components/ui/bits";
import { Stagger } from "@/components/ui/motion";
import { api, flatParams, qs, type SearchParams } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = { title: "Directory", description: "Search and filter places across the Philippines." };

export default async function DirectoryPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await flatParams(searchParams);
  const meta = await getMeta();
  const sort = (SORTS as readonly string[]).includes(p.sort ?? "") ? (p.sort as SortKey) : ((meta?.settings["directory.defaultSort"] as SortKey) ?? "relevance");
  const view = p.view === "grid" ? "grid" : "list";
  const page = Math.max(1, Number(p.page) || 1);
  const query = { q: p.q, cat: p.cat, sub: p.sub, region: p.region, province: p.province, city: p.city, has: p.has, verified: p.verified, sort, lat: p.lat, lon: p.lon, page };
  const result = await api<Paged<PoiSummary>>(`/api/pois${qs(query)}`);
  const categories = meta?.categories ?? [];

  // Labels for the active filters (the area names come from the results when possible).
  const labels: { key: string; label: string }[] = [];
  if (p.q) labels.push({ key: "q", label: `“${p.q}”` });
  const cat = categories.find((c) => String(c.id) === p.cat);
  const sub = categories.flatMap((c) => c.subcategories).find((s) => String(s.id) === p.sub);
  if (sub) labels.push({ key: "category", label: sub.name });
  else if (cat) labels.push({ key: "category", label: cat.name });
  const region = meta?.regions.find((r) => r.code === p.region);
  if (p.city || p.province || region) labels.push({ key: "location", label: p.city || p.province ? (result.items[0]?.area ?? "Selected area") : (region?.name ?? "Region") });
  if (p.has) for (const h of p.has.split(",")) labels.push({ key: "has", label: `Has ${h}` });
  if (p.verified === "1") labels.push({ key: "verified", label: "Verified only" });

  const filters = <DirectoryFilters categories={categories} regions={meta?.regions ?? []} />;
  const heading = sub?.name ?? cat?.name ?? (p.q ? `Results for “${p.q}”` : "All places");

  return (
    <div className="page py-8 sm:py-10">
      <div className="max-w-3xl">
        <p className="eyebrow">Directory</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{heading}</h1>
        <SearchBox key={p.q ?? ""} defaultValue={p.q ?? ""} size="md" className="mt-6" extraParams={Object.fromEntries(Object.entries({ cat: p.cat, sub: p.sub, region: p.region, province: p.province, city: p.city }).filter(([, v]) => v)) as Record<string, string>} />
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[260px_1fr]">
        <aside className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6 pr-2 scrollbar-thin">{filters}</div>
        </aside>
        <div className="min-w-0">
          <div className="flex flex-col gap-4 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted">
              <span className="num font-semibold text-foreground">{formatNumber(result.total)}{result.totalCapped ? "+" : ""}</span> {result.total === 1 ? "place" : "places"}
              {result.pages > 1 && <span className="text-subtle"> · page {page} of {formatNumber(result.pages)}</span>}
            </p>
            <DirectoryToolbar sort={sort} view={view} filters={filters} exportAllowed={!!meta?.settings["directory.publicExport"]} />
          </div>
          {labels.length > 0 && <div className="mt-4"><ActiveFilters labels={labels} /></div>}

          {result.items.length === 0 ? (
            <EmptyState className="mt-8" icon={<SearchX />} title="No places match">
              Try fewer filters, another spelling, or a nearby town. Fewer results here means fewer records in the dataset, not necessarily fewer places on the ground.
            </EmptyState>
          ) : (
            <Stagger className={view === "grid" ? "mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "mt-6 grid gap-3"} step={0.03}>
              {result.items.map((poi) => <PoiCard key={poi.id} poi={poi} layout={view} />)}
            </Stagger>
          )}
          <div className="mt-10">
            <Pagination page={page} pages={result.pages} href={(n) => `/directory${qs({ ...p, page: n })}`} />
          </div>
        </div>
      </div>
    </div>
  );
}
