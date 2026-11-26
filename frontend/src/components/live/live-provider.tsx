"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { SessionUser, SiteBranding } from "@bizfinder/shared/types";
import { live } from "@/lib/live";

/**
 * The site's identity (name, logo, announcement) and the signed-in staff member, kept
 * current while pages are open. Changes made here update at once; changes made elsewhere
 * (another tab, another staff member) arrive over the live stream, and the server-rendered
 * parts of the page are refreshed in the background, without a reload.
 */
type LiveContext = {
  branding: SiteBranding;
  /** undefined until known */
  me: SessionUser | null | undefined;
  setBranding: (b: Partial<SiteBranding>) => void;
  setMe: (user: SessionUser | null) => void;
  loadMe: () => void;
};

const Ctx = createContext<LiveContext | null>(null);

const DEFAULT_ICON = "/brand-mark.svg";

export function LiveProvider({ branding: initial, children }: { branding: SiteBranding; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [branding, setBrandingState] = useState(initial);
  const [me, setMeState] = useState<SessionUser | null | undefined>(undefined);
  const meRef = useRef(me);
  const pathRef = useRef(pathname);
  const meLoaded = useRef(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    meRef.current = me;
  }, [me]);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const fetchBranding = useCallback(async () => {
    try {
      const r = await fetch("/api/meta/brand", { cache: "no-store", headers: { accept: "application/json" } });
      if (r.ok) setBrandingState((await r.json()) as SiteBranding);
    } catch {
      // offline: keep what is shown
    }
  }, []);

  const fetchMe = useCallback(async () => {
    meLoaded.current = true;
    try {
      const r = await fetch("/api/auth/session", { cache: "no-store", headers: { accept: "application/json" } });
      if (r.ok) setMeState(((await r.json()) as { user: SessionUser | null }).user);
    } catch {
      // offline: keep what is shown
    }
  }, []);

  /** Re-renders the server parts of the page with fresh data; bursts of events refresh once. */
  const refresh = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 400);
  }, [router]);

  useEffect(() => {
    live.start();
    return live.subscribe((e) => {
      const inConsole = pathRef.current.startsWith("/admin");
      switch (e.type) {
        case "settings_changed":
          void fetchBranding();
          refresh();
          break;
        case "taxonomy_changed":
          refresh();
          break;
        case "user_changed":
          if (meRef.current && e.data.id === meRef.current.id) void fetchMe();
          if (inConsole) refresh();
          break;
        case "session_changed":
          void fetchMe();
          if (inConsole) refresh();
          break;
        case "resync":
          // The API restarted, so events may have been missed: reload what the page shows.
          void fetchBranding();
          void fetchMe();
          refresh();
          break;
        case "pois_changed":
        case "stats_refreshed":
        case "corrections_changed":
          if (inConsole) refresh();
          break;
      }
    });
  }, [fetchBranding, fetchMe, refresh]);

  // The browser tab icon follows the logo.
  const icon = branding.logoThumbUrl;
  const firstIcon = useRef(true);
  useEffect(() => {
    if (firstIcon.current) {
      firstIcon.current = false;
      return;
    }
    const href = icon ?? DEFAULT_ICON;
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
    if (!links.length) {
      const l = document.createElement("link");
      l.rel = "icon";
      document.head.appendChild(l);
    }
    document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach((l) => {
      l.href = href;
      l.type = icon ? "image/webp" : "image/svg+xml";
    });
  }, [icon]);

  const value = useMemo<LiveContext>(
    () => ({
      branding,
      me,
      setBranding: (b) => setBrandingState((cur) => ({ ...cur, ...b })),
      setMe: (u) => {
        meLoaded.current = true;
        setMeState(u);
      },
      loadMe: () => {
        if (!meLoaded.current) void fetchMe();
      },
    }),
    [branding, me, fetchMe],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useLive() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("LiveProvider is missing");
  return ctx;
}

/** The site's name, tagline, announcement and logo, current while the page is open. */
export function useBranding() {
  return useLive().branding;
}

export function useSetBranding() {
  return useLive().setBranding;
}

/**
 * The signed-in staff member, or null. Pass the user the server already loaded (console
 * pages); without it, the session is checked once.
 */
export function useMe(seed?: SessionUser) {
  const { me, setMe, loadMe } = useLive();
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    if (seed) {
      if (seeded.current !== seed.id) {
        seeded.current = seed.id;
        setMe(seed);
      }
    } else {
      loadMe();
    }
  }, [seed, setMe, loadMe]);
  return me ?? seed ?? (me === null ? null : undefined);
}

export function useSetMe() {
  return useLive().setMe;
}
