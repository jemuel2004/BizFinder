"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import {
  AttributionControl, FullscreenControl, GeolocateControl, Map as MapLibre, NavigationControl, ScaleControl, setWorkerUrl,
  type LngLatBoundsLike, type StyleSpecification,
} from "maplibre-gl";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Layers } from "lucide-react";
import { toast } from "sonner";
import { PH_VIEW } from "@bizfinder/shared/constants";
import { useIsDark } from "@/components/layout/theme-toggle";
import { getPref, setPref } from "@/lib/cookie-consent";
import { cn } from "@/lib/utils";
import { BASEMAPS, isBasemapId, nullSafeFilters, styleFor, styleKey, type BasemapId } from "./basemaps";

let workerConfigured = false;

/** Our sources and layers use this prefix so they survive basemap swaps. */
export const OWN = "bf-";

function transformStyle(prev: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
  const safe = nullSafeFilters(next);
  if (!prev) return safe;
  const sources = { ...safe.sources };
  for (const [id, src] of Object.entries(prev.sources)) if (id.startsWith(OWN)) sources[id] = src;
  return { ...safe, sources, layers: [...safe.layers, ...prev.layers.filter((l) => l.id.startsWith(OWN))] };
}

export type LocateHandle = { locate: () => void };

export function locationError(err: { code: number }) {
  if (!window.isSecureContext) toast.warning("Location needs a secure connection", { description: "Open BizFinder over https (or on localhost) to use your location." });
  else if (err.code === 1) toast.warning("Location access is blocked", { description: "Allow location for this site in your browser settings." });
  else toast.warning("Your location isn't available right now", { description: "Search for a place or click the map instead." });
}

