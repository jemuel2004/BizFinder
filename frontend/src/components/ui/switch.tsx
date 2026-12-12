"use client";

import { Switch as S } from "radix-ui";
import { cn } from "@/lib/utils";

/** An on/off switch (the same look as the switches in Settings). */
export function Toggle({ checked, onChange, disabled, id, label, describedBy }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; id?: string; label?: string; describedBy?: string }) {
  return (
    <S.Root
      id={id}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      aria-describedby={describedBy}
      onCheckedChange={onChange}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-primary" : "bg-surface-sunken")}
    >
      <S.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-[22px]" />
    </S.Root>
  );
}
