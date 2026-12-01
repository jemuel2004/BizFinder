import type { Metadata } from "next";
import Link from "next/link";
import { permanentRedirect } from "next/navigation";
import { ArrowUpRight, BadgeCheck, Clock, ExternalLink, Globe, Info, Mail, MapPinned, Phone, ShieldAlert } from "lucide-react";
import { VERIFICATION_LABELS } from "@bizfinder/shared/constants";
import { formatDate, placePath, telHref, websiteUrl } from "@bizfinder/shared/format";
import { DAY_NAMES, describeWeek, manilaWeekday, parseOpeningHours } from "@bizfinder/shared/opening-hours";
import type { PoiDetail, PoiSummary } from "@bizfinder/shared/types";
import { LazyPointMap } from "@/components/map/lazy";
import { CategoryIcon } from "@/components/poi/category-icon";
import { OpenNowClient } from "@/components/poi/open-now";
import { PlaceActions } from "@/components/poi/place-actions";
import { PlacePrintSheet } from "@/components/poi/place-print-sheet";
import { PoiCard } from "@/components/poi/poi-card";
import { Badge } from "@/components/ui/bits";
import { Reveal } from "@/components/ui/motion";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";

type Params = { params: Promise<{ id: string }> };
/** A merged record answers with only the id of the record it was merged into. */
type Result = PoiDetail | { mergedInto: number };
const isMerged = (r: Result): r is { mergedInto: number } => !("name" in r);

const getPlace = (raw: string) => api<Result>(`/api/pois/${Number.parseInt(raw, 10) || 0}`, { revalidate: 30, tags: ["places"] });

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const r = await getPlace((await params).id).catch(() => null);
  if (!r || isMerged(r)) return { title: "Place" };
  return { title: r.name, description: [r.subcategory?.name, r.address, r.area].filter(Boolean).join(" · ") };
}

const TAG_LABELS: Record<string, string> = {
  cuisine: "Cuisine", brand: "Brand", operator: "Operator", wheelchair: "Wheelchair access", internet_access: "Internet",
  beds: "Beds", rooms: "Rooms", capacity: "Capacity", religion: "Religion", denomination: "Denomination", "isced:level": "Education level",
  "healthcare:speciality": "Specialty", atm: "ATM", fee: "Fee", outdoor_seating: "Outdoor seating", delivery: "Delivery", takeaway: "Takeaway",
  drive_through: "Drive-through", stars: "Stars", network: "Network",
};
const nice = (v: string) => v.replace(/_/g, " ").replace(/;/g, ", ").replace(/^\w/, (c) => c.toUpperCase());

