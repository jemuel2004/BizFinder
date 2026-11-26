"use client";

import { useEffect, useState } from "react";
import { MapPinned, X } from "lucide-react";
import { AREA_LEVEL_LABELS, type AreaLevel } from "@bizfinder/shared/constants";
import { getJson } from "@/lib/client";

export type PickedArea = { code: string; name: string; level: AreaLevel };

/** Typeahead over regions, provinces, cities and (optionally) barangays. */
export function AreaPicker({ value, onChange, levels = "region,province,city", placeholder = "Any area" }: { value: PickedArea | null; onChange: (a: PickedArea | null) => void; levels?: string; placeholder?: string }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<(PickedArea & { detail: string | null })[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing for short queries
      setItems([]);
      return;
    }
    const t = setTimeout(() => getJson<{ items: (PickedArea & { detail: string | null })[] }>(`/api/areas/search?q=${encodeURIComponent(q)}&levels=${levels}`).then((r) => setItems(r.items)).catch(() => {}), 180);
    return () => clearTimeout(t);
  }, [q, levels]);
  if (value) {
    return (
      <div className="flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm">
        <MapPinned className="size-4 text-accent" />
        <span className="min-w-0 flex-1 truncate">{value.name} <span className="text-xs text-subtle">{AREA_LEVEL_LABELS[value.level]}</span></span>
        <button type="button" onClick={() => onChange(null)} aria-label="Clear area" className="text-subtle hover:text-foreground"><X className="size-4" /></button>
      </div>
    );
  }
  return (
    <div className="relative">
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder={placeholder} className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-primary" />
      {open && items.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-lg">
          {items.map((a) => (
            <li key={a.code}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange({ code: a.code, name: a.name, level: a.level }); setQ(""); setOpen(false); }} className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-muted">
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-xs text-subtle">{AREA_LEVEL_LABELS[a.level]}{a.detail ? ` · ${a.detail}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
