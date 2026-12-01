import Link from "next/link";
import { AlertTriangle, ArrowRight, BadgeCheck, CircleDashed, GitMerge, Inbox, MapPin, Tags } from "lucide-react";
import { formatNumber, formatRelative } from "@bizfinder/shared/format";
import type { Role } from "@bizfinder/shared/constants";
import { can } from "@bizfinder/shared/permissions";
import type { Dashboard } from "@bizfinder/shared/types";
import { ImportStatus } from "@/components/admin/status";
import { WelcomeBanner } from "@/components/admin/welcome-banner";
import { BarList } from "@/components/charts/bar-list";
import { ColumnChart } from "@/components/charts/column-chart";
import { StatTile } from "@/components/ui/bits";
import { getMe } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Dashboard" };

/** The server's clock when the page was rendered (the banner's clock starts from it). */
const serverTime = () => Date.now();

/** Short facts about the directory for the welcome banner, from the dashboard's own numbers. */
function factsFor(d: Dashboard, role: Role): string[] {
  const t = d.totals;
  const facts: string[] = [`${formatNumber(t.active)} places are live in the directory right now, across ${formatNumber(d.byRegion.filter((r) => r.count > 0).length)} regions.`];
  const cats = d.byCategory.filter((c) => c.count > 0);
  const total = cats.reduce((a, c) => a + c.count, 0);
  if (cats[0] && total) facts.push(`${cats[0].name} is the biggest category: ${formatNumber(cats[0].count)} places, ${Math.round((cats[0].count / total) * 100)}% of the directory.`);
  const region = d.byRegion[0];
  if (region) facts.push(`${region.name} has more places than any other region: ${formatNumber(region.count)}.`);
  const city = d.topCities[0];
  if (city) facts.push(`${city.name}${city.parentName ? `, ${city.parentName},` : ""} is the busiest city or town, with ${formatNumber(city.count)} places.`);
  const province = d.topProvinces[0];
  if (province) facts.push(`${province.name} leads the provinces with ${formatNumber(province.count)} places.`);
  if (t.duplicatesMerged > 0) facts.push(`${formatNumber(t.duplicatesMerged)} duplicate records were merged automatically, so each place appears only once.`);
  facts.push(
    t.correctionsPending > 0
      ? `${formatNumber(t.correctionsPending)} correction${t.correctionsPending === 1 ? " from a visitor is" : "s from visitors are"} waiting for review.`
      : "No corrections are waiting: the inbox is clear.",
  );
  facts.push(
    t.verified > 0
      ? `${formatNumber(t.verified)} places have been checked and verified by staff.`
      : can(role, "pois.verify")
        ? "No place is verified yet. Open a place in Places and mark it verified once it has been checked."
        : "No place has been verified by staff yet.",
  );
  const last = d.latestImports[0];
  if (last) facts.push(`The latest import, “${last.label}”, added ${formatNumber(last.totals.inserted)} places ${formatRelative(last.finishedAt ?? last.createdAt)}.`);
  return facts;
}

