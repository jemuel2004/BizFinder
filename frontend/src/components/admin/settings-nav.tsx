"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function SettingsNav({ sections }: { sections: { title: string; items: { href: string; label: string }[] }[] }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);

  // Below lg the menu is a strip that scrolls sideways, and the open page can be far to the right (Accounts &
  // security is sixth). Center its link in the strip, so it shows with its neighbours. Only the strip scrolls,
  // never the page.
  useEffect(() => {
    const strip = nav.current;
    const link = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !link || strip.scrollWidth <= strip.clientWidth) return;
    const box = strip.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    strip.scrollLeft += item.left - box.left - (box.width - item.width) / 2;
  }, [pathname]);

  return (
    <nav ref={nav} aria-label="Settings" className="flex gap-6 overflow-x-auto pb-2 scrollbar-none lg:sticky lg:top-20 lg:flex-col lg:self-start lg:overflow-visible">
      {sections.map((s) => (
        <div key={s.title} className="shrink-0">
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">{s.title}</p>
          <ul className="flex gap-1 lg:flex-col">
            {s.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} aria-current={pathname === i.href ? "page" : undefined} className={cn("block whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors pointer-coarse:py-2.5", pathname === i.href ? "bg-primary-soft font-medium text-primary-ink" : "text-muted hover:bg-surface-muted hover:text-foreground")}>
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
