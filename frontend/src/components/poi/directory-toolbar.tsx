"use client";

import Link from "next/link";
import { useState } from "react";
import { Download, LayoutGrid, List, Map as MapIcon, SlidersHorizontal } from "lucide-react";
import { SORT_LABELS, SORTS, type SortKey } from "@bizfinder/shared/constants";
import { Sheet } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/bits";
import { buttonClass } from "@/components/ui/button";
import { toast } from "sonner";
import { useFilterParams } from "./directory-filters";

export function DirectoryToolbar({ sort, view, filters, exportAllowed }: { sort: SortKey; view: "list" | "grid"; filters: React.ReactNode; exportAllowed: boolean }) {
  const { params, set, pending } = useFilterParams();
  const [open, setOpen] = useState(false);
  const qs = params.toString();

  const chooseSort = (s: SortKey) => {
    if (s !== "distance") return set({ sort: s });
    if (!navigator.geolocation) return toast.warning("Your browser can't share a location.");
    navigator.geolocation.getCurrentPosition(
      (pos) => set({ sort: "distance", lat: pos.coords.latitude.toFixed(5), lon: pos.coords.longitude.toFixed(5) }),
      () => toast.warning("Location access is blocked", { description: "Allow location for this site to sort by distance." }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setOpen(true)} className={buttonClass("secondary", "md", "lg:hidden")}>
        <SlidersHorizontal /> Filters
      </button>
      <label className="sr-only" htmlFor="sort">Sort</label>
      <select
        id="sort"
        value={sort}
        onChange={(e) => chooseSort(e.target.value as SortKey)}
        className="h-10 rounded-xl border border-line bg-surface px-3 pr-8 text-sm shadow-xs outline-none hover:border-line-strong focus:border-primary"
      >
        {SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
      </select>
      <Segmented
        value={view}
        onChange={(v) => set({ view: v === "list" ? null : v }, true)}
        options={[{ value: "list", label: <List />, title: "List" }, { value: "grid", label: <LayoutGrid />, title: "Grid" }]}
      />
      <Link href={`/map${qs ? `?${qs}` : ""}`} className={buttonClass("secondary", "md")}>
        <MapIcon /> <span className="hidden sm:inline">Map view</span>
      </Link>
      {exportAllowed && (
        <div className="flex">
          <a href={`/api/exports/pois.csv${qs ? `?${qs}` : ""}`} className={buttonClass("ghost", "md", "rounded-r-none pr-2")} title="Download these results as CSV">
            <Download /> <span className="hidden sm:inline">CSV</span>
          </a>
          <a href={`/api/exports/pois.geojson${qs ? `?${qs}` : ""}`} className={buttonClass("ghost", "md", "rounded-l-none pl-2")} title="Download as GeoJSON">
            GeoJSON
          </a>
        </div>
      )}
      {pending && <span className="text-xs text-subtle">Updating…</span>}
      <Sheet open={open} onOpenChange={setOpen} title="Filters" side="left">
        <div className="p-5">{filters}</div>
      </Sheet>
    </div>
  );
}
