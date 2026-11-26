import type { Metadata } from "next";
import { LazyExploreMap } from "@/components/map/lazy";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = { title: "Map", description: "Explore places across the Philippines on an interactive map." };

export default async function MapPage() {
  const meta = await getMeta();
  return (
    <LazyExploreMap
      categories={meta?.categories ?? []}
      heatRadius={meta?.settings["map.heatmapRadius"] ?? 22}
      defaultBasemap={(meta?.settings["map.defaultBasemap"] as "default" | "streets" | "satellite") ?? "default"}
    />
  );
}
