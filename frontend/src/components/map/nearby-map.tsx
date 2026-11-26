"use client";

import { LngLatBounds, Marker, type GeoJSONSource, type Map as MapLibre } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { PoiSummary } from "@bizfinder/shared/types";
import { MapCanvas, type LocateHandle } from "./map-canvas";

/** A circle polygon (64 steps) around a point, in degrees, for the radius ring. */
function circle(lat: number, lon: number, radiusM: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const coords: [number, number][] = [];
  const dLat = radiusM / 110_574;
  const dLon = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    coords.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} };
}

const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

type Props = {
  center: { lat: number; lon: number } | null; radiusM: number; items: PoiSummary[]; selectedId: number | null; pickMode: boolean;
  onPickCenter: (p: { lat: number; lon: number }) => void; onSelect: (id: number | null) => void;
  locateRef?: React.RefObject<LocateHandle | null>; className?: string; children?: React.ReactNode;
};

/**
 * The nearby map. Clicking a place selects it (the page shows its card); clicking empty map
 * closes the card. The starting point only moves when the visitor asks for it: in pick mode a
 * click sets it, and the starting pin can always be dragged.
 */
export function NearbyMap(props: Props) {
  const { center, radiusM, items, selectedId, pickMode, onPickCenter, locateRef, className, children } = props;
  const mapRef = useRef<MapLibre | null>(null);
  const centerMarker = useRef<Marker | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const ensureLayers = (map: MapLibre) => {
    if (map.getSource("bf-ring")) return;
    map.addSource("bf-ring", { type: "geojson", data: empty });
    map.addLayer({ id: "bf-ring-fill", type: "fill", source: "bf-ring", paint: { "fill-color": "#2349d6", "fill-opacity": 0.06 } });
    map.addLayer({ id: "bf-ring-line", type: "line", source: "bf-ring", paint: { "line-color": "#2349d6", "line-width": 1.5, "line-dasharray": [3, 2] } });
    map.addSource("bf-near", { type: "geojson", data: empty });
    map.addLayer({ id: "bf-near-glow", type: "circle", source: "bf-near", filter: ["==", ["get", "id"], -1], paint: { "circle-color": ["get", "color"], "circle-radius": 22, "circle-opacity": 0.3, "circle-blur": 0.6 } });
    map.addLayer({ id: "bf-near-pts", type: "circle", source: "bf-near", paint: { "circle-color": ["get", "color"], "circle-radius": 6.5, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    map.addLayer({ id: "bf-near-sel", type: "circle", source: "bf-near", filter: ["==", ["get", "id"], -1], paint: { "circle-color": ["get", "color"], "circle-radius": 10, "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
  };

  const applyItems = (map: MapLibre) => {
    (map.getSource("bf-near") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: latest.current.items.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { id: p.id, color: p.category?.color ?? "#868E96", name: p.name } })),
    });
  };

  const applyCenter = (map: MapLibre) => {
    const { center: c, radiusM: r } = latest.current;
    (map.getSource("bf-ring") as GeoJSONSource | undefined)?.setData(c ? { type: "FeatureCollection", features: [circle(c.lat, c.lon, r)] } : empty);
    if (!c) return;
    if (!centerMarker.current) {
      const el = document.createElement("div");
      el.className = "relative grid size-9 cursor-grab place-items-center";
      el.title = "Starting point (drag to move it)";
      el.innerHTML = `<span class="absolute inset-0 rounded-full animate-pulse-ring bg-[#2349d6]/40"></span><span class="relative size-4 rounded-full border-[3px] border-white bg-[#2349d6] shadow-lg"></span>`;
      centerMarker.current = new Marker({ element: el, draggable: true }).setLngLat([c.lon, c.lat]).addTo(map);
      centerMarker.current.on("dragend", () => {
        const ll = centerMarker.current!.getLngLat();
        latest.current.onPickCenter({ lat: ll.lat, lon: ll.lng });
      });
    } else centerMarker.current.setLngLat([c.lon, c.lat]);
    const b = new LngLatBounds();
    for (const p of circle(c.lat, c.lon, r).geometry.coordinates[0]) b.extend(p as [number, number]);
    map.fitBounds(b, { padding: 40, duration: 700, maxZoom: 17 });
  };

  const applySelection = (map: MapLibre, pan: boolean) => {
    if (!map.getLayer("bf-near-sel")) return;
    const id = latest.current.selectedId ?? -1;
    map.setFilter("bf-near-sel", ["==", ["get", "id"], id]);
    map.setFilter("bf-near-glow", ["==", ["get", "id"], id]);
    const p = latest.current.items.find((i) => i.id === id);
    if (pan && p && !map.getBounds().contains([p.lon, p.lat])) map.easeTo({ center: [p.lon, p.lat], duration: 500 });
  };

  // The list refreshing never moves the view; only a new starting point or radius does.
  useEffect(() => {
    if (mapRef.current) applyItems(mapRef.current);
  }, [items]);
  useEffect(() => {
    if (mapRef.current) applyCenter(mapRef.current);
  }, [center?.lat, center?.lon, radiusM]);
  useEffect(() => {
    if (mapRef.current) applySelection(mapRef.current, true);
  }, [selectedId]);
  useEffect(() => {
    if (mapRef.current) mapRef.current.getCanvas().style.cursor = pickMode ? "crosshair" : "";
  }, [pickMode]);

  return (
    <MapCanvas
      className={className}
      locateRef={locateRef}
      onLocate={(p) => onPickCenter({ lat: p.lat, lon: p.lng })}
      onReady={(map) => {
        mapRef.current = map;
        ensureLayers(map);
        applyItems(map);
        applyCenter(map);
        applySelection(map, false);
        map.on("style.load", () => ensureLayers(map));
        map.on("click", "bf-near-pts", (e) => {
          if (latest.current.pickMode) return;
          const id = Number(e.features?.[0]?.properties?.id);
          if (id) latest.current.onSelect(id);
        });
        map.on("mouseenter", "bf-near-pts", () => {
          if (!latest.current.pickMode) map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "bf-near-pts", () => {
          map.getCanvas().style.cursor = latest.current.pickMode ? "crosshair" : "";
        });
        map.on("click", (e) => {
          if (latest.current.pickMode) {
            latest.current.onPickCenter({ lat: e.lngLat.lat, lon: e.lngLat.lng });
            return;
          }
          if (!map.queryRenderedFeatures(e.point, { layers: ["bf-near-pts"] }).length) latest.current.onSelect(null);
        });
      }}
    >
      {children}
    </MapCanvas>
  );
}
