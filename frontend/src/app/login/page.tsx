import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Building2, MapPin, Map as MapIcon } from "lucide-react";
import { formatNumber } from "@bizfinder/shared/format";
import { GoogleMark } from "@/components/auth/google-mark";
import { LoginGlobe } from "@/components/auth/login-globe";
import { Brand, SiteName } from "@/components/layout/brand";
import { api } from "@/lib/api";
import { getMeta } from "@/lib/meta";
import { cn } from "@/lib/utils";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Staff sign-in", robots: { index: false } };

const DEMO = [
  { role: "Administrator", email: "admin@bizfinder.ph" },
  { role: "Data manager", email: "data@bizfinder.ph" },
  { role: "Reviewer", email: "reviewer@bizfinder.ph" },
  { role: "Analyst", email: "analyst@bizfinder.ph" },
];

function FloatChip({ icon: Icon, value, label, className }: { icon: typeof MapPin; value: string; label: string; className?: string }) {
  return (
    <div className={cn("glass-ink absolute flex animate-float items-center gap-2.5 rounded-2xl py-2.5 pl-2.5 pr-4 shadow-lg", className)}>
      <span className="grid size-8 place-items-center rounded-xl bg-accent/15 text-accent"><Icon className="size-4" /></span>
      <span>
        <span className="num block text-sm font-semibold leading-tight text-white">{value}</span>
        <span className="block text-[11px] text-ink-muted">{label}</span>
      </span>
    </div>
  );
}

/** Why "Continue with Google" didn't sign someone in (the backend sends them back with ?error=google_…). */
const GOOGLE_ERRORS: Record<string, string> = {
  google_not_linked: "This Google account isn't connected to a staff account yet. Sign in with your email and password, then connect Google in Settings → My account.",
  google_suspended: "This account is suspended. Contact an administrator.",
  google_cancelled: "Google sign-in was cancelled.",
  google_expired: "Google sign-in took too long. Please try again.",
  google_state: "Google sign-in was started in another browser or tab. Please try again here.",
  google_google: "Google didn't accept the sign-in. Please try again, or sign in with your password.",
  google_token: "Google's answer couldn't be verified. Please try again.",
  google_off: "Sign-in with Google is turned off. Sign in with your email and password.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next: rawNext, error } = await searchParams;
  const next = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/admin";
  const [meta, providers] = await Promise.all([getMeta(), api<{ google: boolean }>("/api/auth/providers").catch(() => ({ google: false }))]);
  const demo = process.env.BIZFINDER_DEMO === "1";
  const errorText = error ? (GOOGLE_ERRORS[error] ?? "Sign-in didn't work. Please try again.") : null;
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.08fr_0.92fr]">
      {/* The globe */}
      <div className="relative hidden overflow-hidden bg-ink text-ink-foreground lg:flex lg:flex-col">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_45%_45%,rgba(59,102,245,0.30),transparent_65%),radial-gradient(ellipse_45%_35%_at_80%_95%,rgba(240,165,15,0.12),transparent_70%)]" />
        <div aria-hidden className="hero-grid absolute inset-0" />
        <div className="relative z-10 flex items-center justify-between px-10 pt-9">
          <Brand tone="ink" size="lg" />
          <Link href="/" className="-my-2 inline-flex items-center gap-1.5 py-2 text-[13px] text-ink-muted transition-colors hover:text-white">
            <ArrowLeft className="size-4" /> Back to the site
          </Link>
        </div>
        <div className="relative flex flex-1 items-center justify-center px-10">
          <LoginGlobe className="max-w-[min(560px,68vh)]" />
          {meta && (
            <>
              <FloatChip icon={MapPin} value={formatNumber(meta.totals.pois)} label="places mapped" className="left-[7%] top-[16%]" />
              <FloatChip icon={Building2} value={formatNumber(meta.totals.citiesCovered)} label="cities & towns" className="right-[6%] top-[42%] [animation-delay:-2.2s]" />
              <FloatChip icon={MapIcon} value={formatNumber(meta.totals.regions)} label="regions" className="bottom-[12%] left-[12%] [animation-delay:-4.1s]" />
            </>
          )}
        </div>
        <div className="relative z-10 px-10 pb-10">
          <p className="font-display text-[34px] italic leading-tight text-white">“Every record traceable, every change explained.”</p>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-muted">The <SiteName /> console: imports, data quality, corrections, analytics and settings in one place.</p>
        </div>
      </div>

      {/* The form */}
      <div className="flex min-h-dvh flex-col">
        <div className="relative overflow-hidden bg-ink px-5 pt-5 lg:hidden">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_50%_90%,rgba(59,102,245,0.35),transparent_70%)]" />
          <div className="relative flex items-center justify-between">
            <Brand tone="ink" />
            <Link href="/" className="-my-2 py-2 text-[13px] text-ink-muted hover:text-white">Back to the site</Link>
          </div>
          <div className="relative mx-auto -mb-24 mt-2 w-64">
            <LoginGlobe />
          </div>
        </div>
        <div className="relative flex flex-1 items-center justify-center bg-background px-4 py-12">
          <div className="w-full max-w-sm animate-[fade-up_0.6s_var(--ease-out)_both]">
            <p className="eyebrow">Staff console</p>
            <h1 className="mt-2 text-[28px] font-semibold tracking-tight">Welcome back</h1>
            <p className="mt-1.5 text-sm text-muted">Sign in with your <SiteName /> staff account.</p>
            {errorText && (
              <p role="alert" className="mt-6 flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-sm text-danger-ink">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {errorText}
              </p>
            )}
            {providers.google && (
              <>
                {/* A full page visit: the browser goes to Google and comes back signed in */}
                <a
                  href={`/api/auth/google/start?mode=login&next=${encodeURIComponent(next)}`}
                  className="mt-8 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-surface text-[15px] font-medium shadow-xs transition-[border-color,box-shadow,background-color] hover:border-line-strong hover:bg-surface-muted hover:shadow-sm"
                >
                  <GoogleMark className="size-5" /> Continue with Google
                </a>
                <div className="mt-6 flex items-center gap-3 text-xs text-subtle" aria-hidden>
                  <span className="h-px flex-1 bg-line" /> or sign in with your email <span className="h-px flex-1 bg-line" />
                </div>
              </>
            )}
            {/* Demo accounts (BIZFINDER_DEMO=1, local only) sign in with one click. */}
            <LoginForm next={next} compact={providers.google} demo={demo ? { password: "BizFinder#2026", accounts: DEMO } : null} />
            <p className="mt-8 text-center text-xs text-subtle">Staff access only. Activity is recorded in the audit log.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
