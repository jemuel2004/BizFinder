import Link from "next/link";
import { BadgeCheck, Clock, Globe, Navigation, Phone } from "lucide-react";
import { formatDistance, placePath } from "@bizfinder/shared/format";
import { openState, parseOpeningHours } from "@bizfinder/shared/opening-hours";
import type { PoiSummary } from "@bizfinder/shared/types";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";

export function OpenNow({ hours, className }: { hours: string | null; className?: string }) {
  const week = parseOpeningHours(hours);
  if (!week) return null;
  const s = openState(week);
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", s.open ? "text-success-ink" : "text-muted", className)}>
      <span className={cn("size-1.5 rounded-full", s.open ? "bg-success" : "bg-subtle")} />
      {s.label}
    </span>
  );
}

/** One place in a list or grid. Calm by default: name, type, where, and only the facts it has. */
export function PoiCard({ poi, layout = "list", className }: { poi: PoiSummary; layout?: "list" | "grid"; className?: string }) {
  const has = [poi.phone && { icon: Phone, label: "Phone" }, poi.website && { icon: Globe, label: "Website" }, poi.openingHours && { icon: Clock, label: "Hours" }].filter(Boolean) as { icon: typeof Phone; label: string }[];
  return (
    <Link
      href={placePath(poi)}
      className={cn(
        "card group relative flex gap-4 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md",
        layout === "grid" && "h-full flex-col gap-3",
        className,
      )}
    >
      <CategoryIcon category={poi.category} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug tracking-tight transition-colors group-hover:text-primary">
            <span className="line-clamp-2">{poi.name}</span>
          </h3>
          {poi.verification === "verified" && <BadgeCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-label="Verified" />}
        </div>
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {poi.subcategory?.name ?? poi.category?.name ?? "Place"}
          {poi.area && <span className="text-subtle"> · {poi.area}</span>}
        </p>
        {poi.address && <p className="mt-1.5 line-clamp-1 text-[13px] text-subtle">{poi.address}</p>}
        {(poi.distanceM !== null || has.length > 0 || poi.openingHours) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {poi.distanceM !== null && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-primary-ink">
                <Navigation className="size-3" /> {formatDistance(poi.distanceM)}
              </span>
            )}
            <OpenNow hours={poi.openingHours} />
            {has.filter((h) => h.label !== "Hours").map((h) => (
              <span key={h.label} className="inline-flex items-center gap-1 text-xs text-subtle" title={h.label}>
                <h.icon className="size-3" /> {h.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}
