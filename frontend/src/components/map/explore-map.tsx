"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Map as MapLibre, Marker, type GeoJSONSource } from "maplibre-gl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Flame, MapPin, Navigation, Ruler, Search, X } from "lucide-react";
import { formatCompact, formatDistance, haversine } from "@bizfinder/shared/format";
import type { Category, Paged, PoiDetail, PoiSummary } from "@bizfinder/shared/types";
import { CategoryIcon } from "@/components/poi/category-icon";
import { PlacePreview } from "@/components/poi/place-preview";
import { Segmented } from "@/components/ui/bits";
import { useIsDark } from "@/components/layout/theme-toggle";
import { getJson, toQuery } from "@/lib/client";
import { cn } from "@/lib/utils";
import { addPoiLayers, heatTileUrl, poiTileUrl, setHeatLayer, setPoiTiles } from "./layers";
import { MapCanvas } from "./map-canvas";

type Props = { categories: Category[]; heatRadius: number; defaultBasemap: "default" | "streets" | "satellite" };

/** Category chips shown before "+N more". */
const COLLAPSED = 8;

/** Grouping into bubbles happens in the tiles (up to the map.clusterMaxZoom setting), so the map needs no zoom threshold of its own. */
export function ExploreMap({ categories, heatRadius, defaultBasemap }: Props) {
  const params = useSearchParams();
  const dark = useIsDark();
  const mapRef = useRef<MapLibre | null>(null);
  const marker = useRef<Marker | null>(null);
  const [cats, setCats] = useState<number[]>(() => (params.get("cat") ?? "").split(",").map(Number).filter(Boolean));
  const [q, setQ] = useState(params.get("q") ?? "");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [heat, setHeat] = useState(params.get("heat") === "1");
  const [measure, setMeasure] = useState(false);
  const [measurePts, setMeasurePts] = useState<[number, number][]>([]);
  const [selected, setSelected] = useState<PoiDetail | null>(null);
  const [inView, setInView] = useState<{ items: PoiSummary[]; total: number; capped: boolean } | null>(null);
  const [zoom, setZoom] = useState(5);
  // Phones and short screens start folded (search and categories); from 640px the panel shows everything anyway.
  const [panelOpen, setPanelOpen] = useState(false);
  // "Open in the map" links (?place=ID): read once, because the effect below rewrites the address before the map loads.
  const initialPlace = useRef(Number(params.get("place")) || 0);
  const [allCats, setAllCats] = useState(false);
  const visible = useMemo(() => categories.filter((c) => c.count > 0), [categories]);

  const filterQuery = useMemo(() => toQuery({ cat: cats, q: query.trim() || null }).slice(1), [cats, query]);
  const clusterColor = cats.length === 1 ? (categories.find((c) => c.id === cats[0])?.color ?? "#2349d6") : dark ? "#5b7cff" : "#2349d6";
  const measureRef = useRef(measure);
  useEffect(() => {
    measureRef.current = measure;
  }, [measure]);

  // Keep the filters in the URL and the view in the #hash (zoom/lat/lon), without a navigation.
  useEffect(() => {
    const qs = toQuery({ cat: cats, q: query.trim() || null, heat: heat ? 1 : null });
    window.history.replaceState(null, "", `/map${qs}${window.location.hash}`);
  }, [cats, query, heat]);
  const initialView = useMemo(() => {
    if (typeof window === "undefined") return null;
    const m = window.location.hash.match(/^#([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)/);
    return m ? { zoom: Number(m[1]), center: [Number(m[3]), Number(m[2])] as [number, number] } : null;
  }, []);

  const pick = useCallback(async (id: number) => {
    try {
      const poi = await getJson<PoiDetail>(`/api/pois/${id}`);
      setSelected(poi);
      setPanelOpen(true);
      const map = mapRef.current;
      if (!map) return;
      marker.current?.remove();
      const el = document.createElement("div");
      el.className = "relative grid size-6 place-items-center";
      el.innerHTML = `<span class="absolute inset-0 rounded-full animate-pulse-ring" style="background:${poi.category?.color ?? "#2349d6"}66"></span><span class="relative size-4 rounded-full border-[3px] border-white shadow-lg" style="background:${poi.category?.color ?? "#2349d6"}"></span>`;
      marker.current = new Marker({ element: el }).setLngLat([poi.lon, poi.lat]).addTo(map);
      if (map.getZoom() < 14) map.flyTo({ center: [poi.lon, poi.lat], zoom: 15.5, speed: 1.4 });
      else map.easeTo({ center: [poi.lon, poi.lat], duration: 500 });
    } catch {
      // The place may have been removed since the tile was drawn.
    }
  }, []);

  const loadInView = useCallback(async (map: MapLibre, filters: string) => {
    setZoom(map.getZoom());
    if (map.getZoom() < 11) return setInView(null);
    const b = map.getBounds();
    const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((n) => n.toFixed(5)).join(",");
    try {
      const r = await getJson<Paged<PoiSummary>>(`/api/pois?${filters ? `${filters}&` : ""}bbox=${bbox}&limit=25&sort=complete`);
      setInView({ items: r.items, total: r.total, capped: r.totalCapped });
    } catch {
      setInView(null);
    }
  }, []);

  const filtersRef = useRef(filterQuery);
  useEffect(() => {
    filtersRef.current = filterQuery;
    const map = mapRef.current;
    if (!map) return;
    setPoiTiles(map, poiTileUrl(filterQuery), clusterColor);
    if (heat) setHeatLayer(map, heatTileUrl(filterQuery), heatRadius);
    void loadInView(map, filterQuery);
  }, [filterQuery, clusterColor, heat, heatRadius, loadInView]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    setHeatLayer(map, heat ? heatTileUrl(filtersRef.current) : null, heatRadius);
    for (const id of ["bf-points", "bf-clusters", "bf-cluster-count"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", heat ? "none" : "visible");
  }, [heat, heatRadius]);

  // Measuring: a line between two clicked points with its great-circle length.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const data: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: [
        ...measurePts.map((p) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: p }, properties: {} })),
        ...(measurePts.length === 2 ? [{ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: measurePts }, properties: {} }] : []),
      ],
    };
    const src = map.getSource("bf-measure") as GeoJSONSource | undefined;
    if (src) src.setData(data);
    else if (map.isStyleLoaded()) {
      map.addSource("bf-measure", { type: "geojson", data });
      map.addLayer({ id: "bf-measure-line", type: "line", source: "bf-measure", paint: { "line-color": "#f0a50f", "line-width": 2.5, "line-dasharray": [2, 1.5] } });
      map.addLayer({ id: "bf-measure-pts", type: "circle", source: "bf-measure", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 6, "circle-color": "#f0a50f", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    }
  }, [measurePts]);

  const onReady = (map: MapLibre) => {
    mapRef.current = map;
    const styles = getComputedStyle(document.documentElement);
    addPoiLayers(map, {
      url: poiTileUrl(filtersRef.current),
      categories,
      clusterColor,
      onPick: (id) => {
        if (!measureRef.current) void pick(id);
      },
      textColor: styles.getPropertyValue("--foreground").trim() || "#121621",
      haloColor: styles.getPropertyValue("--surface").trim() || "#ffffff",
    });
    if (heat) {
      setHeatLayer(map, heatTileUrl(filtersRef.current), heatRadius);
      for (const id of ["bf-points", "bf-clusters", "bf-cluster-count"]) map.setLayoutProperty(id, "visibility", "none");
    }
    let t: ReturnType<typeof setTimeout>;
    const onMove = () => {
      const c = map.getCenter();
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${map.getZoom().toFixed(2)}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}`);
      clearTimeout(t);
      t = setTimeout(() => void loadInView(map, filtersRef.current), 350);
    };
    map.on("moveend", onMove);
    map.on("click", (e) => {
      if (!measureRef.current) return;
      setMeasurePts((pts) => (pts.length >= 2 ? [[e.lngLat.lng, e.lngLat.lat]] : [...pts, [e.lngLat.lng, e.lngLat.lat]]));
    });
    void loadInView(map, filtersRef.current);
    if (initialPlace.current) void pick(initialPlace.current);
  };

  const closePlace = () => {
    setSelected(null);
    marker.current?.remove();
  };
  const toggleCat = (id: number) => setCats((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const distance = measurePts.length === 2 ? haversine({ lon: measurePts[0][0], lat: measurePts[0][1] }, { lon: measurePts[1][0], lat: measurePts[1][1] }) : null;

  return (
    // data-map-screen: the page fills the window and never scrolls ("The map screen" in globals.css). On phones the
    // panel is a sheet along the bottom, so the bottom map controls sit above its folded height (--map-inset-bottom).
    <div data-map-screen className="relative h-[calc(100dvh-4rem)] w-full max-sm:[--map-inset-bottom:calc(7.5rem+env(safe-area-inset-bottom))]">
      <MapCanvas className="h-full w-full" basemaps cooperative={false} defaultBasemap={defaultBasemap} center={initialView?.center} zoom={initialView?.zoom} onReady={onReady}>
        <AnimatePresence>
          {measure && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} role="status" className="glass absolute left-3 right-[3.75rem] top-3 z-10 rounded-2xl px-4 py-2 text-center text-sm shadow-lg sm:left-1/2 sm:right-auto sm:top-4 sm:-translate-x-1/2 sm:rounded-full">
              {distance !== null ? (
                <span><strong className="font-semibold">{formatDistance(distance)}</strong> <span className="text-muted">straight-line distance</span></span>
              ) : (
                <span className="text-muted"><span className="pointer-coarse:hidden">Click</span><span className="hidden pointer-coarse:inline">Tap</span> two points on the map to measure</span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </MapCanvas>

      {/* Panel. Phones: a sheet along the bottom, folded to the search and a row of categories that scrolls sideways;
          the toggle unfolds the view switch, tools and list. From 640px: a card at the top left, always unfolded,
          except on short screens (a phone held sideways), which fold it like a phone. */}
      <div className="pointer-events-none absolute inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-20 flex max-h-[calc(100%-1rem)] flex-col sm:inset-x-auto sm:bottom-auto sm:left-4 sm:top-4 sm:max-h-[calc(100%-2rem)] sm:w-[380px] sm:short:w-[320px]">
        <div className="glass pointer-events-auto flex min-h-0 max-h-[55dvh] flex-col overflow-hidden rounded-2xl shadow-lg sm:max-h-none">
          <div className="space-y-2 border-b border-line/70 p-2 sm:space-y-3 sm:p-3 short:space-y-2 short:p-2">
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                setQuery(q);
                // Put the keyboard away on touch screens, so the filtered map is in view.
                if (window.matchMedia("(pointer: coarse)").matches) (document.activeElement as HTMLElement | null)?.blur();
              }}
              className="flex h-11 items-center gap-1 rounded-xl border border-line bg-surface pl-3 pr-1 focus-within:border-primary"
            >
              <Search className="size-4 shrink-0 text-subtle" />
              <input
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter the map by name…"
                className="h-full min-w-0 flex-1 bg-transparent pl-1 text-sm outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
                aria-label="Filter the map by name"
              />
              {(q || query) && (
                <button type="button" onClick={() => { setQ(""); setQuery(""); }} aria-label="Clear the filter" className="grid size-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground"><X className="size-4" /></button>
              )}
              <button
                type="button"
                onClick={() => setPanelOpen((o) => !o)}
                aria-expanded={panelOpen}
                aria-label={panelOpen ? "Hide the list and map tools" : "Show the list and map tools"}
                title={panelOpen ? "Hide the list and map tools" : "Show the list and map tools"}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-foreground sm:hidden short:grid"
              >
                {/* Points the way the panel unfolds: up from the bottom sheet, down from the card at the top. */}
                <ChevronDown className={cn("size-5 transition-transform", panelOpen ? "sm:short:rotate-180" : "max-sm:rotate-180")} />
              </button>
            </form>
            <div>
              <div className="flex items-center justify-between px-0.5 max-sm:hidden short:hidden">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Categories</p>
                {cats.length > 0 && (
                  <button type="button" onClick={() => setCats([])} className="-my-1.5 rounded-md px-1.5 py-1.5 text-xs font-medium text-primary hover:underline">Clear {cats.length}</button>
                )}
              </div>
              {/* One row that scrolls sideways on phones and short screens; wrapped, with "+N more", elsewhere. */}
              <div role="group" aria-label="Categories" className="-my-1 flex gap-1.5 overflow-x-auto py-1 scrollbar-none max-sm:-mx-2 max-sm:px-2 sm:mt-1 sm:flex-wrap sm:overflow-visible short:mt-0 short:flex-nowrap short:overflow-x-auto">
                {cats.length > 0 && (
                  <button type="button" onClick={() => setCats([])} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-foreground px-3 text-xs font-medium text-background sm:hidden short:inline-flex pointer-coarse:h-9">
                    <X className="size-3.5" /> Clear {cats.length}
                  </button>
                )}
                {visible.map((c, i) => {
                  const on = cats.includes(c.id);
                  const folded = !allCats && i >= COLLAPSED && !on;
                  return (
                    <button key={c.id} type="button" onClick={() => toggleCat(c.id)} aria-pressed={on} title={c.name} className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-all pointer-coarse:h-9 pointer-coarse:px-3", on ? "border-transparent text-white shadow-sm" : "border-line bg-surface text-muted hover:border-line-strong hover:text-foreground", folded && "sm:hidden short:inline-flex")} style={on ? { background: c.color } : undefined}>
                      {!on && <span className="size-2 rounded-full" style={{ background: c.color }} />}
                      {c.short}
                    </button>
                  );
                })}
                {visible.length > COLLAPSED && (
                  <button type="button" onClick={() => setAllCats((v) => !v)} className="inline-flex h-8 shrink-0 items-center rounded-full px-2.5 text-xs font-medium text-primary hover:bg-primary-soft max-sm:hidden short:hidden pointer-coarse:h-9">
                    {allCats ? "Show fewer" : `+${visible.length - COLLAPSED} more`}
                  </button>
                )}
              </div>
            </div>
            <div className={cn("flex items-center gap-2 border-t border-line/70 pt-3 short:pt-2", !panelOpen && "max-sm:hidden short:hidden")}>
              <Segmented<"places" | "density">
                size="sm"
                value={heat ? "density" : "places"}
                onChange={(v) => setHeat(v === "density")}
                options={[
                  { value: "places", label: <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5" /> Places</span>, title: "Show each place" },
                  { value: "density", label: <span className="inline-flex items-center gap-1.5"><Flame className="size-3.5" /> Density</span>, title: "Show where places are concentrated" },
                ]}
              />
              <div className="ml-auto flex items-center gap-1">
                <button type="button" onClick={() => { setMeasure((m) => !m); setMeasurePts([]); }} aria-pressed={measure} title="Measure a distance" aria-label="Measure a distance" className={cn("grid size-8 place-items-center rounded-lg transition-colors pointer-coarse:size-10", measure ? "bg-accent text-ink" : "text-muted hover:bg-surface-muted hover:text-foreground")}>
                  <Ruler className="size-4" />
                </button>
                <Link href="/nearby" title="What's nearby" aria-label="What's nearby" className="grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10">
                  <Navigation className="size-4" />
                </Link>
              </div>
            </div>
          </div>

          <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin", !panelOpen && "max-sm:hidden short:hidden")}>
            <AnimatePresence mode="wait">
              {selected ? (
                <motion.div key={`sel-${selected.id}`} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.22 }} className="p-2.5">
                  <button type="button" onClick={closePlace} className="mb-1 inline-flex min-h-9 items-center rounded-lg px-2 text-xs font-medium text-muted hover:bg-surface-muted hover:text-foreground pointer-coarse:min-h-10">← Back to places in view</button>
                  <PlacePreview place={selected} onClose={closePlace} className="shadow-sm" />
                </motion.div>
              ) : (
                <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-2">
                  {inView === null ? (
                    <p className="px-3 py-6 text-center text-[13px] text-muted">{zoom < 11 ? "Zoom in to list the places in view. Bubbles show how many places are grouped there." : "Loading places…"}</p>
                  ) : inView.items.length === 0 ? (
                    <p className="px-3 py-6 text-center text-[13px] text-muted">No places here match. Try other categories, or move the map.</p>
                  ) : (
                    <>
                      <p className="px-3 pb-1 pt-2 text-xs text-subtle">{formatCompact(inView.total)}{inView.capped ? "+" : ""} places in view</p>
                      <ul>
                        {inView.items.map((p) => (
                          <li key={p.id}>
                            <button type="button" onClick={() => void pick(p.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-muted">
                              <CategoryIcon category={p.category} size="sm" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">{p.name}</span>
                                <span className="block truncate text-xs text-muted">{p.subcategory?.name}{p.address ? ` · ${p.address}` : ""}</span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
