"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Cookie } from "lucide-react";
import { Badge } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SwitchRow } from "@/components/ui/switch";
import { closeCookieSettings, describeCookieChoice, openCookieSettings, saveCookieChoice, useCookieChoice, useCookieSettingsOpen } from "@/lib/cookie-consent";
import { cn } from "@/lib/utils";
import { SiteName } from "./brand";

/**
 * Asks once per browser (and again after six months) which cookies the site may keep. It never blocks the page:
 * until someone answers, only essential cookies are used. The two answers are equally easy; the details are one
 * tap away (Cookie settings).
 */
export function CookieBanner() {
  const choice = useCookieChoice();
  const settingsOpen = useCookieSettingsOpen();
  // undefined: still loading (the answer is read in the browser), so nothing shows yet.
  if (choice !== null || settingsOpen) return null;
  return <Banner />;
}

function Banner() {
  const box = useRef<HTMLElement>(null);
  // While it shows, pages get room below their last line to scroll it above the banner (globals.css), so on a
  // small phone nothing (such as the Sign in button) is stuck underneath it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--cookie-banner-space", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--cookie-banner-space");
    };
  }, []);
  return (
    <section
      ref={box}
      aria-label="Cookie consent"
      data-print="hide"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:pb-[calc(1rem+env(safe-area-inset-bottom))]"
    >
      <div className="pointer-events-auto mx-auto flex max-w-3xl animate-fade-up flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-lg sm:flex-row sm:items-end sm:gap-5 sm:p-5 short:gap-2 short:p-3">
        <div className="flex min-w-0 flex-1 gap-3.5">
          <Cookie className="mt-0.5 hidden size-6 shrink-0 text-primary-ink sm:block short:hidden" aria-hidden />
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-snug"><SiteName /> uses cookies</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              Essential cookies keep staff signed in and the site secure. With your permission, preference cookies also remember your theme and map style
              on this device. No advertising or tracking cookies.
            </p>
            {/* On touch screens the padding makes a 40px target; the negative margin keeps the row its height. */}
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] leading-relaxed text-muted">
              <Link href="/cookies" className="link pointer-coarse:-my-2.5 pointer-coarse:py-2.5">Cookie policy</Link>
              <span aria-hidden>·</span>
              <button type="button" onClick={openCookieSettings} className="link pointer-coarse:-my-2.5 pointer-coarse:py-2.5">Cookie settings</button>
            </p>
          </div>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-2">
          <Button size="sm" variant="secondary" onClick={() => saveCookieChoice(false)}>Essential only</Button>
          <Button size="sm" onClick={() => saveCookieChoice(true)}>Accept all</Button>
        </div>
      </div>
    </section>
  );
}

/** Cookie settings: opened from the banner, the site footer, the cookie policy and My account. */
export function CookieSettings() {
  const open = useCookieSettingsOpen();
  const choice = useCookieChoice();
  const [preferences, setPreferences] = useState(false);
  const [shown, setShown] = useState(open);
  // Each time it opens, start from the saved answer.
  if (open !== shown) {
    setShown(open);
    if (open) setPreferences(choice?.preferences ?? false);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) closeCookieSettings();
      }}
      size="sm"
      title="Cookie settings"
      description="Choose which cookies this site may keep on this device. You can change this anytime."
      footer={
        <>
          <Button variant="secondary" onClick={() => saveCookieChoice(false)}>Essential only</Button>
          <Button onClick={() => saveCookieChoice(preferences)}>Save choices</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-4 rounded-xl border border-line p-3.5">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Essential cookies</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-muted">
              Keep staff signed in, protect sign-in and remember this choice. The site can&apos;t work without them.
            </span>
          </span>
          <Badge tone="success" className="shrink-0">Always on</Badge>
        </div>
        <SwitchRow
          label="Preference cookies"
          help="Remember your theme (light or dark) and the map style you picked (Map, Streets or Satellite) on this device. Without them, both reset at every visit."
          checked={preferences}
          onChange={setPreferences}
        />
        <p className="text-xs leading-relaxed text-muted">
          No advertising, analytics or other tracking cookies.{" "}
          <Link href="/cookies" onClick={closeCookieSettings} className="link">Cookie policy</Link>
        </p>
      </div>
    </Dialog>
  );
}

/** Opens Cookie settings (for the footer, the cookie policy and My account). */
export function CookieSettingsButton({ className, children = "Cookie settings" }: { className?: string; children?: React.ReactNode }) {
  return (
    <button type="button" onClick={openCookieSettings} className={className}>
      {children}
    </button>
  );
}

/** The visitor's answer in words; a placeholder while the page is still loading. */
export function CookieChoiceText({ className }: { className?: string }) {
  const choice = useCookieChoice();
  if (choice === undefined) return <span aria-hidden className={cn("inline-block h-4 w-60 max-w-full animate-pulse rounded bg-surface-muted align-middle", className)} />;
  return <span className={className}>{describeCookieChoice(choice)}</span>;
}
