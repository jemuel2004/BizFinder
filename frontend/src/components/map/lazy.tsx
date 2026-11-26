"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/bits";

// MapLibre needs the browser, so maps render on the client only.
const fallback = () => <Skeleton className="h-full min-h-48 w-full rounded-none" />;

export const LazyExploreMap = dynamic(() => import("./explore-map").then((m) => m.ExploreMap), { ssr: false, loading: fallback });
export const LazyPointMap = dynamic(() => import("./point-map").then((m) => m.PointMap), { ssr: false, loading: fallback });
export const LazyNearbyMap = dynamic(() => import("./nearby-map").then((m) => m.NearbyMap), { ssr: false, loading: fallback });
export const LazyChoropleth = dynamic(() => import("./choropleth-map").then((m) => m.ChoroplethMap), { ssr: false, loading: fallback });
export const LazyAreaMap = dynamic(() => import("./area-map").then((m) => m.AreaMap), { ssr: false, loading: fallback });
export const LazyLocationPicker =dynamic(() => import("./location-picker").then((m) => m.LocationPicker), { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> });
