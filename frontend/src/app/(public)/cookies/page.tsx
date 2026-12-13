import type { Metadata } from "next";
import { Cookie } from "lucide-react";
import { SETTINGS } from "@bizfinder/shared/settings";
import { CookieChoiceText, CookieSettingsButton } from "@/components/layout/cookie-consent";
import { mapHosts } from "@/components/map/basemaps";
import { Badge } from "@/components/ui/bits";
import { buttonClass } from "@/components/ui/button";
import { CONSENT_COOKIE, CONSENT_DAYS, PREFS_COOKIE, PREFS_DAYS } from "@/lib/cookies";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = {
  title: "Cookie policy",
  description: "The cookies this site keeps in your browser, what each one is for, and how to change your choice.",
};

type Item = { name: string; kind: "Essential" | "Preferences"; purpose: string; kept: string };

/**
 * Everything the site keeps in the browser. The sign-in cookies come from the API: the session (lib/auth/session.ts),
 * the email code (lib/auth/email-codes.ts, 30 minutes) and the Google check (lib/auth/google.ts, 10 minutes); the
 * other two from lib/cookie-consent.ts. Keep this list in step with them.
 */
export default async function CookiesPage() {
  const meta = await getMeta();
  const site = meta?.settings["site.name"] ?? "BizFinder";
  // On HTTPS the API names its cookies with the __Host- prefix (the same rule as the API: APP_URL starts with https://).
  const host = (process.env.APP_URL ?? "").trim().startsWith("https://") ? "__Host-" : "";
  const sessionDays = SETTINGS["security.sessionDays"].default;
  const cookies: Item[] = [
    {
      name: `${host}bizfinder_session`,
      kind: "Essential",
      purpose: `Keeps staff signed in to the admin console. Set by the ${site} server as HttpOnly, so no script on the page can read it: this protects the account.`,
      kept: `until you sign out, or ${sessionDays} days after signing in (administrators can change this)`,
    },
    {
      name: `${host}bizfinder_code`,
      kind: "Essential",
      purpose: "With two-step sign-in: ties the code sent by email to the browser where the sign-in started.",
      kept: "until the code is used, 30 minutes at most",
    },
    {
      name: "bizfinder_oauth",
      kind: "Essential",
      purpose: "When signing in with Google: checks that Google's answer belongs to the sign-in started in this browser.",
      kept: "until Google answers, 10 minutes at most",
    },
    {
      name: CONSENT_COOKIE,
      kind: "Essential",
      purpose: "Remembers your answer to the cookie banner, so it isn't asked on every page.",
      kept: `${Math.round(CONSENT_DAYS / 30)} months, then you are asked again`,
    },
    {
      name: PREFS_COOKIE,
      kind: "Preferences",
      purpose: "Remembers your theme (light or dark) and the map style you picked (Map, Streets or Satellite). Saved only if you allow preference cookies.",
      kept: `${Math.round(PREFS_DAYS / 365)} year after your last change`,
    },
  ];
  const hosts = mapHosts();

  return (
    <div className="page max-w-3xl py-10 sm:py-14">
      <p className="eyebrow">Cookies</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Cookie policy</h1>
      <p className="mt-4 text-lg leading-relaxed text-muted">The small files {site} keeps in your browser, what each one is for, and how to change your choice.</p>

      <div className="mt-10 grid gap-4">
        <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0">
            <h2 className="font-semibold tracking-tight">Your choice</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted"><CookieChoiceText /></p>
          </div>
          <CookieSettingsButton className={buttonClass("secondary", "md")}>
            <Cookie />
            Cookie settings
          </CookieSettingsButton>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold tracking-tight">Cookies</h2>
          <p className="mt-1 text-sm text-muted">All of them belong to {site} itself (first-party) and are never shared.</p>
          <ul className="mt-4 divide-y divide-line">
            {cookies.map((c) => (
              <li key={c.name} className="py-4 first:pt-0 last:pb-0">
                <p className="flex flex-wrap items-center gap-2">
                  <code className="break-all rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[13px] text-foreground">{c.name}</code>
                  <Badge tone={c.kind === "Essential" ? "success" : "primary"}>{c.kind}</Badge>
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{c.purpose}</p>
                <p className="mt-1 text-xs text-subtle">Kept {c.kept}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold tracking-tight">What {site} doesn&apos;t do</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted marker:text-subtle">
            <li>No advertising, analytics or social media cookies, and no tracking across other websites.</li>
            {hosts.length > 0 && (
              <li>
                The map comes from {hosts.map((h, i) => <span key={h}>{i > 0 && (i === hosts.length - 1 ? " and " : ", ")}<span className="break-all font-mono text-[13px] text-foreground">{h}</span></span>)}: your browser
                contacts them directly to draw it, as with any online map.
              </li>
            )}
            <li>
              You can also delete cookies in your browser&apos;s settings. Deleting the sign-in cookie signs you out; deleting the others resets your
              choice and your preferences.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
