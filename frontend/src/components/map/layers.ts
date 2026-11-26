import type { ExpressionSpecification, Map as MapLibre, MapMouseEvent, VectorTileSource } from "maplibre-gl";
import type { Category } from "@bizfinder/shared/types";

const origin = () => (typeof window === "undefined" ? "" : window.location.origin);

export function poiTileUrl(query: string) {
  return `${origin()}/api/tiles/pois/{z}/{x}/{y}${query ? `?${query}` : ""}`;
}
export function heatTileUrl(query: string) {
  return `${origin()}/api/tiles/heat/{z}/{x}/{y}${query ? `?${query}` : ""}`;
}
export function areaTileUrl(level: string, query: string) {
  return `${origin()}/api/tiles/areas/${level}/{z}/{x}/{y}${query ? `?${query}` : ""}`;
}

export function categoryColor(categories: Pick<Category, "id" | "color">[]): ExpressionSpecification {
  const pairs = categories.flatMap((c) => [c.id, c.color]);
  return pairs.length ? (["match", ["get", "cat"], ...pairs, "#868E96"] as unknown as ExpressionSpecification) : ["literal", "#868E96"];
}

const COUNT_LABEL: ExpressionSpecification = [
  "case",
  [">=", ["get", "count"], 10000], ["concat", ["to-string", ["round", ["/", ["get", "count"], 1000]]], "K"],
  [">=", ["get", "count"], 1000], ["concat", ["to-string", ["/", ["round", ["/", ["get", "count"], 100]], 10]], "K"],
  ["to-string", ["get", "count"]],
];

/**
 * Places from /api/tiles/pois: grouped bubbles (count > 1) and single places.
 * `clusterColor` is the brand blue, or the category color when one is selected.
 */
export function addPoiLayers(map: MapLibre, opts: { url: string; categories: Category[]; clusterColor: string; onPick: (id: number) => void; textColor: string; haloColor: string }) {
  if (map.getSource("bf-pois")) return;
  map.addSource("bf-pois", { type: "vector", tiles: [opts.url], minzoom: 4, maxzoom: 16 });
  map.addLayer({
    id: "bf-clusters",
    type: "circle",
    source: "bf-pois",
    "source-layer": "pois",
    filter: [">", ["get", "count"], 1],
    paint: {
      "circle-color": opts.clusterColor,
      "circle-opacity": 0.9,
      "circle-radius": ["interpolate", ["linear"], ["get", "count"], 2, 10, 25, 13, 250, 17, 2500, 22, 25000, 26],
      "circle-stroke-width": 2.5,
      "circle-stroke-color": "rgba(255,255,255,0.75)",
    },
  });
  map.addLayer({
    id: "bf-cluster-count",
    type: "symbol",
    source: "bf-pois",
    "source-layer": "pois",
    filter: [">", ["get", "count"], 1],
    layout: { "text-field": COUNT_LABEL, "text-font": ["Noto Sans Bold"], "text-size": 11.5, "text-allow-overlap": true },
    paint: { "text-color": "#ffffff" },
  });
  map.addLayer({
    id: "bf-points",
    type: "circle",
    source: "bf-pois",
    "source-layer": "pois",
    filter: ["==", ["get", "count"], 1],
    paint: {
      "circle-color": categoryColor(opts.categories),
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 3.5, 13, 5.5, 17, 8.5],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 15, 2.2],
      "circle-stroke-color": "#ffffff",
    },
  });
  map.addLayer({
    id: "bf-labels",
    type: "symbol",
    source: "bf-pois",
    "source-layer": "pois",
    minzoom: 15.5,
    filter: ["==", ["get", "count"], 1],
    layout: {
      "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11.5, "text-offset": [0, 1.15],
      "text-anchor": "top", "text-max-width": 9, "text-optional": true,
    },
    paint: { "text-color": opts.textColor, "text-halo-color": opts.haloColor, "text-halo-width": 1.4 },
  });

  const enter = () => (map.getCanvas().style.cursor = "pointer");
  const leave = () => (map.getCanvas().style.cursor = "");
  for (const id of ["bf-clusters", "bf-points"]) {
    map.on("mouseenter", id, enter);
    map.on("mouseleave", id, leave);
  }
  map.on("click", "bf-points", (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
    const id = Number(e.features?.[0]?.properties.id);
    if (id) opts.onPick(id);
  });
  map.on("click", "bf-clusters", (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
    map.easeTo({ center: e.lngLat, zoom: Math.min(map.getZoom() + 2.2, 17), duration: 650 });
  });
}

export function setPoiTiles(map: MapLibre, url: string, clusterColor: string) {
  (map.getSource("bf-pois") as VectorTileSource | undefined)?.setTiles([url]);
  if (map.getLayer("bf-clusters")) map.setPaintProperty("bf-clusters", "circle-color", clusterColor);
}

