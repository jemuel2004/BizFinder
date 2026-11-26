"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function SettingsNav({ sections }: { sections: { title: string; items: { href: string; label: string }[] }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings" className="flex gap-6 overflow-x-auto pb-2 scrollbar-none lg:sticky lg:top-20 lg:flex-col lg:self-start lg:overflow-visible">
      {sections.map((s) => (
        <div key={s.title} className="shrink-0">
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">{s.title}</p>
          <ul className="flex gap-1 lg:flex-col">
            {s.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} aria-current={pathname === i.href ? "page" : undefined} className={cn("block whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors", pathname === i.href ? "bg-primary-soft font-medium text-primary-ink" : "text-muted hover:bg-surface-muted hover:text-foreground")}>
                  {i.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
