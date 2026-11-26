"use client";

import { LngLatBounds, Marker, type Map as MapLibre } from "maplibre-gl";
import { MapCanvas } from "./map-canvas";

type Pt = { lat: number; lon: number; color?: string; label?: string };

/** A small map with one or two highlighted points (place pages, duplicate review). */
export function PointMap({ points, className, zoom = 16, interactive = true }: { points: Pt[]; className?: string; zoom?: number; interactive?: boolean }) {
  const onReady = (map: MapLibre) => {
    const markers = points.map((p, i) => {
      const el = document.createElement("div");
      el.className = "relative grid size-7 place-items-center";
      el.innerHTML = `${i === 0 ? `<span class="absolute inset-0 rounded-full animate-pulse-ring" style="background:${p.color ?? "#2349d6"}55"></span>` : ""}<span class="relative grid size-5 place-items-center rounded-full border-[3px] border-white text-[9px] font-bold text-white shadow-lg" style="background:${p.color ?? "#2349d6"}">${p.label ?? ""}</span>`;
      return new Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map);
    });
    if (points.length > 1) {
      const b = new LngLatBounds();
      for (const p of points) b.extend([p.lon, p.lat]);
      map.fitBounds(b, { padding: 70, maxZoom: 18, duration: 0 });
    }
    return () => markers.forEach((m) => m.remove());
  };
  if (!points.length) return null;
  return <MapCanvas className={className} center={[points[0].lon, points[0].lat]} zoom={zoom} interactive={interactive} geolocate={false} scrollZoom={false} onReady={onReady} />;
}