/** Density heatmap on the sequential blue ramp (one hue, light to dark), weighted by log count. */
export function setHeatLayer(map: MapLibre, url: string | null, radius = 22) {
  if (!url) {
    if (map.getLayer("bf-heat")) map.removeLayer("bf-heat");
    if (map.getSource("bf-heat")) map.removeSource("bf-heat");
    return;
  }
  if (map.getSource("bf-heat")) {
    (map.getSource("bf-heat") as VectorTileSource).setTiles([url]);
    return;
  }
  map.addSource("bf-heat", { type: "vector", tiles: [url], minzoom: 4, maxzoom: 16 });
  map.addLayer(
    {
      id: "bf-heat",
      type: "heatmap",
      source: "bf-heat",
      "source-layer": "heat",
      paint: {
        "heatmap-weight": ["interpolate", ["linear"], ["ln", ["+", 1, ["get", "count"]]], 0, 0, 1, 0.25, 4, 0.7, 8, 1],
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 12, 1.4],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 5, radius * 0.6, 12, radius * 1.3, 16, radius * 2],
        "heatmap-opacity": 0.82,
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(204,227,253,0)", 0.15, "#cce3fd", 0.35, "#84b9f3", 0.55, "#338ced", 0.75, "#1b64be", 1, "#0e3d7e"],
      },
    },
    map.getLayer("bf-clusters") ? "bf-clusters" : undefined,
  );
}

const AREA_LAYERS = ["bf-area-fill", "bf-area-line", "bf-area-hover", "bf-area-glow", "bf-area-sel"];
const NONE: ExpressionSpecification = ["==", ["get", "code"], "__none__"];
const wired = new WeakSet<MapLibre>();

/**
 * Choropleth of an administrative level, shaded by records per 100 km² on the sequential ramp,
 * with a hover outline and a glowing outline for the selected area (see setAreaSelection).
 */
export function setAreaLayer(map: MapLibre, opts: { level: string; url: string; breaks: number[]; colors: string[]; line: string; onPick?: (code: string, name: string) => void } | null) {
  for (const id of AREA_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource("bf-areas")) map.removeSource("bf-areas");
  if (!opts) return;
  map.addSource("bf-areas", { type: "vector", tiles: [opts.url], minzoom: 4, maxzoom: 14 });
  const steps: (string | number)[] = [opts.colors[0]];
  opts.breaks.forEach((b, i) => steps.push(b, opts.colors[i + 1]));
  const base = { source: "bf-areas", "source-layer": "areas" } as const;
  map.addLayer({
    id: "bf-area-fill",
    type: "fill",
    ...base,
    paint: {
      "fill-color": ["case", ["==", ["get", "count"], 0], "rgba(160,160,160,0.18)", ["step", ["coalesce", ["get", "density"], 0], ...steps] as unknown as ExpressionSpecification],
      "fill-opacity": 0.78,
      "fill-opacity-transition": { duration: 450, delay: 0 },
    },
  });
  map.addLayer({ id: "bf-area-line", type: "line", ...base, paint: { "line-color": opts.line, "line-width": 0.6 } });
  map.addLayer({ id: "bf-area-hover", type: "line", ...base, filter: NONE, paint: { "line-color": "#ffffff", "line-width": 1.6, "line-opacity": 0.85 } });
  map.addLayer({ id: "bf-area-glow", type: "line", ...base, filter: NONE, paint: { "line-color": "#ffc861", "line-width": 9, "line-blur": 6, "line-opacity": 0.85 } });
  map.addLayer({ id: "bf-area-sel", type: "line", ...base, filter: NONE, paint: { "line-color": "#fff3d6", "line-width": 2.2 } });
  const pick = opts.onPick;
  if (pick && !wired.has(map)) {
    // Registered once per map; the layer ids stay the same when the level or category changes.
    wired.add(map);
    map.on("click", "bf-area-fill", (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
      const p = e.features?.[0]?.properties;
      if (p) areaPick.get(map)?.(String(p.code), String(p.name));
    });
    map.on("mousemove", "bf-area-fill", (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
      map.getCanvas().style.cursor = "pointer";
      const code = e.features?.[0]?.properties.code;
      if (map.getLayer("bf-area-hover")) map.setFilter("bf-area-hover", ["==", ["get", "code"], String(code ?? "__none__")]);
    });
    map.on("mouseleave", "bf-area-fill", () => {
      map.getCanvas().style.cursor = "";
      if (map.getLayer("bf-area-hover")) map.setFilter("bf-area-hover", NONE);
    });
  }
  if (pick) areaPick.set(map, pick);
}
const areaPick = new WeakMap<MapLibre, (code: string, name: string) => void>();

/**
 * Lights up one area: it keeps its colour while the others fade back, with a warm glowing outline
 * that pulses once. The view does not move. Pass null to clear.
 */
export function setAreaSelection(map: MapLibre, code: string | null, pulse = true) {
  if (!map.getLayer("bf-area-fill")) return;
  const match: ExpressionSpecification = code ? ["==", ["get", "code"], code] : NONE;
  map.setPaintProperty("bf-area-fill", "fill-opacity", code ? ["case", match, 0.95, 0.2] : 0.78);
  map.setFilter("bf-area-glow", match);
  map.setFilter("bf-area-sel", match);
  if (!code || !pulse || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const start = performance.now();
  const step = (now: number) => {
    if (!map.getLayer("bf-area-glow")) return;
    const k = Math.min(1, (now - start) / 1100);
    const ease = 1 - (1 - k) ** 3;
    map.setPaintProperty("bf-area-glow", "line-width", 26 - 17 * ease);
    map.setPaintProperty("bf-area-glow", "line-opacity", 0.25 + 0.6 * ease);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
