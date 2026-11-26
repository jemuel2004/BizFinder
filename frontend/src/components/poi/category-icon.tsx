import {
  Banknote, BedDouble, Briefcase, Bus, Camera, Church, Fuel, GraduationCap, HeartPulse, Landmark, MapPin, Shield, ShoppingBag, Trees, Users, Utensils,
  type LucideIcon,
} from "lucide-react";
import { createElement } from "react";
import type { CategoryRef } from "@bizfinder/shared/types";
import { alpha, cn } from "@/lib/utils";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  utensils: Utensils, "shopping-bag": ShoppingBag, "heart-pulse": HeartPulse, "graduation-cap": GraduationCap, landmark: Landmark,
  shield: Shield, banknote: Banknote, "bed-double": BedDouble, camera: Camera, bus: Bus, fuel: Fuel, trees: Trees, church: Church,
  briefcase: Briefcase, users: Users, "map-pin": MapPin,
};

export const iconFor = (name: string | null | undefined): LucideIcon => (name && CATEGORY_ICONS[name]) || MapPin;

/** A category's icon on a tinted tile (identity = icon + name; color supports, never carries alone). */
export function CategoryIcon({ category, size = "md", className }: { category: Pick<CategoryRef, "icon" | "color"> | null; size?: "sm" | "md" | "lg"; className?: string }) {
  const color = category?.color ?? "#868E96";
  const box = { sm: "size-7 rounded-lg [&_svg]:size-3.5", md: "size-10 rounded-xl [&_svg]:size-[18px]", lg: "size-12 rounded-2xl [&_svg]:size-5" }[size];
  return (
    <span className={cn("inline-grid shrink-0 place-items-center", box, className)} style={{ background: alpha(color, 0.12), color }}>
      {/* The icon components are module-level constants; createElement picks one without defining a component during render. */}
      {createElement(iconFor(category?.icon), { strokeWidth: 2 })}
    </span>
  );
}

/** Small dot + label used in lists and chips. */
export function CategoryDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: color, boxShadow: `0 0 0 3px ${alpha(color, 0.16)}` }} />;
}
