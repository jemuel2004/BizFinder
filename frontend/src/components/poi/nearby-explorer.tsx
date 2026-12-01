"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, LocateFixed, MapPinned, Navigation, Search, X } from "lucide-react";
import { formatDistance, formatNumber } from "@bizfinder/shared/format";
import type { AreaDetail, Category, NearbyResult, PoiDetail, PoiSummary } from "@bizfinder/shared/types";
import { LazyNearbyMap } from "@/components/map/lazy";
import type { LocateHandle } from "@/components/map/map-canvas";
import { Button } from "@/components/ui/button";
import { getJson, toQuery } from "@/lib/client";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";
import { OpenNowClient } from "./open-now";
import { PlacePreview } from "./place-preview";
import { useSuggest } from "./use-suggest";

const radiusLabel = (km: number) => (km < 1 ? `${km * 1000} m` : `${km} km`);

export function NearbyExplorer({ categories, initial, defaultKm, maxKm }: { categories: Category[]; initial: { lat: number; lon: number } | null; defaultKm: number; maxKm: number }) {
  const [center, setCenter] = useState(initial);
  const [km, setKm] = useState(defaultKm);
  const [cats, setCats] = useState<number[]>([]);
  const [data, setData] = useState<NearbyResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [showSuggest, setShowSuggest] = useState(false);
  const [pickMode, setPickMode] = useState(false);
  const [selected, setSelected] = useState<PoiSummary | null>(null);
  const { items: suggestions } = useSuggest(q);
  const locateRef = useRef<LocateHandle | null>(null);
  const mapCard = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!center) return;
    setLoading(true);
    try {
      const r = await getJson<NearbyResult>(`/api/pois/nearby${toQuery({ lat: center.lat.toFixed(6), lon: center.lon.toFixed(6), radius: Math.round(km * 1000), cat: cats, limit: 80 })}`);
      setData(r);
      window.history.replaceState(null, "", `/nearby${toQuery({ lat: center.lat.toFixed(5), lon: center.lon.toFixed(5), km })}`);
    } catch {
      // Keep the last results; the proxy already retried a brief outage.
    } finally {
      setLoading(false);
    }
  }, [center, km, cats]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  // Esc leaves pick mode or closes the open card.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pickMode) setPickMode(false);
      else setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickMode]);

  const chooseStart = (p: { lat: number; lon: number }) => {
    setCenter(p);
    setPickMode(false);
    setSelected(null);
  };

  const chooseSuggestion = async (i: number) => {
    const s = suggestions[i];
    setShowSuggest(false);
    setQ(s.name);
    if (s.kind === "poi") {
      const p = await getJson<PoiDetail>(`/api/pois/${s.id}`);
      chooseStart({ lat: p.lat, lon: p.lon });
    } else if (s.kind === "area") {
      const a = await getJson<AreaDetail>(`/api/areas/${s.code}`);
      if (a.center) chooseStart({ lat: a.center[1], lon: a.center[0] });
    }
  };

  const select = (id: number | null) => {
    const p = id ? (data?.items.find((x) => x.id === id) ?? null) : null;
    setSelected(p);
    if (p) document.getElementById(`near-${p.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const countFor = (id: number) => data?.byCategory.find((c) => c.categoryId === id)?.count ?? 0;
  const here = data?.area;

  return (
    <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
      <div className="space-y-4">
        {/* Starting point */}
        <div className="card space-y-4 p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-subtle">Starting point</p>
            <div className="relative mt-2">
              <div className="flex h-11 items-center gap-1 rounded-xl border border-line bg-surface pl-3 pr-1 focus-within:border-primary">
                <Search className="size-4 shrink-0 text-subtle" />
                <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={q} onChange={(e) => { setQ(e.target.value); setShowSuggest(true); }} onBlur={() => setTimeout(() => setShowSuggest(false), 150)} placeholder="Search a place or town…" className="h-full min-w-0 flex-1 bg-transparent pl-1 text-sm outline-none [&::-webkit-search-cancel-button]:hidden" aria-label="Starting point" />
                {q && <button type="button" onClick={() => setQ("")} aria-label="Clear" className="grid size-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground"><X className="size-4" /></button>}
              </div>
              {showSuggest && suggestions.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lg">
                  {suggestions.filter((s) => s.kind !== "subcategory").map((s, i) => (
                    <li key={i}>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void chooseSuggestion(suggestions.indexOf(s))} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-muted pointer-coarse:min-h-11">
                        <MapPinned className="size-4 text-subtle" /> <span className="truncate">{s.name}</span> <span className="truncate text-xs text-subtle">{s.detail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Button variant="soft" size="md" onClick={() => locateRef.current?.locate()}>
                <LocateFixed /> My location
              </Button>
              <Button
                variant={pickMode ? "primary" : "secondary"}
                size="md"
                onClick={() => {
                  setPickMode((m) => !m);
                  // On a phone the map is further down the page: bring it into view to tap the starting point.
                  const map = mapCard.current?.getBoundingClientRect();
                  if (!pickMode && map && (map.top > window.innerHeight - 120 || map.bottom < 120)) mapCard.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
                aria-pressed={pickMode}
              >
                <Crosshair /> {pickMode ? "Picking…" : "Pick on map"}
              </Button>
            </div>
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="radius" className="text-xs font-semibold uppercase tracking-wider text-subtle">Search radius</label>
              <span className="num text-sm font-semibold text-primary">{radiusLabel(km)}</span>
            </div>
            <input id="radius" type="range" min={0.5} max={maxKm} step={0.5} value={km} onChange={(e) => setKm(Number(e.target.value))} className="mt-1 h-7 w-full cursor-pointer accent-[var(--primary)] pointer-coarse:h-10" />
          </div>
        </div>

        {/* Categories */}
        <div className="flex flex-wrap gap-1.5">
          {categories.filter((c) => c.count > 0).map((c) => {
            const on = cats.includes(c.id);
            const n = countFor(c.id);
            return (
              <button key={c.id} type="button" aria-pressed={on} onClick={() => setCats((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))} disabled={!!data && n === 0 && !on} className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-all disabled:opacity-40 pointer-coarse:h-9 pointer-coarse:px-3", on ? "border-transparent text-white" : "border-line bg-surface text-muted hover:text-foreground")} style={on ? { background: c.color } : undefined}>
                {!on && <span className="size-2 rounded-full" style={{ background: c.color }} />}
                {c.short}
                {data && <span className={cn("num", on ? "text-white/80" : "text-subtle")}>{formatNumber(n)}</span>}
              </button>
            );
          })}
        </div>

        {/* Results */}
        {!center ? (
          <div className="card p-6 text-center text-sm text-muted">
            <Navigation className="mx-auto mb-3 size-6 text-primary" />
            Use your location, search a place or town, or press <strong className="font-medium text-foreground">Pick on map</strong> and click where you want to start.
          </div>
        ) : (
          <div className="card overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <p className="text-sm">
                <span className="num font-semibold">{formatNumber(data?.total ?? 0)}</span> places within {radiusLabel(km)}
                {loading && <span className="ml-2 text-xs text-subtle">Updating…</span>}
              </p>
              {here?.city && <p className="mt-0.5 text-xs text-muted">Near {[here.barangay?.name && `Brgy. ${here.barangay.name}`, here.city.name].filter(Boolean).join(", ")}</p>}
            </div>
            <ul className="max-h-[52dvh] divide-y divide-line overflow-y-auto scrollbar-thin">
              {data?.items.map((p) => {
                const active = selected?.id === p.id;
                return (
                  <li key={p.id} id={`near-${p.id}`}>
                    <button type="button" onClick={() => setSelected(active ? null : p)} aria-pressed={active} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors", active ? "bg-primary-soft/70" : "hover:bg-surface-muted")}>
                      <CategoryIcon category={p.category} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.name}</span>
                        <span className="block truncate text-xs text-muted">{p.subcategory?.name}{p.address ? ` · ${p.address}` : ""}</span>
                        <OpenNowClient hours={p.openingHours} className="mt-0.5" />
                      </span>
                      <span className="num shrink-0 text-xs font-medium text-primary-ink">{formatDistance(p.distanceM)}</span>
                    </button>
                  </li>
                );
              })}
              {data && data.items.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted">Nothing mapped here yet for these categories. Try a bigger radius.</li>}
            </ul>
          </div>
        )}
      </div>

      <div ref={mapCard} className="card relative h-[64dvh] overflow-hidden short:h-[85dvh] lg:sticky lg:top-24 lg:h-[calc(100dvh-8rem)]">
        <LazyNearbyMap
          className="h-full w-full"
          center={center}
          radiusM={km * 1000}
          items={data?.items ?? []}
          selectedId={selected?.id ?? null}
          pickMode={pickMode}
          onPickCenter={chooseStart}
          onSelect={select}
          locateRef={locateRef}
        >
          <AnimatePresence>
            {pickMode && (
              <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} role="status" className="glass absolute left-3 right-[3.75rem] top-3 z-10 flex items-center gap-2 rounded-2xl py-1.5 pl-3 pr-1.5 text-[13px] shadow-lg sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:rounded-full sm:pl-4">
                <Crosshair className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 sm:whitespace-nowrap"><span className="pointer-coarse:hidden">Click</span><span className="hidden pointer-coarse:inline">Tap</span> the map to set the starting point</span>
                <button type="button" onClick={() => setPickMode(false)} className="min-h-8 shrink-0 rounded-full px-3 text-xs font-medium text-muted hover:bg-surface-muted hover:text-foreground pointer-coarse:min-h-9">Cancel</button>
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {selected && !pickMode && (
              <PlacePreview
                key={selected.id}
                place={selected}
                compact
                onClose={() => setSelected(null)}
                // Never taller than the map: on a small or sideways phone the card scrolls inside it.
                className="absolute bottom-3 left-3 z-10 max-h-[calc(100%-1.5rem)] w-[min(360px,calc(100%-1.5rem))] overflow-y-auto overscroll-contain"
              />
            )}
          </AnimatePresence>
        </LazyNearbyMap>
      </div>
    </div>
  );
}
