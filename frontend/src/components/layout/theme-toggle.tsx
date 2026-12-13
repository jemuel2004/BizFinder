"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { applyTheme, setPref } from "@/lib/cookie-consent";
import { cn } from "@/lib/utils";

type Theme = "system" | "light" | "dark";

// The theme shown is <html data-theme> (stamped by the server, changed here or from another tab).
const onThemeChange = (cb: () => void) => {
  window.addEventListener("bizfinder:theme", cb);
  return () => window.removeEventListener("bizfinder:theme", cb);
};
const shownTheme = (): Theme => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
};

/**
 * Cycles system → light → dark. Kept in the preference cookie when the visitor allows preference cookies (then
 * the server renders it), otherwise for this visit.
 */
export function ThemeToggle({ className, tone = "default" }: { className?: string; tone?: "default" | "ink" }) {
  const theme = useSyncExternalStore(onThemeChange, shownTheme, (): Theme => "system");
  const next: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
  const apply = () => {
    const t = next[theme];
    applyTheme(t === "system" ? null : t);
    setPref("theme", t === "system" ? null : t);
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
