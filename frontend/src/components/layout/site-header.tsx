"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, LayoutDashboard, LogIn, Menu } from "lucide-react";
import { useMe } from "@/components/live/live-provider";
import { Avatar } from "@/components/ui/avatar";
import { Sheet } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Brand } from "./brand";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/directory", label: "Directory" },
  { href: "/map", label: "Map" },
  { href: "/nearby", label: "Nearby" },
  { href: "/insights", label: "Insights" },
  { href: "/areas", label: "Areas" },
];

/**
 * hero: transparent over the top of the dark home hero; dark: dark frosted glass while
 * scrolling over it; light: frosted glass everywhere else. A thin light runs along the
 * bottom edge once the header has a background.
 */
type Tone = "hero" | "dark" | "light";

/** Sticky header of the public site. Signed-in staff get a way back to their dashboard. */
export function SiteHeader() {
  const pathname = usePathname();
  const me = useMe();
  const [tone, setTone] = useState<Tone>(pathname === "/" ? "hero" : "light");
  const [menu, setMenu] = useState(false);
  const ink = tone !== "light";

  useEffect(() => {
    const update = () => {
      const hero = document.querySelector<HTMLElement>("[data-dark-hero]");
      if (!hero) return setTone("light");
      if (window.scrollY <= 24) return setTone("hero");
      setTone(hero.getBoundingClientRect().bottom > 64 ? "dark" : "light");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [pathname]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the phone menu after navigating
  useEffect(() => setMenu(false), [pathname]);

  return (
    <header
      data-print="hide"
      className={cn(
        "sticky top-0 z-40 transition-[background-color,border-color,box-shadow] duration-300",
        tone === "hero" && "border-b border-transparent bg-transparent",
        tone === "dark" && "glass-ink border-x-0 border-t-0 !border-b-white/10 shadow-[0_10px_40px_-12px_rgba(59,102,245,0.45)]",
        tone === "light" && "glass border-x-0 border-t-0 shadow-xs",
      )}
    >
      {tone !== "hero" && <span aria-hidden className="header-glow" />}
      <div className="page flex h-16 items-center gap-6">
        <Brand tone={ink ? "ink" : "default"} size="lg" />
        {/* The full menu from 1024px: at tablet width (768px) the six links, the logo and the buttons don't fit one row. */}
        <nav aria-label="Main" className="hidden flex-1 items-center justify-center gap-1 lg:flex">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                  ink ? (active ? "text-white" : "text-white/70 hover:text-white") : active ? "text-foreground" : "text-muted hover:text-foreground",
                )}
              >
                {item.label}
                {active && <span className={cn("nav-glow absolute inset-x-3.5 -bottom-[1px] h-0.5 rounded-full", ink ? "bg-white [--glowc:rgb(255_255_255/0.7)]" : "bg-primary")} />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1.5 lg:ml-0 [&>*]:shrink-0">
          <ThemeToggle tone={ink ? "ink" : "default"} />
          {me ? (
            <Link
              href="/admin"
              title="Back to your staff dashboard"
              className={cn("glow-ring ml-1 hidden h-9 items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-[13px] font-medium sm:inline-flex", ink ? "text-white [--glow-fill:#0d1530]" : "text-foreground")}
            >
              <Avatar name={me.fullName} src={me.avatarThumbUrl} size={28} />
              <LayoutDashboard className="size-4 opacity-70" />
              Dashboard
            </Link>
          ) : (
            <Link
              href="/login"
              className={cn(
                "ml-1 hidden h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-[background-color,box-shadow] sm:inline-flex",
                ink ? "bg-white text-ink shadow-[0_0_24px_-4px_rgba(255,255,255,0.55)] hover:bg-white/90" : "bg-primary text-primary-foreground shadow-glow hover:bg-primary-hover",
              )}
            >
              <LogIn className="size-4" /> Sign in
            </Link>
          )}
          <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" className={cn("inline-flex size-10 items-center justify-center rounded-full lg:hidden", ink ? "text-white" : "text-muted")}>
            <Menu className="size-5" />
          </button>
        </div>
      </div>

      <Sheet open={menu} onOpenChange={setMenu} title="Menu" side="right">
        <nav className="flex flex-col p-3">
          {me && (
            <Link href="/admin" className="mb-3 flex items-center gap-3 rounded-2xl border border-line bg-surface-muted/60 px-4 py-3">
              <Avatar name={me.fullName} src={me.avatarThumbUrl} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{me.fullName}</span>
                <span className="block text-xs text-primary">Back to dashboard</span>
              </span>
              <ArrowRight className="size-4 text-subtle" />
            </Link>
          )}
          {[...NAV, { href: "/about", label: "About the data" }, { href: "/suggest", label: "Suggest a place" }].map((item) => (
            <Link key={item.href} href={item.href} className={cn("rounded-xl px-4 py-3 text-[15px] font-medium transition-colors hover:bg-surface-muted", pathname === item.href ? "text-primary" : "text-foreground")}>
              {item.label}
            </Link>
          ))}
          {!me && (
            <>
              <div className="my-3 border-t border-line" />
              <Link href="/login" className="flex items-center gap-2 rounded-xl px-4 py-3 text-[15px] font-medium text-primary hover:bg-surface-muted"><LogIn className="size-4" /> Staff sign in</Link>
            </>
          )}
        </nav>
      </Sheet>
    </header>
  );
}
