import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatCompact, formatNumber } from "@bizfinder/shared/format";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

type Tone = "neutral" | "primary" | "accent" | "success" | "warning" | "serious" | "danger";
const tones: Record<Tone, string> = {
  neutral: "bg-surface-muted text-muted border-line",
  primary: "bg-primary-soft text-primary-ink border-transparent",
  accent: "bg-accent-soft text-accent-ink border-transparent",
  success: "bg-success-soft text-success-ink border-transparent",
  warning: "bg-warning-soft text-warning-ink border-transparent",
  serious: "bg-serious-soft text-serious-ink border-transparent",
  danger: "bg-danger-soft text-danger-ink border-transparent",
};

export function Badge({ tone = "neutral", className, children, ...rest }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium [&_svg]:size-3.5", tones[tone], className)} {...rest}>
      {children}
    </span>
  );
}

/** label · value · optional note. Values stay in the UI sans with proportional figures. */
export function StatTile({ label, value, note, icon, tone, href, className }: { label: string; value: number | string; note?: React.ReactNode; icon?: React.ReactNode; tone?: "default" | "warning" | "danger" | "success"; href?: string; className?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-muted">{label}</span>
        {icon && <span className={cn("grid size-8 place-items-center rounded-lg [&_svg]:size-4", tone === "warning" ? "bg-warning-soft text-warning-ink" : tone === "danger" ? "bg-danger-soft text-danger-ink" : tone === "success" ? "bg-success-soft text-success-ink" : "bg-primary-soft text-primary-ink")}>{icon}</span>}
      </div>
      <div className="mt-2 text-[28px] font-semibold leading-none tracking-tight" title={typeof value === "number" ? formatNumber(value) : undefined}>
        {typeof value === "number" ? (value >= 100_000 ? formatCompact(value) : formatNumber(value)) : value}
      </div>
      {note && <div className="mt-2 text-xs text-subtle">{note}</div>}
    </>
  );
  const cls = cn("card block p-4 transition-all duration-300", href && "hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md", className);
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function EmptyState({ icon, title, children, action, className }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong px-6 py-14 text-center", className)}>
      {icon && <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-surface-muted text-muted [&_svg]:size-6">{icon}</div>}
      <h3 className="text-base font-semibold">{title}</h3>
      {children && <div className="mt-1.5 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Progress({ value, className, tone = "primary", indeterminate }: { value: number; className?: string; tone?: "primary" | "success" | "danger" | "warning"; indeterminate?: boolean }) {
  const color = { primary: "bg-primary", success: "bg-success", danger: "bg-danger", warning: "bg-warning" }[tone];
  return (
    <div className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken", indeterminate && "indeterminate", className)} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      {!indeterminate && <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", color)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />}
    </div>
  );
}

export function Pagination({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const nums: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) nums.push(p);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  const item = "inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm transition-colors pointer-coarse:h-10 pointer-coarse:min-w-10";
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-1">
      {page > 1 ? <Link href={href(page - 1)} className={cn(item, "text-muted hover:bg-surface-muted")} aria-label="Previous page"><ChevronLeft className="size-4" /></Link> : <span className={cn(item, "text-subtle/50")}><ChevronLeft className="size-4" /></span>}
      {nums.map((n, i) =>
        n === "…" ? <span key={`e${i}`} className="px-1 text-subtle">…</span> : (
          <Link key={n} href={href(n)} aria-current={n === page ? "page" : undefined} className={cn(item, n === page ? "bg-foreground font-medium text-background" : "text-muted hover:bg-surface-muted")}>
            {n}
          </Link>
        ),
      )}
      {page < pages ? <Link href={href(page + 1)} className={cn(item, "text-muted hover:bg-surface-muted")} aria-label="Next page"><ChevronRight className="size-4" /></Link> : <span className={cn(item, "text-subtle/50")}><ChevronRight className="size-4" /></span>}
    </nav>
  );
}

/** A compact segmented control (view switches, levels). */
export function Segmented<T extends string>({ value, options, onChange, className, size = "md" }: { value: T; options: { value: T; label: React.ReactNode; title?: string }[]; onChange: (v: T) => void; className?: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" className={cn("inline-flex rounded-xl border border-line bg-surface-muted p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-[10px] font-medium transition-all duration-200 [&_svg]:size-4",
            size === "sm" ? "h-7 px-2.5 text-xs pointer-coarse:h-9 pointer-coarse:px-3" : "h-8 px-3 text-[13px] pointer-coarse:h-10",
            value === o.value ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cn("inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}
