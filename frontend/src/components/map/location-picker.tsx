"use client";

import { Marker, type Map as MapLibre } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { MapCanvas } from "./map-canvas";

/**
 * Click the map or drag the pin to set a location (admin edits, missing-place suggestions).
 * With `readOnly` the pin only shows where the place is (staff who can't edit places).
 */
export function LocationPicker({ value, onChange, className, readOnly = false }: { value: { lat: number; lon: number } | null; onChange: (v: { lat: number; lon: number }) => void; className?: string; readOnly?: boolean }) {
  const marker = useRef<Marker | null>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const change = useRef(onChange);
  const locked = useRef(readOnly);
  useEffect(() => {
    locked.current = readOnly;
    change.current = readOnly ? () => {} : onChange;
  });
  useEffect(() => {
    marker.current?.setDraggable(!readOnly);
  }, [readOnly]);

  const place = (lat: number, lon: number) => {
    const map = mapRef.current;
    if (!map) return;
    if (!marker.current) {
      const el = document.createElement("div");
      el.className = "grid size-9 -translate-y-3 place-items-center";
      el.innerHTML = `<svg viewBox="0 0 24 24" class="size-9 drop-shadow-lg"><path d="M12 2c-4 0-7 3-7 6.8 0 4.8 5.6 9.7 6.3 10.3a1 1 0 0 0 1.4 0c.7-.6 6.3-5.5 6.3-10.3C19 5 16 2 12 2Z" fill="#2349d6" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="8.8" r="2.6" fill="#f0a50f"/></svg>`;
      marker.current = new Marker({ element: el, draggable: !locked.current, anchor: "bottom" }).setLngLat([lon, lat]).addTo(map);
      marker.current.on("dragend", () => {
        const ll = marker.current!.getLngLat();
        change.current({ lat: Number(ll.lat.toFixed(7)), lon: Number(ll.lng.toFixed(7)) });
      });
    } else marker.current.setLngLat([lon, lat]);
  };

  useEffect(() => {
    if (value) place(value.lat, value.lon);
  }, [value]);

  return (
    <MapCanvas
      className={className}
      center={value ? [value.lon, value.lat] : undefined}
      zoom={value ? 16 : undefined}
      scrollZoom
      onLocate={(p) => change.current({ lat: Number(p.lat.toFixed(7)), lon: Number(p.lng.toFixed(7)) })}
      onReady={(map) => {
        mapRef.current = map;
        if (value) place(value.lat, value.lon);
        map.on("click", (e) => change.current({ lat: Number(e.lngLat.lat.toFixed(7)), lon: Number(e.lngLat.lng.toFixed(7)) }));
      }}
    />
  );
}
