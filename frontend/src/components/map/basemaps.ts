import type { FilterSpecification, SourceSpecification, StyleSpecification } from "maplibre-gl";

/**
 * Basemaps that need no API key: OpenFreeMap vector styles (a clean data map
 * that follows light/dark mode, and a detailed street map) and Esri World
 * Imagery for satellite views.
 */
export type BasemapId = "default" | "streets" | "satellite";

export const BASEMAPS: { id: BasemapId; label: string }[] = [
  { id: "default", label: "Map" },
  { id: "streets", label: "Streets" },
  { id: "satellite", label: "Satellite" },
];

export const STYLE_LIGHT = process.env.NEXT_PUBLIC_MAP_STYLE_LIGHT || "https://tiles.openfreemap.org/styles/positron";
export const STYLE_DARK = process.env.NEXT_PUBLIC_MAP_STYLE_DARK || "https://tiles.openfreemap.org/styles/dark";
export const STYLE_STREETS = process.env.NEXT_PUBLIC_MAP_STYLE_STREETS || "https://tiles.openfreemap.org/styles/liberty";
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";

function satellite(): StyleSpecification {
  const raster = (path: string, attribution?: string): SourceSpecification => ({
    type: "raster", tiles: [`${ESRI}/${path}/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, ...(attribution ? { attribution } : {}),
  });
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      imagery: raster("World_Imagery", "Imagery © Esri, Maxar, Earthstar Geographics"),
      labels: raster("Reference/World_Boundaries_and_Places"),
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#0e1214" } },
      { id: "imagery", type: "raster", source: "imagery" },
      { id: "labels", type: "raster", source: "labels" },
    ],
  };
}

export function styleFor(id: BasemapId, dark: boolean): string | StyleSpecification {
  if (id === "satellite") return satellite();
  if (id === "streets") return STYLE_STREETS;
  return dark ? STYLE_DARK : STYLE_LIGHT;
}

export const styleKey = (id: BasemapId, dark: boolean) => (id === "default" ? `default:${dark ? "dark" : "light"}` : id);

const COMPARE = new Set(["<", "<=", ">", ">="]);
function nullSafe(expr: unknown): unknown {
  if (!Array.isArray(expr)) return expr;
  const [op, a, b] = expr;
  if (typeof op === "string" && COMPARE.has(op) && expr.length === 3) {
    const far = op.startsWith("<") ? 1e9 : -1e9;
    const wrap = (side: unknown, other: unknown, fallback: number) => (Array.isArray(side) && side[0] === "get" && typeof other === "number" ? ["coalesce", side, fallback] : side);
    return [op, wrap(a, b, far), wrap(b, a, -far)];
  }
  return expr.map(nullSafe);
}

/** OpenFreeMap styles compare properties many features lack; a fallback keeps the result without console errors. */
export function nullSafeFilters(style: StyleSpecification): StyleSpecification {
  return { ...style, layers: style.layers.map((l) => ("filter" in l && l.filter ? { ...l, filter: nullSafe(l.filter) as FilterSpecification } : l)) };
}

/** The visitor's pick is remembered as the "basemap" preference (lib/cookie-consent.ts). */
export const isBasemapId = (v: unknown): v is BasemapId => BASEMAPS.some((b) => b.id === v);

/** The servers a visitor's browser loads the map from, for the cookie policy. */
export function mapHosts(): string[] {
  const hosts = new Set<string>();
  for (const url of [STYLE_LIGHT, STYLE_DARK, STYLE_STREETS, GLYPHS, ESRI]) {
    try {
      hosts.add(new URL(url).hostname);
    } catch {
      // Not a full URL (a style on the site itself): nothing outside to name.
    }
  }
  return [...hosts];
}
