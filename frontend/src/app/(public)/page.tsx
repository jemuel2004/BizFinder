import Link from "next/link";
import { ArrowRight, ArrowUpRight, Compass, Database, Map, Navigation, ShieldCheck, Sparkles } from "lucide-react";
import { COVERAGE_CAVEAT, HERO_CHIPS, type HeroChip } from "@bizfinder/shared/constants";
import { formatDate, formatNumber } from "@bizfinder/shared/format";
import type { InsightsOverview, Meta } from "@bizfinder/shared/types";
import { BarList } from "@/components/charts/bar-list";
import { HeroChips, HeroMap, HeroProvider } from "@/components/home/hero-map";
import { CategoryIcon } from "@/components/poi/category-icon";
import { ButtonLink } from "@/components/ui/button";
import { CountUp, Reveal, Stagger } from "@/components/ui/motion";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

/** Directory link for a quick-search chip: its subcategory or category, else a text search. */
function chipHref(c: HeroChip, meta: Meta | null) {
  const sub = c.subs?.length ? meta?.categories.flatMap((k) => k.subcategories).find((x) => x.slug === c.subs![0]) : undefined;
  if (sub) return `/directory?sub=${sub.id}`;
  const cat = c.cats?.length ? meta?.categories.find((k) => k.slug === c.cats![0]) : undefined;
  if (cat) return `/directory?cat=${cat.id}`;
  return `/directory?q=${encodeURIComponent(c.label)}`;
}

