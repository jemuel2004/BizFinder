"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { formatCompact, formatNumber } from "@bizfinder/shared/format";
import type { HeroMap as HeroData } from "@bizfinder/shared/types";
import { CATEGORY_ICONS } from "@/components/poi/category-icon";
import { getJson } from "@/lib/client";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------------------------------
 * Shared state: the quick-search chip being hovered lights up its places on the map.
 * ---------------------------------------------------------------------------------------- */

const HeroContext = createContext<{ chip: string | null; setChip: (k: string | null) => void }>({ chip: null, setChip: () => {} });

export function HeroProvider({ children }: { children: React.ReactNode }) {
  const [chip, setChip] = useState<string | null>(null);
  const value = useMemo(() => ({ chip, setChip }), [chip]);
  return <HeroContext.Provider value={value}>{children}</HeroContext.Provider>;
}

export function HeroChips({ chips }: { chips: { key: string; label: string; href: string }[] }) {
  const { chip, setChip } = useContext(HeroContext);
  return (
    <div className="mt-3 flex flex-wrap gap-2" onMouseLeave={() => setChip(null)}>
      {chips.map((c) => (
        <Link
          key={c.key}
          href={c.href}
          onMouseEnter={() => setChip(c.key)}
          onFocus={() => setChip(c.key)}
          onBlur={() => setChip(null)}
          className={cn(
            "rounded-full border px-3 py-1.5 text-[13px] transition-all duration-300 hover:-translate-y-0.5",
            chip === c.key ? "border-accent/60 bg-accent/15 text-white shadow-[0_0_24px_-6px_rgba(246,183,60,0.6)]" : "border-white/12 bg-white/[0.06] text-white/80 hover:border-white/25 hover:text-white",
          )}
        >
          {c.label}
        </Link>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------
 * The map
 * ---------------------------------------------------------------------------------------- */

const BOUNDS = { minLon: 116.7, maxLon: 126.7, minLat: 4.5, maxLat: 21.2 };
const LAT_STRETCH = 1.04; // equirectangular, lightly stretched: close to Mercator at these latitudes
const REVEAL_S = 1.2;
const PING_EVERY_MS = 2800;
const PING_LIFE_MS = 2600;

type Prepared = {
  data: HeroData;
  w: Float32Array; // 0..1, log share of the busiest cell
  seed: Float32Array;
  grid: Map<string, number>;
  chipW: Record<string, Float32Array>;
  densest: number;
};

function prepare(data: HeroData): Prepared {
  const n = data.points.length;
  const w = new Float32Array(n);
  const seed = new Float32Array(n);
  const grid = new Map<string, number>();
  const lmax = Math.log1p(data.max || 1);
  data.points.forEach(([lon, lat, count], i) => {
    w[i] = Math.log1p(count) / lmax;
    seed[i] = Math.random();
    grid.set(`${Math.floor(lon / data.cell)}:${Math.floor(lat / data.cell)}`, i);
  });
  const chipW: Record<string, Float32Array> = {};
  for (const [key, c] of Object.entries(data.chips)) {
    const arr = new Float32Array(n);
    const top = Math.log1p(Math.max(1, ...c.cells.map(([, v]) => v)));
    for (const [i, v] of c.cells) arr[i] = Math.max(0.12, Math.log1p(v) / top);
    chipW[key] = arr;
  }
  let densest = 0;
  data.regions.forEach((r, i) => {
    if (r.count > data.regions[densest].count) densest = i;
  });
  return { data, w, seed, grid, chipW, densest };
}

type Ping = { i: number; at: number; x: number; y: number };

export function HeroMap({ className }: { className?: string }) {
  const { chip } = useContext(HeroContext);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [hoverRegion, setHoverRegion] = useState<number | null>(null);
  const [ping, setPing] = useState<Ping | null>(null);
  const kickRef = useRef<() => void>(() => {});
  const live = useRef({ chip, hoverRegion });
  useEffect(() => {
    live.current = { chip, hoverRegion };
  });

  useEffect(() => {
    let alive = true;
    getJson<HeroData>("/api/insights/heromap").then((d) => alive && setPrepared(prepare(d))).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Drawing loop.
  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    if (!el || !box || !prepared) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const { data, w, seed, chipW } = prepared;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const n = data.points.length;
    const px = new Float32Array(n);
    const py = new Float32Array(n);
    let dpr = 1;
    let r0 = 2;
    let glow: HTMLCanvasElement | null = null;
    let raf = 0;
    let visible = true;
    const start = performance.now();
    let focus = 0; // 0..1 easing toward any highlight
    let chipMix = 0;
    let lastChip: string | null = null;
    let lastRegion: number | null = null;
    let pings: Ping[] = [];
    let nextPing = start + (reduce ? Infinity : REVEAL_S * 1000 + 900);
    let pingCursor = Math.floor(Math.random() * Math.max(1, data.pings.length));

    const project = (lon: number, lat: number) => {
      const W = el.width;
      const H = el.height;
      const lonSpan = BOUNDS.maxLon - BOUNDS.minLon;
      const latSpan = (BOUNDS.maxLat - BOUNDS.minLat) * LAT_STRETCH;
      const scale = Math.min(W / lonSpan, H / latSpan);
      const ox = (W - lonSpan * scale) / 2;
      const oy = (H - latSpan * scale) / 2;
      return { x: ox + (lon - BOUNDS.minLon) * scale, y: oy + (BOUNDS.maxLat - lat) * scale * LAT_STRETCH, scale };
    };

    const layout = () => {
      const rect = el.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(rect.width * dpr));
      el.height = Math.max(1, Math.round(rect.height * dpr));
      let scale = 1;
      data.points.forEach(([lon, lat], i) => {
        const p = project(lon, lat);
        px[i] = p.x;
        py[i] = p.y;
        scale = p.scale;
      });
      r0 = Math.max(1.1 * dpr, scale * data.cell * 0.36);
      // The warm glow under the busiest places, drawn once per size.
      glow = document.createElement("canvas");
      glow.width = el.width;
      glow.height = el.height;
      const g = glow.getContext("2d")!;
      g.globalCompositeOperation = "lighter";
      for (let i = 0; i < n; i++) {
        if (w[i] < 0.6) continue;
        const k = (w[i] - 0.6) / 0.4;
        const rad = r0 * (3 + 11 * k ** 1.4);
        const grad = g.createRadialGradient(px[i], py[i], 0, px[i], py[i], rad);
        grad.addColorStop(0, `rgba(255, 170, 60, ${0.05 + 0.14 * k})`);
        grad.addColorStop(1, "rgba(255, 170, 60, 0)");
        g.fillStyle = grad;
        g.fillRect(px[i] - rad, py[i] - rad, rad * 2, rad * 2);
      }
    };

    // Dots (and the chip highlight) live on their own layer, redrawn only while something changes;
    // every frame just composites glow + dots + ping rings.
    let dots: HTMLCanvasElement | null = null;
    let dotsStale = true;
    const renderDots = (t: number, c: string | null, hr: number | null, activeChip: string | null) => {
      if (!dots || dots.width !== el.width || dots.height !== el.height) {
        dots = document.createElement("canvas");
        dots.width = el.width;
        dots.height = el.height;
      }
      const d = dots.getContext("2d")!;
      d.clearRect(0, 0, dots.width, dots.height);
      drawDots(d, t, c, hr, activeChip);
    };

    const draw = (now: number) => {
      raf = 0;
      if (!visible) return;
      const t = reduce ? 99 : (now - start) / 1000;
      const { chip: c, hoverRegion: hr } = live.current;
      const target = c || hr !== null ? 1 : 0;
      if (c && c !== lastChip) lastChip = c;
      if (hr !== lastRegion) {
        lastRegion = hr;
        dotsStale = true;
      }
      const prevFocus = focus;
      const prevMix = chipMix;
      focus += (target - focus) * (reduce ? 1 : 0.18);
      chipMix += ((c ? 1 : 0) - chipMix) * (reduce ? 1 : 0.18);
      if (Math.abs(focus - target) < 0.003) focus = target;
      if (Math.abs(chipMix - (c ? 1 : 0)) < 0.003) chipMix = c ? 1 : 0;
      const revealing = t < REVEAL_S + 0.4;
      if (revealing || focus !== prevFocus || chipMix !== prevMix) dotsStale = true;
      if (dotsStale) {
        renderDots(t, c, hr, chipMix > 0 ? (c ?? lastChip) : null);
        dotsStale = false;
      }

      ctx.clearRect(0, 0, el.width, el.height);
      // 1. Glow (fades in after the sweep; dims while something is highlighted).
      const glowIn = Math.min(1, Math.max(0, (t - REVEAL_S * 0.6) / 0.9));
      if (glow && glowIn > 0) {
        ctx.globalAlpha = glowIn * (1 - 0.75 * focus);
        ctx.drawImage(glow, 0, 0);
        ctx.globalAlpha = 1;
      }
      if (dots) ctx.drawImage(dots, 0, 0);
      // Live pings on real places.
      if (!reduce && now >= nextPing && data.pings.length && !c && hr === null) {
        const p = data.pings[pingCursor % data.pings.length];
        const pos = project(p.lon, p.lat);
        const created = { i: pingCursor % data.pings.length, at: now, x: pos.x / dpr, y: pos.y / dpr };
        pingCursor++;
        pings.push(created);
        setPing(created);
        nextPing = now + PING_EVERY_MS;
      }
      pings = pings.filter((p) => now - p.at < PING_LIFE_MS);
      for (const p of pings) {
        const k = (now - p.at) / PING_LIFE_MS;
        for (const lag of [0, 0.22]) {
          const kk = Math.max(0, k - lag) / (1 - lag);
          if (kk <= 0) continue;
          ctx.strokeStyle = `rgba(255, 204, 112, ${0.85 * (1 - kk)})`;
          ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath();
          ctx.arc(p.x * dpr, p.y * dpr, (3 + 22 * kk) * dpr, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(255, 220, 150, 0.95)";
        ctx.beginPath();
        ctx.arc(p.x * dpr, p.y * dpr, 2.6 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      const settling = focus !== target || chipMix !== (c ? 1 : 0);
      // Keep animating while revealing, settling or pinging; otherwise sleep until something changes.
      if (revealing || settling || glowIn < 1 || (!reduce && data.pings.length > 0)) raf = requestAnimationFrame(draw);
    };

    function drawDots(ctx: CanvasRenderingContext2D, t: number, c: string | null, hr: number | null, activeChip: string | null) {
      const latSpan = BOUNDS.maxLat - BOUNDS.minLat;
      for (let i = 0; i < n; i++) {
        const [, lat, , region] = data.points[i];
        const delay = ((BOUNDS.maxLat - lat) / latSpan) * REVEAL_S * 0.82 + seed[i] * 0.18;
        const reveal = Math.min(1, Math.max(0, (t - delay) / 0.32));
        if (reveal <= 0) continue;
        const wi = w[i];
        let a = (0.42 + 0.58 * wi) * reveal;
        let rgb = wi > 0.8 ? "255, 204, 112" : wi > 0.5 ? "184, 204, 255" : "120, 150, 240";
        if (focus > 0.01) {
          if (hr !== null && !c) {
            if (region === hr) {
              a = Math.min(1, a * (1 + 0.6 * focus));
              if (wi <= 0.8) rgb = "214, 226, 255";
            } else a *= 1 - 0.72 * focus;
          } else a *= 1 - 0.8 * chipMix;
        }
        const r = r0 * (0.68 + 0.9 * wi);
        ctx.fillStyle = `rgba(${rgb}, ${a})`;
        ctx.beginPath();
        ctx.arc(px[i], py[i], r, 0, Math.PI * 2);
        ctx.fill();
      }
      // 3. The hovered chip: only those places, in one accent colour.
      if (activeChip && chipMix > 0.01 && chipW[activeChip]) {
        const cw = chipW[activeChip];
        for (let i = 0; i < n; i++) {
          const v = cw[i];
          if (!v) continue;
          const r = r0 * (0.7 + 1.05 * v);
          if (v > 0.55) {
            ctx.fillStyle = `rgba(255, 184, 77, ${0.16 * chipMix * v})`;
            ctx.beginPath();
            ctx.arc(px[i], py[i], r * 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = `rgba(255, 190, 90, ${(0.4 + 0.6 * v) * chipMix})`;
          ctx.beginPath();
          ctx.arc(px[i], py[i], r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const kick = () => {
      dotsStale = true;
      if (!raf && visible) raf = requestAnimationFrame(draw);
    };
    kickRef.current = kick;
    layout();
    kick();

    const ro = new ResizeObserver(() => {
      layout();
      kick();
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && document.visibilityState === "visible";
      kick();
    });
    io.observe(el);
    const onVis = () => {
      visible = document.visibilityState === "visible";
      kick();
    };
    document.addEventListener("visibilitychange", onVis);

    // Region under the pointer: the nearest cell within two cells' distance.
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * el.width;
      const y = ((e.clientY - rect.top) / rect.height) * el.height;
      const p0 = project(BOUNDS.minLon, BOUNDS.maxLat);
      const lon = BOUNDS.minLon + (x - p0.x) / p0.scale;
      const lat = BOUNDS.maxLat - (y - p0.y) / (p0.scale * LAT_STRETCH);
      const ix = Math.floor(lon / data.cell);
      const iy = Math.floor(lat / data.cell);
      let best = -1;
      let bestD = Infinity;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -2; dy <= 2; dy++) {
          const i = prepared.grid.get(`${ix + dx}:${iy + dy}`);
          if (i === undefined) continue;
          const d = (px[i] - x) ** 2 + (py[i] - y) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
      const region = best >= 0 ? data.points[best][3] : -1;
      setHoverRegion(region >= 0 ? region : null);
      kick();
    };
    const onLeave = () => {
      setHoverRegion(null);
      kick();
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);

    // A small tilt toward the cursor (the info card moves at a different depth).
    const section = box.closest("section");
    const fine = window.matchMedia("(pointer: fine)").matches;
    const onTilt = (e: PointerEvent) => {
      const rect = box.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / (rect.width * 0.9)));
      const ny = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / (rect.height * 0.9)));
      box.style.setProperty("--tilt-x", `${(-ny * 3.2).toFixed(2)}deg`);
      box.style.setProperty("--tilt-y", `${(nx * 4.2).toFixed(2)}deg`);
      box.style.setProperty("--shift-x", `${(nx * -10).toFixed(1)}px`);
      box.style.setProperty("--shift-y", `${(ny * -8).toFixed(1)}px`);
    };
    const onTiltEnd = () => {
      for (const v of ["--tilt-x", "--tilt-y"]) box.style.setProperty(v, "0deg");
      for (const v of ["--shift-x", "--shift-y"]) box.style.setProperty(v, "0px");
    };
    if (!reduce && fine && section) {
      section.addEventListener("pointermove", onTilt);
      section.addEventListener("pointerleave", onTiltEnd);
    }

    return () => {
      cancelAnimationFrame(raf);
      kickRef.current = () => {};
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      section?.removeEventListener("pointermove", onTilt);
      section?.removeEventListener("pointerleave", onTiltEnd);
    };
  }, [prepared]);

  // Wake the drawing loop when a chip or region is highlighted (it sleeps when nothing moves).
  useEffect(() => {
    kickRef.current();
  }, [chip, hoverRegion]);

  const data = prepared?.data;
  const card = !data
    ? null
    : chip && data.chips[chip]
      ? { key: `chip:${chip}`, eyebrow: "Showing", title: chipLabel(chip), detail: `${formatNumber(data.chips[chip].total)} places across the country` }
      : hoverRegion !== null
        ? { key: `r:${hoverRegion}`, eyebrow: "Region", title: data.regions[hoverRegion].name, detail: `${formatCompact(data.regions[hoverRegion].count)} places mapped` }
        : { key: "densest", eyebrow: "Densest area", title: data.regions[prepared!.densest].name, detail: `${formatCompact(data.regions[prepared!.densest].count)} places mapped` };
  const pingPlace = ping && data ? data.pings[ping.i] : null;
  const PingIcon = pingPlace ? (CATEGORY_ICONS[pingPlace.icon] ?? CATEGORY_ICONS["map-pin"]) : null;

  return (
    <div ref={stage} className={cn("hero-stage relative", className)}>
      <div className="hero-tilt absolute inset-0">
        <canvas ref={canvas} aria-hidden className={cn("size-full transition-opacity duration-700", prepared ? "opacity-100" : "opacity-0")} />
        {/* The label of the latest ping, next to it */}
        <AnimatePresence>
          {pingPlace && ping && !chip && hoverRegion === null && PingIcon && (
            <motion.div
              key={ping.at}
              initial={{ opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.35 }}
              className="pointer-events-none absolute z-10 flex max-w-60 -translate-y-full items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-[#0c1330]/80 py-1 pl-1 pr-2.5 text-[11.5px] text-white/90 shadow-lg backdrop-blur-md"
              style={{ left: ping.x + 10, top: ping.y - 8 }}
            >
              <span className="grid size-5 place-items-center rounded-full" style={{ background: pingPlace.color }}>
                <PingIcon className="size-3 text-white" strokeWidth={2.4} />
              </span>
              <span className="truncate"><span className="font-medium text-white">{pingPlace.kind}</span> · {pingPlace.place}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Info card, over the Pacific east of Luzon, clear of the islands */}
      {card && (
        <div className="hero-card glass-ink absolute right-0 top-[7%] w-56 rounded-2xl p-4 shadow-lg">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={card.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">{card.eyebrow}</p>
              <p className="mt-1 text-sm font-semibold text-white">{card.title}</p>
              <p className="mt-0.5 text-xs text-ink-muted">{card.detail}</p>
            </motion.div>
          </AnimatePresence>
          <p className="mt-3 border-t border-white/10 pt-2.5 text-[11px] leading-relaxed text-ink-muted/80">
            Brighter dots hold more places. Hover a region, or one of the popular categories, to light it up.
          </p>
        </div>
      )}
    </div>
  );
}

function chipLabel(key: string) {
  return { hospitals: "Hospitals", schools: "Schools", restaurants: "Restaurants", banks: "Banks", hotels: "Hotels", "city-halls": "City halls" }[key] ?? key;
}
