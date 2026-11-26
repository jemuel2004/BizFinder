"use client";

import { Megaphone } from "lucide-react";
import { useBranding } from "@/components/live/live-provider";

/** The notice set in Settings → General → Announcement; it appears and changes without a reload. */
export function Announcement() {
  const { announcement } = useBranding();
  if (!announcement) return null;
  return (
    <div data-print="hide" className="relative z-50 animate-fade-in bg-ink text-ink-foreground">
      <p className="page flex items-center justify-center gap-2 py-2 text-center text-[13px]">
        <Megaphone className="size-4 shrink-0 text-accent" />
        {announcement}
      </p>
    </div>
  );
}
