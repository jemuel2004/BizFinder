"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { MapPinned, Search, Tags } from "lucide-react";
import { AREA_LEVEL_LABELS } from "@bizfinder/shared/constants";
import { cn } from "@/lib/utils";
import { CategoryDot } from "./category-icon";
import { suggestionHref, useSuggest } from "./use-suggest";

/** The large search field (home hero, directory), with live suggestions. */
export function SearchBox({ defaultValue = "", placeholder = "Search hospitals, schools, restaurants…", tone = "default", size = "lg", className, action = "/directory", extraParams }: {
  defaultValue?: string; placeholder?: string; tone?: "default" | "ink"; size?: "md" | "lg"; className?: string; action?: string; extraParams?: Record<string, string>;
}) {
  const router = useRouter();
  const [q, setQ] = useState(defaultValue);
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(-1);
  const { items } = useSuggest(q);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();
  const open = focus && q.trim().length >= 2 && items.length > 0;

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (active >= 0 && items[active]) return router.push(suggestionHref(items[active]));
    const params = new URLSearchParams(extraParams);
    if (q.trim()) params.set("q", q.trim());
    else params.delete("q");
    router.push(`${action}${params.toString() ? `?${params}` : ""}`);
  };

  return (
    <form onSubmit={submit} role="search" className={cn("relative", className)}>
      <div
        className={cn(
          "flex items-center gap-2 rounded-2xl border transition-[box-shadow,border-color,background-color] duration-300",
          size === "lg" ? "h-[60px] pl-5 pr-2" : "h-12 pl-4 pr-1.5",
          tone === "ink"
            ? "border-white/15 bg-white/95 text-ink shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)] focus-within:bg-white"
            : "border-line bg-surface shadow-sm focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--primary)_14%,transparent)]",
        )}
      >
        <Search className={cn("shrink-0", size === "lg" ? "size-5" : "size-[18px]", tone === "ink" ? "text-[#5a6070]" : "text-subtle")} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(-1);
          }}
          onFocus={() => {
            if (blurTimer.current) clearTimeout(blurTimer.current);
            setFocus(true);
          }}
          onBlur={() => (blurTimer.current = setTimeout(() => setFocus(false), 150))}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(items.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(-1, a - 1));
            } else if (e.key === "Escape") setFocus(false);
          }}
          placeholder={placeholder}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-label="Search places"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          className={cn("h-full min-w-0 flex-1 bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden", size === "lg" ? "text-base" : "text-[15px]", tone === "ink" ? "placeholder:text-[#868b98]" : "placeholder:text-subtle")}
        />
        <button type="submit" className={cn("inline-flex shrink-0 items-center justify-center rounded-xl bg-primary font-medium text-primary-foreground transition-all hover:bg-primary-hover hover:shadow-glow active:scale-[0.97]", size === "lg" ? "h-11 px-5 text-sm" : "h-9 px-4 text-sm")}>
          Search
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.ul
            id={listId}
            role="listbox"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-line bg-surface p-1.5 text-left text-foreground shadow-lg"
          >
            {items.map((s, i) => (
              <li key={i} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <button type="button" onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => router.push(suggestionHref(s))} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left", i === active && "bg-surface-muted")}>
                  {s.kind === "poi" ? <CategoryDot color={s.color ?? "#868E96"} className="mx-1" /> : s.kind === "area" ? <MapPinned className="size-4 text-accent" /> : <Tags className="size-4 text-subtle" />}
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-medium">{s.name}</span>
                    <span className="ml-2 text-muted">{s.kind === "area" ? AREA_LEVEL_LABELS[s.level] : s.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </form>
  );
}