export default async function PlacePage({ params }: Params) {
  const { id } = await params;
  const r = await getPlace(id);
  if (isMerged(r)) permanentRedirect(`/places/${r.mergedInto}`);
  const poi = r;
  const meta = await getMeta();
  const nearby = await api<{ sameCategory: PoiSummary[]; others: PoiSummary[] }>(`/api/pois/${poi.id}/nearby`, { revalidate: 120, tags: ["places"] }).catch(() => ({ sameCategory: [], others: [] }));
  const week = parseOpeningHours(poi.openingHours);
  const today = manilaWeekday();
  const site = websiteUrl(poi.website);
  const tel = telHref(poi.phone);
  const details = Object.entries(poi.tags).filter(([k]) => TAG_LABELS[k]).slice(0, 10);
  const color = poi.category?.color ?? "#2349d6";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Place",
    name: poi.name,
    address: { "@type": "PostalAddress", streetAddress: poi.address || undefined, addressLocality: poi.city?.name, addressRegion: poi.province?.name, postalCode: poi.postcode ?? undefined, addressCountry: "PH" },
    geo: { "@type": "GeoCoordinates", latitude: poi.lat, longitude: poi.lon },
    telephone: poi.phone ?? undefined,
    url: site ?? undefined,
  };

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      {/* Header band, tinted with the category color */}
      <div className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 opacity-[0.07]" style={{ background: `radial-gradient(ellipse 60% 120% at 0% 0%, ${color}, transparent 70%)` }} />
        <div className="page relative py-10 sm:py-12">
          {/* The padding (cancelled by the negative margin) makes the links easier to tap without moving them. */}
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
            <Link href="/directory" className="-my-2 py-2 hover:text-foreground">Directory</Link>
            {poi.category && <><span className="text-subtle">/</span><Link href={`/directory?cat=${poi.category.id}`} className="-my-2 py-2 hover:text-foreground">{poi.category.name}</Link></>}
            {poi.city && <><span className="text-subtle">/</span><Link href={`/areas/${poi.city.code}`} className="-my-2 py-2 hover:text-foreground">{poi.city.name}</Link></>}
          </nav>
          <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex gap-4">
              <CategoryIcon category={poi.category} size="lg" className="mt-1 hidden sm:inline-grid" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {poi.subcategory && <Badge tone="neutral">{poi.subcategory.name}</Badge>}
                  {poi.verification === "verified" ? (
                    <Badge tone="primary"><BadgeCheck /> Verified</Badge>
                  ) : poi.verification === "flagged" || poi.verification === "needs_review" ? (
                    <Badge tone="warning"><ShieldAlert /> Under review</Badge>
                  ) : null}
                  <OpenNowClient hours={poi.openingHours} />
                </div>
                <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-[40px] sm:leading-[1.1]">{poi.name}</h1>
                {poi.altName && <p className="mt-1 text-sm text-muted">Also known as {poi.altName}</p>}
                <p className="mt-3 flex items-start gap-2 text-[15px] text-muted">
                  <MapPinned className="mt-0.5 size-4 shrink-0 text-subtle" />
                  {[poi.address, poi.area].filter(Boolean).join(", ") || "Address not recorded yet"}
                </p>
              </div>
            </div>
            <PlaceActions poi={poi} reportsEnabled={meta?.settings["corrections.enabled"] ?? true} requireEmail={meta?.settings["corrections.requireEmail"] ?? false} />
          </div>
        </div>
      </div>

      <div className="page grid gap-8 py-10 lg:grid-cols-[1fr_400px]">
        <div className="space-y-6">
          {poi.description && (
            <Reveal className="card p-6">
              <h2 className="text-sm font-semibold">About</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{poi.description}</p>
            </Reveal>
          )}

          <Reveal className="card divide-y divide-line">
            <h2 className="px-6 py-4 text-sm font-semibold">Contact</h2>
            {[
              { icon: Phone, label: "Phone", value: poi.phone, href: tel },
              { icon: Globe, label: "Website", value: poi.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), href: site },
              { icon: Mail, label: "Email", value: poi.email, href: poi.email ? `mailto:${poi.email}` : null },
            ].map((c) => (
              <div key={c.label} className="flex items-center gap-4 px-6 py-3.5">
                <span className="grid size-9 place-items-center rounded-xl bg-surface-muted text-muted"><c.icon className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-subtle">{c.label}</p>
                  {c.value ? (
                    c.href ? <a href={c.href} target={c.label === "Website" ? "_blank" : undefined} rel="noreferrer" className="link -my-1.5 block truncate py-1.5 text-sm">{c.value}</a> : <p className="truncate text-sm">{c.value}</p>
                  ) : (
                    <p className="text-sm text-subtle">Not listed yet</p>
                  )}
                </div>
              </div>
            ))}
          </Reveal>

          <Reveal className="card p-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Clock className="size-4 text-subtle" /> Opening hours</h2>
            {week ? (
              <table className="mt-4 w-full text-sm">
                <tbody>
                  {describeWeek(week).map((row) => {
                    const isToday = row.days === DAY_NAMES[today] || (row.days.includes("–") && (() => {
                      const short = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
                      const [a, b] = row.days.split("–").map((d) => short.indexOf(d));
                      return a <= today && today <= b;
                    })());
                    return (
                      <tr key={row.days} className={isToday ? "font-medium text-foreground" : "text-muted"}>
                        <td className="py-1.5 pr-4">{row.days}{isToday && <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] text-primary-ink">Today</span>}</td>
                        <td className="num py-1.5 text-right">{row.hours}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : poi.openingHours ? (
              <p className="mt-3 text-sm text-muted">{poi.openingHours}</p>
            ) : (
              <p className="mt-3 text-sm text-subtle">Not listed yet. Know them? Use “Suggest an edit”.</p>
            )}
          </Reveal>

          {details.length > 0 && (
            <Reveal className="card p-6">
              <h2 className="text-sm font-semibold">Details</h2>
              <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {details.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-subtle">{TAG_LABELS[k]}</dt>
                    <dd className="text-sm">{nice(v)}</dd>
                  </div>
                ))}
              </dl>
            </Reveal>
          )}

          <Reveal className="card p-6">
            <h2 className="text-sm font-semibold">Location</h2>
            <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {[poi.barangay, poi.city, poi.province, poi.region].filter(Boolean).map((a) => (
                <div key={a!.code}>
                  <dt className="text-xs capitalize text-subtle">{a!.level === "city" ? "City / municipality" : a!.level}</dt>
                  <dd className="text-sm">{a!.level === "barangay" ? a!.name : <Link href={`/areas/${a!.code}`} className="link">{a!.name.replace(/^NCR /, "Metro Manila – ")}</Link>}</dd>
                </div>
              ))}
              <div>
                <dt className="text-xs text-subtle">Coordinates</dt>
                <dd className="num font-mono text-[13px]">{poi.lat.toFixed(6)}, {poi.lon.toFixed(6)}</dd>
              </div>
              {poi.postcode && (
                <div>
                  <dt className="text-xs text-subtle">ZIP code</dt>
                  <dd className="text-sm">{poi.postcode}</dd>
                </div>
              )}
            </dl>
          </Reveal>
        </div>

        <aside className="space-y-6">
          <div className="card overflow-hidden lg:sticky lg:top-24">
            <LazyPointMap points={[{ lat: poi.lat, lon: poi.lon, color }]} className="h-72" />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-3.5">
              <Link href={`/map?place=${poi.id}#16/${poi.lat}/${poi.lon}`} className="-my-2 inline-flex items-center gap-1.5 py-2 text-sm font-medium text-primary">Open in the map <ArrowUpRight className="size-4" /></Link>
              <Link href={`/nearby?lat=${poi.lat.toFixed(5)}&lon=${poi.lon.toFixed(5)}`} className="-my-2 py-2 text-sm text-muted hover:text-foreground">What&apos;s nearby</Link>
            </div>
            <div className="border-t border-line px-5 py-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><Info className="size-4 text-subtle" /> About this record</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Source</dt>
                  <dd className="text-right">{poi.source ? poi.source.name : "BizFinder staff"}{poi.source?.license && <span className="block text-xs text-subtle">{poi.source.license}</span>}</dd>
                </div>
                {poi.sourceUrl && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted">Original record</dt>
                    <dd className="min-w-0"><a href={poi.sourceUrl} target="_blank" rel="noreferrer" className="link -my-2 inline-flex max-w-full items-center gap-1 break-all py-2">{poi.sourceRef} <ExternalLink className="size-3 shrink-0" /></a></dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Added</dt>
                  <dd>{formatDate(poi.createdAt)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Last updated</dt>
                  <dd>{formatDate(poi.updatedAt)}</dd>
                </div>
                <div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted">Completeness</dt>
                    <dd className="num font-medium">{poi.completeness}%</dd>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary-soft">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${poi.completeness}%` }} />
                  </div>
                </div>
                <p className="rounded-xl bg-surface-muted p-3 text-xs leading-relaxed text-muted">
                  {poi.verification === "verified"
                    ? `${VERIFICATION_LABELS.verified}${poi.verifiedAt ? ` on ${formatDate(poi.verifiedAt)}` : ""}${poi.verificationNote ? `: ${poi.verificationNote}` : ""}.`
                    : poi.source?.isAuthoritative
                      ? "From an authoritative source, not yet checked by BizFinder staff."
                      : "Imported from open data and not yet verified by staff. Details may be out of date."}
                </p>
              </dl>
            </div>
          </div>
        </aside>
      </div>

      {(nearby.sameCategory.length > 0 || nearby.others.length > 0) && (
        <section className="page pb-4">
          {nearby.sameCategory.length > 0 && (
            <>
              <h2 className="text-xl font-semibold tracking-tight">More {poi.subcategory?.name?.toLowerCase() ?? "places"} nearby</h2>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {nearby.sameCategory.map((p) => <PoiCard key={p.id} poi={p} />)}
              </div>
            </>
          )}
          {nearby.others.length > 0 && (
            <>
              <h2 className="mt-12 text-xl font-semibold tracking-tight">Also around here</h2>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {nearby.others.map((p) => <PoiCard key={p.id} poi={p} />)}
              </div>
            </>
          )}
          <p className="mt-6 text-xs text-subtle">Distances are straight-line from {poi.name}. <Link href={placePath(poi)} className="sr-only">Back to top</Link></p>
        </section>
      )}
      <PlacePrintSheet poi={poi} details={details.map(([k, v]) => [TAG_LABELS[k], nice(v)] as [string, string])} />
    </article>
  );
}
