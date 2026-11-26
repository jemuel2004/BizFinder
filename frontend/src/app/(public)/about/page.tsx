import type { Metadata } from "next";
import Link from "next/link";
import { Database, GitMerge, MapPinned, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { COVERAGE_CAVEAT } from "@bizfinder/shared/constants";
import { formatDate, formatNumber } from "@bizfinder/shared/format";
import { Reveal } from "@/components/ui/motion";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = { title: "About the data", description: "Where BizFinder's data comes from and how it is kept accurate." };

const STEPS = [
  { icon: Upload, title: "Imported from open data", text: "Datasets such as OpenStreetMap are imported in bulk. Every row is validated: names, coordinates inside the Philippines, and the format of contact details." },
  { icon: Sparkles, title: "Classified automatically", text: "Tags and category names map each place to one of our categories, using rules staff can tune without changing code." },
  { icon: MapPinned, title: "Placed in its barangay", text: "Each point is matched to its barangay, city or municipality, province and region using official PSGC boundaries." },
  { icon: GitMerge, title: "One place, one record", text: "When two records are the same place (the same kind of place, the same or nearly the same name, a few meters apart), they are merged automatically and the most complete details are kept." },
  { icon: ShieldCheck, title: "Corrected with care", text: "Visitors report what's wrong; staff review each report, record the reason for every change, and keep corrected details safe from later imports." },
  { icon: Database, title: "Traceable", text: "Every record keeps its source, original ID, license and dates, and a history of every change made to it." },
];

export default async function AboutPage() {
  const meta = await getMeta();
  return (
    <div className="page max-w-4xl py-10 sm:py-14">
      <p className="eyebrow">About the data</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl sm:leading-[1.08]">Open data, <span className="font-display font-normal italic">carefully kept</span></h1>
      <p className="mt-5 text-lg leading-relaxed text-muted">
        {meta?.settings["site.name"] ?? "BizFinder"} brings {meta ? formatNumber(meta.totals.pois) : "hundreds of thousands of"} places across the Philippines into one directory: hospitals, schools, banks, government offices, restaurants, terminals, places of worship and more.
      </p>

      <Reveal className="mt-12 grid gap-4 sm:grid-cols-2">
        {STEPS.map((s) => (
          <div key={s.title} className="card p-6">
            <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary-ink"><s.icon className="size-5" /></span>
            <h2 className="mt-4 font-semibold tracking-tight">{s.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.text}</p>
          </div>
        ))}
      </Reveal>

      <Reveal className="mt-14">
        <h2 className="text-xl font-semibold tracking-tight">Sources and licenses</h2>
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-surface">
          {(meta?.sources ?? []).map((s) => (
            <li key={s.name} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium">{s.name}</p>
                {s.attribution && <p className="text-sm text-muted">{s.attribution}</p>}
              </div>
              <div className="text-sm text-muted">{s.license}{s.url && <> · <a href={s.url} target="_blank" rel="noreferrer" className="link">Source</a></>}</div>
            </li>
          ))}
          <li className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Administrative boundaries</p>
              <p className="text-sm text-muted">Philippine Standard Geographic Code (PSA), via philippines-json-maps</p>
            </div>
            <div className="text-sm text-muted">MIT</div>
          </li>
          <li className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Basemaps</p>
              <p className="text-sm text-muted">OpenFreeMap (OpenMapTiles, OpenStreetMap) · Esri World Imagery for satellite views</p>
            </div>
            <div className="text-sm text-muted">ODbL / Esri terms</div>
          </li>
        </ul>
        {meta?.lastUpdated && <p className="mt-3 text-sm text-subtle">The directory was last updated on {formatDate(meta.lastUpdated)}.</p>}
      </Reveal>

      <Reveal className="mt-14 rounded-2xl border border-line bg-surface p-6">
        <h2 className="font-semibold tracking-tight">Reading the numbers</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{COVERAGE_CAVEAT} Completeness scores describe how much information a record carries (name, category, area, address, contact details and opening hours), not how good the place is.</p>
      </Reveal>

      <Reveal className="mt-14 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Know a place that&apos;s missing?</h2>
          <p className="mt-1 text-sm text-muted">Suggest it and our team will review it.{meta?.settings["site.contactEmail"] ? <> Or write to <a className="link" href={`mailto:${meta.settings["site.contactEmail"]}`}>{meta.settings["site.contactEmail"]}</a>.</> : null}</p>
        </div>
        <Link href="/suggest" className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover">Suggest a place</Link>
      </Reveal>
    </div>
  );
}
