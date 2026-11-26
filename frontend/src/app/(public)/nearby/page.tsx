import type { Metadata } from "next";
import { NearbyExplorer } from "@/components/poi/nearby-explorer";
import { flatParams, type SearchParams } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = { title: "Nearby", description: "Find hospitals, banks, schools and other places near any point in the Philippines." };

export default async function NearbyPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await flatParams(searchParams);
  const meta = await getMeta();
  const lat = Number(p.lat);
  const lon = Number(p.lon);
  const initial = Number.isFinite(lat) && Number.isFinite(lon) && p.lat && p.lon ? { lat, lon } : null;
  const maxKm = meta?.settings["map.nearbyMaxRadiusKm"] ?? 25;
  const km = Math.min(maxKm, Number(p.km) || meta?.settings["map.nearbyDefaultRadiusKm"] || 2);
  return (
    <div className="page py-8 sm:py-10">
      <p className="eyebrow">Nearby</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">What&apos;s around you</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">Choose a starting point and a radius. Places are listed nearest first, with straight-line distances.</p>
      <div className="mt-8">
        <NearbyExplorer categories={meta?.categories ?? []} initial={initial} defaultKm={km} maxKm={maxKm} />
      </div>
    </div>
  );
}
