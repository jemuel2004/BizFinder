"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const TILE = 256;
const tileUrl = (z: number, x: number, y: number) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

/** Web Mercator world pixel of a coordinate at a zoom level. */
function worldPixel(lat: number, lon: number, z: number) {
  const n = TILE * 2 ** z;
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n };
}

/**
 * A still satellite picture of the exact spot (Esri World Imagery), centred on the place with a
 * pin. Shown when a place has no photo of its own: a real view of where it is.
 */
export function SatelliteView({ lat, lon, zoom = 17, color = "#2349d6", className, width, height }: {
  lat: number; lon: number; zoom?: number; color?: string; className?: string;
  /** A fixed size in CSS pixels (for printouts, which are hidden on screen and can't measure themselves). */
  width?: number; height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [measured, setSize] = useState<{ w: number; h: number } | null>(null);
  const [loaded, setLoaded] = useState(0);
  const isFixed = !!(width && height);
  const fixed = isFixed ? { w: width!, h: height! } : null;
  const size = fixed ?? measured;

  useEffect(() => {
    const el = box.current;
    if (!el || isFixed) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFixed]);

  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  if (size && size.w > 0) {
    const c = worldPixel(lat, lon, zoom);
    const x0 = c.x - size.w / 2;
    const y0 = c.y - size.h / 2;
    const max = 2 ** zoom;
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + size.w) / TILE); tx++) {
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + size.h) / TILE); ty++) {
        if (ty < 0 || ty >= max) continue;
        const wx = ((tx % max) + max) % max;
        tiles.push({ key: `${tx}:${ty}`, src: tileUrl(zoom, wx, ty), left: tx * TILE - x0, top: ty * TILE - y0 });
      }
    }
  }

  return (
    <div ref={box} className={cn("relative overflow-hidden bg-[#1b2330]", className)} style={fixed ? { width: fixed.w, height: fixed.h } : undefined}>
      {tiles.map((t) => (
        // eslint-disable-next-line @next/next/no-img-element -- map tiles are already sized; no optimisation needed
        <img
          key={t.key}
          src={t.src}
          alt=""
          width={TILE}
          height={TILE}
          draggable={false}
          onLoad={() => setLoaded((n) => n + 1)}
          className={cn("absolute max-w-none select-none transition-opacity duration-500", loaded >= Math.min(2, tiles.length) ? "opacity-100" : "opacity-0")}
          style={{ left: t.left, top: t.top, width: TILE, height: TILE }}
        />
      ))}
      {/* The place itself */}
      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" aria-hidden>
        <span className="absolute -inset-3 animate-pulse-ring rounded-full" style={{ background: `${color}66` }} />
        <span className="relative block size-4 rounded-full border-[3px] border-white shadow-[0_2px_10px_rgba(0,0,0,0.5)]" style={{ background: color }} />
      </span>
      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 to-transparent" aria-hidden />
    </div>
  );
}
