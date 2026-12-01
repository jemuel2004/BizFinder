"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Theme = "system" | "light" | "dark";

/** Cycles system → light → dark, saved in a cookie so the server renders the right theme. */
export function ThemeToggle({ className, tone = "default" }: { className?: string; tone?: "default" | "ink" }) {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the server-stamped theme once
    setTheme(t === "light" || t === "dark" ? t : "system");
  }, []);
  const next: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
  const apply = () => {
    const t = next[theme];
    setTheme(t);
    if (t === "system") {
      delete document.documentElement.dataset.theme;
      document.cookie = "bizfinder_theme=; path=/; max-age=0; samesite=lax";
    } else {
      document.documentElement.dataset.theme = t;
      document.cookie = `bizfinder_theme=${t}; path=/; max-age=31536000; samesite=lax`;
    }
    window.dispatchEvent(new Event("bizfinder:theme"));
  };
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label = theme === "system" ? "Theme: follows your device" : theme === "light" ? "Theme: light" : "Theme: dark";
  return (
    <button
      type="button"
      onClick={apply}
      aria-label={`${label}. Change theme`}
      title={label}
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors pointer-coarse:size-10",
        tone === "ink" ? "text-ink-muted hover:bg-white/10 hover:text-white" : "text-muted hover:bg-surface-muted hover:text-foreground",
        className,
      )}
    >
      <Icon className="size-[18px]" strokeWidth={1.8} />
    </button>
  );
}

/** True when the page is currently dark (system or chosen); updates live. */
export function useIsDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const read = () => {
      const t = document.documentElement.dataset.theme;
      setDark(t ? t === "dark" : mq.matches);
    };
    read();
    mq.addEventListener("change", read);
    window.addEventListener("bizfinder:theme", read);
    return () => {
      mq.removeEventListener("change", read);
      window.removeEventListener("bizfinder:theme", read);
    };
  }, []);
  return dark;
}
