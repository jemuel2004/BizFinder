"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * A thin progress bar at the top of the page while a navigation is under way.
 * It starts when an internal link is clicked and completes when the new route
 * has rendered (the path or query changed).
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [width, setWidth] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("/api/")) return;
      const next = new URL(href, location.href);
      if (next.pathname === location.pathname && next.search === location.search) return;
      setState("loading");
      setWidth(12);
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(() => setWidth((w) => (w < 85 ? w + (90 - w) * 0.08 : w)), 180);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- completing the bar when the route changed
    setState((s) => (s === "loading" ? "done" : s));
    setWidth(100);
    const t = setTimeout(() => {
      setState("idle");
      setWidth(0);
    }, 420);
    return () => clearTimeout(t);
  }, [pathname, search]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        className="h-full rounded-r-full bg-gradient-to-r from-primary via-[#5b7cff] to-accent shadow-[0_0_10px_var(--primary)]"
        style={{
          width: `${state === "idle" ? 0 : width}%`,
          opacity: state === "idle" ? 0 : state === "done" ? 0 : 1,
          transition: state === "done" ? "width 0.2s ease-out, opacity 0.4s 0.15s" : "width 0.25s ease-out",
        }}
      />
    </div>
  );
}