export function MapCanvas({
  className, bounds = PH_VIEW, center, zoom, onReady, interactive = true, geolocate = true, basemaps = false, fullscreen, hash = false,
  onLocate, locateRef, scrollZoom = true, defaultBasemap = "default", cooperative = true, children,
}: {
  className?: string;
  bounds?: LngLatBoundsLike;
  center?: [number, number];
  zoom?: number;
  onReady?: (map: MapLibre) => void | (() => void);
  interactive?: boolean;
  geolocate?: boolean;
  basemaps?: boolean;
  fullscreen?: RefObject<HTMLElement | null>;
  hash?: boolean;
  onLocate?: (p: { lng: number; lat: number }) => void;
  locateRef?: RefObject<LocateHandle | null>;
  scrollZoom?: boolean;
  defaultBasemap?: BasemapId;
  /**
   * A map inside a page that scrolls: on touch screens one finger scrolls the page and two move the map (a hint
   * says so), so a tall map can't trap the visitor. Off for the full-window map. Mice and trackpads are unaffected.
   */
  cooperative?: boolean;
  children?: React.ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const readyRef = useRef(onReady);
  const locateCb = useRef(onLocate);
  useLayoutEffect(() => {
    readyRef.current = onReady;
    locateCb.current = onLocate;
  });
  const dark = useIsDark();
  const [basemap, setBasemap] = useState<BasemapId>(defaultBasemap);
  const basemapRef = useRef(basemap);
  const styleRef = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    if (!workerConfigured) {
      setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
      workerConfigured = true;
    }
    const pref = basemaps ? getPref("basemap") : null;
    const saved = isBasemapId(pref) ? pref : defaultBasemap;
    basemapRef.current = saved;
    setBasemap(saved);
    const t = document.documentElement.dataset.theme;
    const isDark = t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    styleRef.current = styleKey(saved, isDark);
    let map: MapLibre;
    try {
      map = new MapLibre({
        container: container.current,
        style: styleFor(saved, isDark),
        transformStyle,
        ...(center ? { center, zoom: zoom ?? 14 } : { bounds, fitBoundsOptions: { padding: 24 } }),
        attributionControl: false,
        interactive,
        cooperativeGestures: cooperative && interactive && window.matchMedia("(pointer: coarse)").matches,
        dragRotate: false,
        pitchWithRotate: false,
        hash,
        maxBounds: [[108, -2], [136, 26]],
        minZoom: 4,
        maxZoom: 19,
      });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- WebGL is unavailable; switch to the fallback once
      setFailed(true);
      return;
    }
    mapRef.current = map;
    // Some basemap styles reference icons their sprite doesn't include ("wood-pattern", "circle-11"):
    // a transparent placeholder keeps the console free of warnings.
    map.setMissingStyleImageResolver((id) => {
      if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    map.touchZoomRotate.disableRotation();
    if (!scrollZoom) map.scrollZoom.disable();
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");
    if (interactive) {
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      if (fullscreen?.current) map.addControl(new FullscreenControl({ container: fullscreen.current }), "top-right");
      if (geolocate) {
        const control = new GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 12_000 }, fitBoundsOptions: { maxZoom: 15 }, trackUserLocation: false });
        map.addControl(control, "top-right");
        control.on("geolocate", (e) => locateCb.current?.({ lng: e.coords.longitude, lat: e.coords.latitude }));
        control.on("error", locationError);
        if (locateRef) locateRef.current = { locate: () => void control.trigger() };
      }
      map.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
    }
    let cleanup: (() => void) | undefined;
    // The attribution starts folded to its "i" button. MapLibre unfolds it when the credits first arrive, which can be
    // after "load", so it is folded again once the map is idle.
    const foldAttribution = () => container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    map.once("idle", foldAttribution);
    map.once("load", () => {
      foldAttribution();
      setLoaded(true);
      const r = readyRef.current?.(map);
      if (typeof r === "function") cleanup = r;
    });
    map.on("error", (e) => {
      const err = e.error as { status?: number } | undefined;
      if (!map.loaded() && err?.status && basemapRef.current === "default") setFailed(true);
    });
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(container.current);
    return () => {
      ro.disconnect();
      cleanup?.();
      map.remove();
      mapRef.current = null;
    };
    // The map is created once; view props only apply at creation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const key = styleKey(basemap, dark);
    if (styleRef.current === key) return;
    styleRef.current = key;
    basemapRef.current = basemap;
    map.setStyle(styleFor(basemap, dark), { transformStyle, diff: false });
  }, [basemap, dark, loaded]);

  return (
    <div className={cn("relative overflow-hidden bg-surface-sunken", className)}>
      <div ref={container} className="h-full w-full" role="region" aria-label="Map" />
      {basemaps && loaded && (
        // Above the attribution button (larger on touch screens) and above a sheet laid over the map (--map-inset-bottom).
        <div className="absolute bottom-[calc(2.5rem+var(--map-inset-bottom,0px))] right-2.5 z-10 flex flex-col items-end gap-2 pointer-coarse:bottom-[calc(3.25rem+var(--map-inset-bottom,0px))]">
          {pickerOpen && (
            <div className="animate-scale-in overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lg">
              {BASEMAPS.map((b) => (
                <button key={b.id} type="button" onClick={() => { setBasemap(b.id); setPref("basemap", b.id); setPickerOpen(false); }} aria-pressed={basemap === b.id} className={cn("block w-full rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors pointer-coarse:py-2.5", basemap === b.id ? "bg-primary-soft font-medium text-primary-ink" : "hover:bg-surface-muted")}>
                  {b.label}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => setPickerOpen((o) => !o)} aria-label="Map type" aria-expanded={pickerOpen} className="grid size-9 place-items-center rounded-xl border border-line bg-surface text-muted shadow-md transition-colors hover:text-foreground pointer-coarse:size-10">
            <Layers className="size-4" />
          </button>
        </div>
      )}
      {!loaded && !failed && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-3">
            <span className="relative grid size-10 place-items-center">
              <span className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/40" />
              <span className="size-3 rounded-full bg-primary" />
            </span>
            <span className="text-xs text-muted">Loading map…</span>
          </div>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <p className="max-w-xs text-sm text-muted">The map couldn&apos;t load. Check your connection, then refresh the page.</p>
        </div>
      )}
      {loaded && children}
    </div>
  );
}