export default async function DashboardPage() {
  const [d, me] = await Promise.all([api<Dashboard>("/api/admin/dashboard", { auth: true }), getMe()]);
  const t = d.totals;
  // Tiles and lists link to the pages this role can open; for other roles they are plain figures.
  const places = can(me.role, "pois.viewAll");
  const link = (href: string, allowed = places) => (allowed ? href : undefined);
  const runsData = can(me.role, "imports.manage");
  const months = d.addedByMonth.map((m) => ({ label: new Date(`${m.month}-01T00:00:00+08:00`).toLocaleDateString("en-PH", { month: "short", year: "2-digit" }), value: m.count }));
  return (
    <div className="space-y-6">
      <WelcomeBanner user={me} facts={factsFor(d, me.role)} serverNow={serverTime()} />
      {/* Only when something is wrong, and only for the roles that run imports and jobs */}
      {!d.worker.online && runsData && (
        <p className="flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger-ink">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          The background worker isn&apos;t running, so imports and statistics won&apos;t update. Start it with npm run dev:backend (or npm run worker -w backend in production).
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Imported records" value={t.imported} icon={<MapPin />} href={link("/admin/places")} />
        <StatTile label="Valid & listed" value={t.active} note={`${formatNumber(t.hidden + t.archived)} hidden or archived`} href={link("/admin/places?status=active")} />
        <StatTile label="Verified" value={t.verified} icon={<BadgeCheck />} tone="success" href={link("/admin/places?verification=verified")} />
        <StatTile label="Incomplete" value={t.incomplete} icon={<CircleDashed />} tone="warning" href={link("/admin/places?incomplete=1")} />
        <StatTile label="Duplicates merged" value={t.duplicatesMerged} icon={<GitMerge />} href={link("/admin/quality", can(me.role, "quality.view"))} note="automatically, one record per place" />
        <StatTile label="Corrections waiting" value={t.correctionsPending} icon={<Inbox />} tone={t.correctionsPending ? "danger" : "default"} href={link("/admin/corrections", can(me.role, "corrections.review"))} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <StatTile label="Needs verification" value={t.needsReview} note="flagged by reports or staff" href={link("/admin/places?verification=needs_review,flagged")} />
        <StatTile label="Unclassified" value={t.unclassified} icon={<Tags />} note="no matching category rule" href={link("/admin/places?issue=unclassified")} />
        <StatTile label="Missing from latest snapshot" value={t.missingInLatest} note="possibly closed or removed" href={link("/admin/places?issue=missing_in_latest")} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Records by category</h2>
          <p className="text-xs text-muted">Active records</p>
          <BarList className="mt-5" items={d.byCategory.filter((c) => c.count > 0).map((c) => ({ key: c.slug, label: c.name, value: c.count, dot: c.color, href: link(`/admin/places?cat=${c.categoryId}`) }))} share />
        </div>
        <div className="space-y-6">
          <div className="card p-6">
            <h2 className="text-sm font-semibold">Records added per month</h2>
            <p className="text-xs text-muted">Last 12 months</p>
            <div className="mt-4"><ColumnChart data={months} /></div>
          </div>
          <div className="card p-6">
            <h2 className="text-sm font-semibold">Records by region</h2>
            <BarList className="mt-5" items={d.byRegion.map((r) => ({ key: r.code, label: r.name, value: r.count }))} limit={6} />
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Provinces with the most records</h2>
          <BarList className="mt-5" items={d.topProvinces.map((r) => ({ key: r.code, label: r.name, value: r.count, hint: r.parentName ?? undefined }))} limit={8} />
        </div>
        <div className="card p-6">
          <h2 className="text-sm font-semibold">Cities and municipalities with the most records</h2>
          <BarList className="mt-5" items={d.topCities.map((r) => ({ key: r.code, label: `${r.name}${r.parentName ? `, ${r.parentName}` : ""}`, value: r.count }))} limit={8} />
        </div>
      </div>

      {runsData && <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-sm font-semibold">Latest imports</h2>
          <Link href="/admin/imports" className="-my-2 inline-flex items-center gap-1 py-2 text-sm font-medium text-primary">All imports <ArrowRight className="size-4" /></Link>
        </div>
        <ul className="divide-y divide-line">
          {d.latestImports.map((b) => (
            <li key={b.id}>
              <Link href={`/admin/imports/${b.id}`} className="flex flex-col gap-2 px-6 py-3.5 transition-colors hover:bg-surface-muted/60 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{b.label}</p>
                  <p className="text-xs text-muted">{b.source?.name} · {formatRelative(b.finishedAt ?? b.createdAt)} · {b.jobCount} file{b.jobCount === 1 ? "" : "s"}</p>
                </div>
                <div className="flex items-center gap-4 text-xs text-muted">
                  <span className="num"><strong className="font-semibold text-foreground">{formatNumber(b.totals.inserted)}</strong> new</span>
                  <span className="num"><strong className="font-semibold text-foreground">{formatNumber(b.totals.updated)}</strong> updated</span>
                  <ImportStatus status={b.status} />
                </div>
              </Link>
            </li>
          ))}
          {!d.latestImports.length && <li className="px-6 py-8 text-center text-sm text-muted">No imports yet.</li>}
        </ul>
      </div>}
    </div>
  );
}
