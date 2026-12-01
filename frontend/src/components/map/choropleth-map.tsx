"use client";

import type { Map as MapLibre } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { formatDecimal } from "@bizfinder/shared/format";
import { useIsDark } from "@/components/layout/theme-toggle";
import { areaTileUrl, setAreaLayer, setAreaSelection } from "./layers";
import { MapCanvas } from "./map-canvas";

/** Sequential blue ramp (validated light steps; the dark theme uses the same ramp on a dark basemap). */
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

/**
 * Shades regions, provinces or cities by records per 100 km². Breaks are the quantiles of the
 * current distribution, so the shading always uses the full ramp. Clicking an area selects it
 * (it lights up while the others fade back); clicking the sea clears the selection. The view
 * never moves on its own.
 */
export function ChoroplethMap({ level, category, densities, selected, onSelect, className }: {
  level: "region" | "province" | "city"; category: number | null; densities: number[]; selected?: string | null;
  onSelect?: (code: string | null, name?: string) => void; className?: string;
}) {
  const mapRef = useRef<MapLibre | null>(null);
  const dark = useIsDark();
  const sorted = densities.filter((d) => d > 0).sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const breaks = [q(1 / 7), q(2 / 7), q(3 / 7), q(4 / 7), q(5 / 7), q(6 / 7)].map((b, i, arr) => (i > 0 && b <= arr[i - 1] ? arr[i - 1] + 0.0001 : b));
  const key = `${level}:${category}:${breaks.join(",")}:${dark}`;
  const live = useRef({ onSelect, selected });
  useEffect(() => {
    live.current = { onSelect, selected };
  });

  const apply = (map: MapLibre) => {
    setAreaLayer(map, {
      level,
      url: areaTileUrl(level, category ? `cat=${category}` : ""),
      breaks,
      colors: RAMP,
      line: dark ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.9)",
      onPick: (code, name) => live.current.onSelect?.(code, name),
    });
    setAreaSelection(map, live.current.selected ?? null, false);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (mapRef.current) apply(mapRef.current); }, [key]);
  useEffect(() => {
    if (mapRef.current) setAreaSelection(mapRef.current, selected ?? null);
  }, [selected]);

  return (
    <div className={className}>
      <MapCanvas
        className="h-full w-full"
        geolocate={false}
        scrollZoom={false}
        onReady={(map) => {
          mapRef.current = map;
          apply(map);
          map.on("style.load", () => apply(map));
          map.on("click", (e) => {
            if (!map.getLayer("bf-area-fill")) return;
            if (!map.queryRenderedFeatures(e.point, { layers: ["bf-area-fill"] }).length) live.current.onSelect?.(null);
          });
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
        <span>Records per 100 km²</span>
        <div className="flex items-center">
          {RAMP.map((c, i) => (
            <div key={c} className="flex flex-col items-center">
              <span className="block h-2.5 w-8 first:rounded-l last:rounded-r sm:w-9" style={{ background: c }} />
              <span className="num mt-1 text-[11px] text-subtle">{i === 0 ? "0" : formatDecimal(breaks[i - 1], breaks[i - 1] < 10 ? 1 : 0)}</span>
            </div>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[rgba(160,160,160,0.35)]" /> No records</span>
      </div>
    </div>
  );
}
