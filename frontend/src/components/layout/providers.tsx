"use client";

import { MotionConfig } from "motion/react";
import { Tooltip } from "radix-ui";
import { Toaster } from "sonner";
import type { SiteBranding } from "@bizfinder/shared/types";
import { LiveProvider } from "@/components/live/live-provider";
import { CookieBanner, CookieSettings } from "./cookie-consent";

export function Providers({ branding, children }: { branding: SiteBranding; children: React.ReactNode }) {
  return (
    <LiveProvider branding={branding}>
      <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 260, damping: 30 }}>
        <Tooltip.Provider delayDuration={250}>{children}</Tooltip.Provider>
        {/* On every page (public site, sign-in, console) until the visitor answers. */}
        <CookieBanner />
        <CookieSettings />
        <Toaster
          position="bottom-right"
          closeButton
          toastOptions={{
            classNames: {
              toast: "!rounded-xl !border-line !bg-surface !text-foreground !shadow-lg",
              description: "!text-muted",
            },
          }}
        />
      </MotionConfig>
    </LiveProvider>
  );
}
