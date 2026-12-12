"use client";

import { useId, useState } from "react";
import { Check, CircleCheck, Copy } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/bits";
import { Toggle } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** Pieces shared by the sections of Settings → Accounts & security. */

export type Status = { tone: "success" | "warning" | "neutral" | "primary"; label: string };

/** The top of a section: what it is, and whether it is on. */
export function PanelHeader({ icon, title, status, plainIcon, children }: { icon: React.ReactNode; title: string; status?: Status; plainIcon?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-b border-line px-4 py-4 sm:px-5">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl [&_svg]:size-[18px]", plainIcon ? "border border-line bg-white" : "bg-primary-soft text-primary-ink")}>{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold leading-tight">
          {title}
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
        </h3>
        {children && <div className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">{children}</div>}
      </div>
    </div>
  );
}

/**
 * A numbered step that turns into a check mark once it is done. On phones its content takes the full width
 * under the title (the indent would cost 40px of a 320px screen); from sm it lines up with the title.
 */
export function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3 px-4 py-5 sm:gap-x-3.5 sm:px-5">
      <span aria-hidden className={cn("grid size-7 place-items-center rounded-full text-xs font-semibold", done ? "bg-success-soft text-success-ink" : "bg-primary-soft text-primary-ink")}>
        {done ? <Check className="size-4" /> : n}
      </span>
      {/* py-1: the first line of the title sits level with the 28px circle. */}
      <h4 className="py-1 text-sm font-semibold">
        {title}
        {done && <span className="sr-only"> (done)</span>}
      </h4>
      <div className="col-span-2 space-y-3 sm:col-span-1 sm:col-start-2">{children}</div>
    </li>
  );
}

/** A switch with what it does; the whole row can be tapped. */
export function SwitchRow({ label, help, checked, onChange, disabled }: { label: string; help: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const helpId = useId();
  return (
    <label className={cn("flex items-start justify-between gap-4 rounded-xl border border-line p-3.5", disabled ? "cursor-not-allowed" : "cursor-pointer hover:border-line-strong")}>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span id={helpId} className="mt-0.5 block text-xs leading-relaxed text-muted">{help}</span>
      </span>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} label={label} describedBy={helpId} />
    </label>
  );
}

/** What always works, whatever the settings say. */
export function Facts({ title, items }: { title: string; items: React.ReactNode[] }) {
  return (
    <div className="px-4 py-4 sm:px-5">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-subtle">{title}</h4>
      <ul className="mt-2.5 space-y-2">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success-ink" aria-hidden />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A value to paste somewhere else, with a copy button. Shown whole (wrapped), so it can be checked by eye. */
export function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy it by hand", { description: value });
    }
  };
  return (
    <span className="mt-1.5 flex items-center gap-1 rounded-lg border border-line bg-surface py-1 pl-2.5 pr-1">
      <code className="min-w-0 flex-1 break-all py-1 font-mono text-xs leading-5 text-foreground">{value}</code>
      <button
        type="button"
        onClick={() => void copy()}
        className="grid size-8 shrink-0 place-items-center rounded-md text-subtle hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10"
        aria-label={copied ? `${label} copied` : `Copy ${label}`}
      >
        {copied ? <Check className="size-4 text-success-ink" /> : <Copy className="size-4" />}
      </button>
    </span>
  );
}