export default async function HomePage() {
  const meta = await getMeta();
  const overview = await api<InsightsOverview>("/api/insights/overview", { revalidate: 300 }).catch(() => null);
  const tagline = meta?.settings["site.tagline"] ?? "Every place that matters, mapped.";
  const words = tagline.trim().split(" ");
  const lead = words.slice(0, -1).join(" ");
  const last = words.at(-1);
  // Categories with no records yet stay out of sight until data arrives.
  const categories = [...(meta?.categories ?? [])].filter((c) => c.count > 0).sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <>
      {/* Hero */}
      <section data-dark-hero className="relative -mt-16 overflow-hidden bg-ink pb-20 pt-36 text-ink-foreground sm:pb-28 sm:pt-44">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_75%_35%,rgba(59,102,245,0.28),transparent_65%),radial-gradient(ellipse_50%_45%_at_15%_90%,rgba(240,165,15,0.10),transparent_70%)]" />
        <div aria-hidden className="hero-grid absolute inset-0" />
        <HeroProvider>
        <div className="page relative grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <p className="inline-flex animate-[fade-up_0.6s_var(--ease-out)_both] items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1 text-xs font-medium text-ink-muted">
              <Sparkles className="size-3.5 text-accent" />
              {meta ? `${formatNumber(meta.totals.pois)} places across ${meta.totals.regions} regions` : "The Philippine places directory"}
            </p>
            <h1 className="mt-6 animate-[fade-up_0.7s_var(--ease-out)_0.06s_both] text-[42px] font-semibold leading-[1.04] tracking-[-0.035em] text-white sm:text-6xl">
              {lead}{" "}
              <span className="font-display text-[1.12em] font-normal italic tracking-normal text-accent">{last}</span>
            </h1>
            <p className="mt-5 max-w-xl animate-[fade-up_0.7s_var(--ease-out)_0.12s_both] text-base leading-relaxed text-ink-muted sm:text-lg">
              Find hospitals, schools, banks, government offices, restaurants and more, from Batanes to Tawi-Tawi, in one directory and one map.
            </p>
            <div className="mt-9 max-w-xl animate-[fade-up_0.7s_var(--ease-out)_0.18s_both]">
              <div className="flex flex-wrap gap-3">
                <ButtonLink href="/map" size="lg" className="shadow-[0_12px_32px_-10px_rgba(59,102,245,0.85)]"><Map /> Explore the map</ButtonLink>
                <ButtonLink href="/directory" size="lg" variant="ink" className="border border-white/15 !bg-white/[0.07] !text-white backdrop-blur hover:!bg-white/[0.13]">Browse the directory <ArrowRight /></ButtonLink>
              </div>
              <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-muted/80">Popular</p>
              <HeroChips chips={HERO_CHIPS.map((c) => ({ key: c.key, label: c.label, href: chipHref(c, meta) }))} />
            </div>
            {meta && (
              <dl className="mt-12 grid max-w-xl grid-cols-3 gap-6 border-t border-white/10 pt-6 animate-[fade-up_0.7s_var(--ease-out)_0.26s_both]">
                <div>
                  <dt className="text-xs text-ink-muted">Places</dt>
                  <dd className="mt-1 text-2xl font-semibold text-white"><CountUp value={meta.totals.pois} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Cities & towns</dt>
                  <dd className="mt-1 text-2xl font-semibold text-white"><CountUp value={meta.totals.citiesCovered} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Categories</dt>
                  <dd className="mt-1 text-2xl font-semibold text-white"><CountUp value={categories.length} /></dd>
                </div>
              </dl>
            )}
          </div>
          <div className="relative hidden lg:block">
            <HeroMap className="-my-16 -mr-8 h-[760px]" />
          </div>
        </div>
        </HeroProvider>
      </section>

      {/* Categories */}
      <section className="page py-20">
        <Reveal className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow">Browse</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">Every kind of place, <span className="font-display font-normal italic">organized</span></h2>
          </div>
          <Link href="/directory" className="-my-2 inline-flex items-center gap-1.5 self-start py-2 text-sm font-medium text-primary transition-all hover:gap-2.5 sm:self-auto">
            Open the directory <ArrowRight className="size-4" />
          </Link>
        </Reveal>
        <Stagger className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" step={0.035}>
          {categories.map((c) => (
            <Link key={c.id} href={`/directory?cat=${c.id}`} className="card group flex h-full items-center gap-3.5 p-4 transition-all duration-300 hover:-translate-y-1 hover:border-line-strong hover:shadow-md">
              <CategoryIcon category={c} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="num block text-xs text-subtle">{formatNumber(c.count)} places</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-subtle opacity-0 transition-all duration-300 group-hover:translate-x-0.5 group-hover:opacity-100" />
            </Link>
          ))}
        </Stagger>
      </section>

      {/* Ways to explore */}
      <section className="border-y border-line bg-surface">
        <div className="page grid gap-6 py-20 md:grid-cols-3">
          {[
            { icon: Map, title: "An interactive map", text: "Zoom from the whole country to a single street. Markers group themselves so the map stays readable.", href: "/map", cta: "Open the map" },
            { icon: Navigation, title: "What's near you", text: "Pick a spot or use your location to find the closest hospitals, banks or restaurants, sorted by distance.", href: "/nearby", cta: "Find nearby places" },
            { icon: Compass, title: "Insights by area", text: "See how mapped places are spread across regions, provinces and towns, and where coverage is still thin.", href: "/insights", cta: "Explore insights" },
          ].map((f, i) => (
            <Reveal key={f.href} delay={i * 0.08}>
              <Link href={f.href} className="group block h-full rounded-2xl p-6 transition-colors hover:bg-surface-muted">
                <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-primary to-[#1a36a8] text-white shadow-glow transition-transform duration-500 group-hover:rotate-[-4deg] group-hover:scale-105">
                  <f.icon className="size-5" />
                </span>
                <h3 className="mt-5 text-lg font-semibold tracking-tight">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{f.text}</p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary transition-all group-hover:gap-2.5">{f.cta} <ArrowRight className="size-4" /></span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Where the records are */}
      {overview && (
        <section className="page grid gap-12 py-20 lg:grid-cols-[0.9fr_1.1fr]">
          <Reveal>
            <p className="eyebrow">Insights</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">Where the places are mapped</h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">
              {formatNumber(overview.totals.pois)} records across {formatNumber(overview.totals.citiesCovered)} of {formatNumber(overview.totals.cities)} cities and municipalities.
            </p>
            <p className="mt-4 max-w-md rounded-xl border border-line bg-surface p-4 text-[13px] leading-relaxed text-muted">{COVERAGE_CAVEAT}</p>
            <ButtonLink href="/insights" variant="secondary" className="mt-6">See all insights <ArrowRight /></ButtonLink>
          </Reveal>
          <Reveal delay={0.1} className="card p-6">
            <div className="mb-5 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold">Records by region</h3>
              <span className="text-xs text-subtle">Top 8 of {overview.byRegion.length}</span>
            </div>
            <BarList items={overview.byRegion.map((r) => ({ key: r.code, label: r.name, value: r.count, href: `/areas/${r.code}` }))} limit={8} share />
          </Reveal>
        </section>
      )}

      {/* Trust */}
      <section className="page">
        <Reveal className="relative overflow-hidden rounded-3xl bg-ink px-6 py-14 text-ink-foreground sm:px-12">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_60%_80%_at_100%_0%,rgba(59,102,245,0.35),transparent_60%)]" />
          <div className="relative grid gap-10 md:grid-cols-[1.2fr_1fr] md:items-center">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-white">Open data, <span className="font-display font-normal italic text-accent">carefully kept</span></h2>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-ink-muted">
                Every record shows where it came from and when it was last updated. Imports are validated, matched to barangays with official PSGC boundaries, and duplicates of the same place are merged automatically. Visitors can report what&apos;s wrong, and staff review every change.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <ButtonLink href="/about" variant="ink">How the data works</ButtonLink>
                <ButtonLink href="/suggest" variant="ghost" className="text-white hover:bg-white/10 hover:text-white">Suggest a missing place</ButtonLink>
              </div>
            </div>
            <ul className="grid gap-3">
              {[
                { icon: Database, title: "Sources you can trace", text: (meta?.sources ?? []).map((s) => s.name).join(", ") || "OpenStreetMap and partners" },
                { icon: ShieldCheck, title: "Reviewed corrections", text: "Reports from visitors are checked before they change a record" },
                { icon: Sparkles, title: "Fresh snapshots", text: meta?.lastUpdated ? `Last import ${formatDate(meta.lastUpdated)}` : "Updated from newer datasets" },
              ].map((t) => (
                <li key={t.title} className="glass-ink flex gap-3 rounded-2xl p-4">
                  <t.icon className="mt-0.5 size-5 shrink-0 text-accent" />
                  <div>
                    <p className="text-sm font-medium text-white">{t.title}</p>
                    <p className="mt-0.5 text-[13px] text-ink-muted">{t.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </section>
    </>
  );
}
