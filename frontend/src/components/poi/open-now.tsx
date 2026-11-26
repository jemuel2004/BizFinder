"use client";

import { useEffect, useState } from "react";
import { openState, parseOpeningHours } from "@bizfinder/shared/opening-hours";
import { cn } from "@/lib/utils";

/** "Open until 9:00 PM" / "Opens at 8:00 AM", worked out in the browser so it stays current. */
export function OpenNowClient({ hours, className }: { hours: string | null; className?: string }) {
  const [label, setLabel] = useState<{ open: boolean; label: string } | null>(null);
  useEffect(() => {
    const week = parseOpeningHours(hours);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- computed from the visitor's clock after mount
    setLabel(week ? openState(week) : null);
  }, [hours]);
  if (!label) return null;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", label.open ? "text-success-ink" : "text-muted", className)}>
      <span className={cn("size-1.5 rounded-full", label.open ? "bg-success" : "bg-subtle")} />
      {label.label}
    </span>
  );
}
