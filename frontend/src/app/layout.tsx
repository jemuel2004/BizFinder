import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import { cookies } from "next/headers";
import { Suspense } from "react";
import type { SiteBranding } from "@bizfinder/shared/types";
import { Providers } from "@/components/layout/providers";
import { NavProgress } from "@/components/layout/nav-progress";
import { savedTheme } from "@/lib/cookies";
import { getMeta } from "@/lib/meta";
import "@/styles/globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
// Headline accents only (never data or numbers).
const instrument = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument", display: "swap" });

const description = "Search hospitals, schools, restaurants, banks, government offices and 300,000 other places across the Philippines, on a map and in one directory.";

const baseMetadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
  title: { default: "BizFinder · Places across the Philippines", template: "%s · BizFinder" },
  description,
  applicationName: "BizFinder",
  openGraph: { type: "website", siteName: "BizFinder", locale: "en_PH", title: "BizFinder", description },
  twitter: { card: "summary_large_image" },
  formatDetection: { telephone: false },
};

/** The uploaded logo (Settings → General) is also the browser tab icon; otherwise the built-in mark. */
export async function generateMetadata(): Promise<Metadata> {
  const meta = await getMeta();
  const logo = meta?.branding.logoThumbUrl;
  return logo
    ? { ...baseMetadata, icons: { icon: [{ url: logo, type: "image/webp" }], apple: [{ url: meta.branding.logoUrl ?? logo }] } }
    : { ...baseMetadata, icons: { icon: [{ url: "/brand-mark.svg", type: "image/svg+xml" }] } };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f5f1" },
    { media: "(prefers-color-scheme: dark)", color: "#090c13" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Read on the server so the first paint already has the visitor's theme (kept only with preference cookies).
  const jar = await cookies();
  const theme = savedTheme((name) => jar.get(name)?.value);
  const meta = await getMeta();
  const branding: SiteBranding = {
    siteName: meta?.settings["site.name"] ?? "BizFinder",
    tagline: meta?.settings["site.tagline"] ?? "",
    announcement: meta?.settings["site.announcement"] ?? "",
    logoUrl: meta?.branding.logoUrl ?? null,
    logoThumbUrl: meta?.branding.logoThumbUrl ?? null,
  };
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      data-theme={theme}
      className={`${geist.variable} ${geistMono.variable} ${instrument.variable}`}
      suppressHydrationWarning
    >
      {/* Browser extensions (Grammarly, password managers, translators) add attributes to <body> before React
          loads; suppressHydrationWarning keeps those from being reported as hydration errors (attributes only). */}
      <body suppressHydrationWarning className="min-h-dvh bg-background font-sans text-[15px] leading-relaxed text-foreground antialiased">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <Providers branding={branding}>{children}</Providers>
      </body>
    </html>
  );
}
