"use client";

import Link from "next/link";
import { useId } from "react";
import { useBranding } from "@/components/live/live-provider";
import { cn } from "@/lib/utils";
import { LogoImage } from "./logo-image";

/**
 * The site's mark: the logo uploaded in Settings → General, or the built-in mark (a map pin
 * whose head is a compass dot). It follows the current logo while the page is open; pass
 * `logoUrl` (or null for the built-in mark) to show a specific one, as the logo editor does.
 */
export function BrandMark({ className, logoUrl }: { className?: string; logoUrl?: string | null }) {
  const branding = useBranding();
  const src = logoUrl === undefined ? branding.logoThumbUrl : logoUrl;
  if (src) {
    return (
      <LogoImage key={src} src={src} className={cn("size-8 shrink-0 rounded-[9px] object-contain", className)}>
        <BuiltInMark className={className} />
      </LogoImage>
    );
  }
  return <BuiltInMark className={className} />;
}

function BuiltInMark({ className }: { className?: string }) {
  // Each mark has its own gradient id: a shared one would vanish wherever the first copy is hidden (print, phones).
  const gradient = `bf-g${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8 shrink-0", className)}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b66f5" />
          <stop offset="1" stopColor="#1a36a8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gradient})`} />
      <path d="M16 6.5c-4.4 0-7.5 3.2-7.5 7.3 0 5.1 6.1 10.4 6.9 11.1.35.3.85.3 1.2 0 .8-.7 6.9-6 6.9-11.1 0-4.1-3.1-7.3-7.5-7.3Z" fill="#fff" />
      <circle cx="16" cy="13.8" r="3.1" fill="#f0a50f" />
    </svg>
  );
}

/** The site's current name, for text in server-rendered parts of the page. */
export function SiteName() {
  return <>{useBranding().siteName}</>;
}

const BRAND_SIZES = {
  md: { gap: "gap-2.5", mark: "size-9 rounded-[10px]", text: "text-[18px]" },
  lg: { gap: "gap-3", mark: "size-11 rounded-xl", text: "text-[21px]" },
};

export function Brand({ name, tone = "default", size = "md", className, href = "/" }: {
  name?: string; tone?: "default" | "ink"; size?: keyof typeof BRAND_SIZES; className?: string; href?: string;
}) {
  const branding = useBranding();
  const label = name ?? branding.siteName;
  const s = BRAND_SIZES[size];
  return (
    <Link href={href} className={cn("group inline-flex shrink-0 items-center", s.gap, className)} aria-label={`${label} home`}>
      <BrandMark className={cn(s.mark, "shadow-[0_6px_18px_-6px_rgba(35,73,214,0.55)] transition-transform duration-500 group-hover:rotate-[-6deg] group-hover:scale-105")} />
      <span className={cn("font-semibold tracking-tight", s.text, tone === "ink" ? "text-white" : "text-foreground")}>{label}</span>
    </Link>
  );
}
