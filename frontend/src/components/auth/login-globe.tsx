"use client";

import createGlobe from "cobe";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Major cities, as [latitude, longitude], with a marker size. */
const CITIES: { id: string; loc: [number, number]; size: number }[] = [
  { id: "manila", loc: [14.5995, 120.9842], size: 0.032 },
  { id: "cebu", loc: [10.3157, 123.8854], size: 0.026 },
  { id: "davao", loc: [7.1907, 125.4553], size: 0.026 },
  { id: "iloilo", loc: [10.7202, 122.5621], size: 0.02 },
  { id: "bacolod", loc: [10.6765, 122.9509], size: 0.018 },
  { id: "baguio", loc: [16.4023, 120.596], size: 0.018 },
  { id: "cdo", loc: [8.4542, 124.6319], size: 0.02 },
  { id: "zamboanga", loc: [6.9214, 122.079], size: 0.018 },
  { id: "palawan", loc: [9.7392, 118.7353], size: 0.016 },
  { id: "legazpi", loc: [13.1391, 123.7438], size: 0.016 },
  { id: "tacloban", loc: [11.2443, 125.0039], size: 0.016 },
  { id: "laoag", loc: [18.1977, 120.5936], size: 0.014 },
  { id: "gensan", loc: [6.1164, 125.1716], size: 0.016 },
  { id: "tuguegarao", loc: [17.6132, 121.727], size: 0.014 },
];
const ARCS: [number, number][] = [[0, 1], [0, 2], [0, 5], [1, 2], [1, 3], [0, 9], [2, 6], [1, 10], [0, 8], [3, 7]];

/** cobe's rotation that brings a place to the front. */
const facing = (lat: number, lon: number) => ({ phi: Math.PI - ((lon * Math.PI) / 180 - Math.PI / 2), theta: (lat * Math.PI) / 180 });
const PH = facing(12.2, 122.4);

/**
 * A slowly swaying dotted globe facing the Philippines, with pulsing city markers and arcs between
 * them. Drag it to spin; it drifts back to the islands. Still under reduced motion.
 */
export function LoginGlobe({ className }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    const wrap = box.current;
    if (!el || !wrap) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let size = wrap.clientWidth || 480;
    let globe: ReturnType<typeof createGlobe>;
    try {
      globe = createGlobe(el, {
        devicePixelRatio: dpr,
        width: size, // cobe multiplies by devicePixelRatio itself
        height: size,
        phi: PH.phi,
        theta: PH.theta,
        dark: 1,
        diffuse: 1.25,
        mapSamples: 18000,
        mapBrightness: 5.2,
        mapBaseBrightness: 0.04,
        baseColor: [0.2, 0.26, 0.46],
        markerColor: [1, 0.72, 0.28],
        glowColor: [0.2, 0.32, 0.9],
        markers: CITIES.map((c) => ({ location: c.loc, size: c.size, id: c.id })),
        arcs: ARCS.map(([a, b]) => ({ from: CITIES[a].loc, to: CITIES[b].loc })),
        arcColor: [1, 0.78, 0.42],
        arcWidth: 0.7,
        arcHeight: 0.18,
        markerElevation: 0.01,
        opacity: 0.95,
      });
    } catch {
      return; // No WebGL: the gradient background stays.
    }
    const timer = window.setTimeout(() => setReady(true), 60);

    let raf = 0;
    let drag: { x: number; y: number; phi: number; theta: number } | null = null;
    let offPhi = 0;
    let offTheta = 0;
    const start = performance.now();
    const frame = (now: number) => {
      const t = (now - start) / 1000;
      if (!drag) {
        // After a drag, drift back so the Philippines faces the viewer again.
        offPhi *= 0.985;
        offTheta *= 0.97;
      }
      const sway = reduce ? 0 : Math.sin(t * 0.22) * 0.2;
      const nod = reduce ? 0 : Math.sin(t * 0.15) * 0.03;
      globe.update({
        phi: PH.phi + sway + offPhi,
        theta: PH.theta + nod + offTheta,
        markers: CITIES.map((c, i) => ({
          location: c.loc,
          id: c.id,
          size: reduce ? c.size : c.size * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2.1 + i * 0.9))),
        })),
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, phi: offPhi, theta: offTheta };
      el.setPointerCapture(e.pointerId);
      el.style.cursor = "grabbing";
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      offPhi = drag.phi + (e.clientX - drag.x) / 160;
      offTheta = Math.max(-0.6, Math.min(0.6, drag.theta + (e.clientY - drag.y) / 300));
    };
    const up = () => {
      drag = null;
      el.style.cursor = "grab";
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);

    const ro = new ResizeObserver(() => {
      const next = wrap.clientWidth;
      if (!next || Math.abs(next - size) < 2) return;
      size = next;
      globe.update({ width: size, height: size });
    });
    ro.observe(wrap);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (document.visibilityState === "visible") raf = requestAnimationFrame(frame);
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      globe.destroy();
    };
  }, []);

  return (
    <div ref={box} className={cn("relative aspect-square w-full", className)}>
      <div aria-hidden className="absolute inset-[12%] rounded-full bg-[radial-gradient(circle,rgba(59,102,245,0.35),transparent_65%)] blur-2xl" />
      <canvas
        ref={canvas}
        aria-label="A globe turning toward the Philippines"
        role="img"
        className={cn("relative size-full cursor-grab touch-none transition-opacity duration-1000", ready ? "opacity-100" : "opacity-0")}
      />
    </div>
  );
}
