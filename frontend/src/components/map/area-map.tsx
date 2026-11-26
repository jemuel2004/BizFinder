"use client";

import { AnimatePresence } from "motion/react";
import type { Map as MapLibre } from "maplibre-gl";
import { useState } from "react";
import type { Category } from "@bizfinder/shared/types";
import { PlacePreview } from "@/components/poi/place-preview";
import { getJson } from "@/lib/client";
import { addPoiLayers, poiTileUrl } from "./layers";
import { MapCanvas } from "./map-canvas";

/**
 * An area's boundary with its places drawn inside it. Clicking a place opens its card on the
 * map; "View details" on the card opens the full page.
 */
export function AreaMap({ code, level, bbox, categories, className }: { code: string; level: string; bbox: [number, number, number, number]; categories: Category[]; className?: string }) {
  const [selected, setSelected] = useState<number | null>(null);

  const onReady = (map: MapLibre) => {
    map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 24, duration: 0 });
    const styles = getComputedStyle(document.documentElement);
    addPoiLayers(map, {
      url: poiTileUrl(`${level}=${code}`), categories, clusterColor: "#2349d6", onPick: (id) => setSelected(id),
      textColor: styles.getPropertyValue("--foreground").trim(), haloColor: styles.getPropertyValue("--surface").trim(),
    });
    map.on("click", (e) => {
      if (!map.queryRenderedFeatures(e.point, { layers: ["bf-points", "bf-clusters"] }).length) setSelected(null);
    });
    getJson<GeoJSON.Feature>(`/api/areas/${code}/boundary`).then((f) => {
      if (!f.geometry || map.getSource("bf-boundary")) return;
      map.addSource("bf-boundary", { type: "geojson", data: f });
      map.addLayer({ id: "bf-boundary-fill", type: "fill", source: "bf-boundary", paint: { "fill-color": "#2349d6", "fill-opacity": 0.05 } }, "bf-clusters");
      map.addLayer({ id: "bf-boundary-line", type: "line", source: "bf-boundary", paint: { "line-color": "#2349d6", "line-width": 2, "line-opacity": 0.8 } }, "bf-clusters");
    }).catch(() => {});
  };
  const center: [number, number] = [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
  return (
    <MapCanvas className={className} center={center} zoom={9} geolocate={false} scrollZoom={false} onReady={onReady}>
      <AnimatePresence>
        {selected && (
          <PlacePreview key={selected} id={selected} compact onClose={() => setSelected(null)} className="absolute bottom-3 left-3 z-10 w-[min(340px,calc(100%-1.5rem))]" />
        )}
      </AnimatePresence>
    </MapCanvas>
  );
}
