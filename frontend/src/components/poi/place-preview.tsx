"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { ArrowUpRight, Globe, MapPin, Navigation, Phone, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { formatDistance, placePath, telHref, websiteUrl } from "@bizfinder/shared/format";
import type { PoiSummary } from "@bizfinder/shared/types";
import { buttonClass } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/bits";
import { getJson } from "@/lib/client";
import { alpha, cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";
import { OpenNowClient } from "./open-now";
import { PlacePhoto } from "./place-photo";

export const directionsUrl = (p: { lat: number; lon: number }) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;

async function share(p: PoiSummary) {
  const url = `${window.location.origin}${placePath(p)}`;
  try {
    if (navigator.share) await navigator.share({ title: p.name, text: [p.name, p.area].filter(Boolean).join(" · "), url });
    else {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied", { description: "Paste it anywhere to share this place." });
    }
  } catch {
    // The visitor closed the share sheet.
  }
}

/**
 * A place at a glance, without leaving the map: photo (or satellite view), what and where it is,
 * whether it is open, how to call or visit it, and Directions / View details / Share.
 * Pass `place` when the list already has it; otherwise `id` and it is loaded.
 */
export function PlacePreview({ place, id, onClose, className, distanceM, compact }: {
  place?: PoiSummary | null; id?: number | null; onClose?: () => void; className?: string; distanceM?: number | null; /** A shorter photo, for small maps. */ compact?: boolean;
}) {
  const [loaded, setLoaded] = useState<PoiSummary | null>(null);
  const [error, setError] = useState(false);
  const want = place?.id ?? id ?? null;

  useEffect(() => {
    if (place || !id) return;
    let live = true;
    getJson<PoiSummary>(`/api/pois/${id}`)
      .then((p) => live && setLoaded(p))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [place, id]);

  const p = place ?? (loaded?.id === want ? loaded : null);
  const color = p?.category?.color ?? "#2349d6";
  const site = websiteUrl(p?.website);
  const tel = telHref(p?.phone);
  const dist = distanceM ?? p?.distanceM ?? null;

  return (
    <motion.article
      key={want ?? "none"}
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.985 }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
      className={cn("overflow-hidden rounded-2xl border border-line bg-surface shadow-lg", className)}
      aria-label={p ? p.name : "Place"}
    >
      <div className="relative">
        {p ? (
          <PlacePhoto key={p.id} id={p.id} lat={p.lat} lon={p.lon} color={color} name={p.name} className={cn("w-full", compact ? "aspect-[21/9]" : "aspect-[16/9]")} />
        ) : (
          <Skeleton className={cn("w-full rounded-none", compact ? "aspect-[21/9]" : "aspect-[16/9]")} />
        )}
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2.5 top-2.5 grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition-colors hover:bg-black/65 pointer-coarse:size-10">
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="p-4">
        {error && !p ? (
          <p className="text-sm text-muted">This place couldn&apos;t be loaded. It may have been removed.</p>
        ) : !p ? (
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-full" />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <CategoryIcon category={p.category} size="sm" />
              <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[11.5px] font-medium" style={{ background: alpha(color, 0.12), color }}>
                {p.subcategory?.name ?? p.category?.name ?? "Place"}
              </span>
              {dist !== null && <span className="num ml-auto text-xs font-semibold text-primary-ink">{formatDistance(dist)}</span>}
            </div>
            <h3 className="mt-2.5 text-[17px] font-semibold leading-snug tracking-tight">{p.name}</h3>
            {(p.address || p.area) && (
              <p className="mt-1 flex gap-1.5 text-[13px] leading-relaxed text-muted">
                <MapPin className="mt-[3px] size-3.5 shrink-0 text-subtle" />
                <span>{[p.address, p.area].filter(Boolean).join(", ")}</span>
              </p>
            )}
            <OpenNowClient hours={p.openingHours} className="mt-2" />
            {(tel || site) && (
              <div className="mt-2 border-t border-line pt-2 text-[13px]">
                {tel && (
                  <a href={tel} className="flex min-h-8 items-center gap-2 text-foreground hover:text-primary pointer-coarse:min-h-10">
                    <Phone className="size-3.5 shrink-0 text-subtle" /> {p.phone}
                  </a>
                )}
                {site && (
                  <a href={site} target="_blank" rel="noreferrer nofollow" className="flex min-h-8 min-w-0 items-center gap-2 text-foreground hover:text-primary pointer-coarse:min-h-10">
                    <Globe className="size-3.5 text-subtle" /> <span className="truncate">{site.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</span>
                  </a>
                )}
              </div>
            )}
            {/* On a narrow card Directions takes the first row, and View details stays together with Share. */}
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={directionsUrl(p)} target="_blank" rel="noreferrer" className={buttonClass("primary", "md", "flex-1")}>
                <Navigation className="size-4" /> Directions
              </a>
              <div className="flex flex-1 gap-2">
                <Link href={placePath(p)} className={buttonClass("secondary", "md", "flex-1")}>
                  View details <ArrowUpRight className="size-4" />
                </Link>
                <button type="button" onClick={() => void share(p)} aria-label="Share" title="Share" className={buttonClass("secondary", "icon")}>
                  <Share2 className="size-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </motion.article>
  );
}
