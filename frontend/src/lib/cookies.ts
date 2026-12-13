/**
 * The cookies the website itself keeps, shared by the server (the root layout reads the theme, the cookie policy
 * lists them) and the browser (lib/cookie-consent.ts writes them). The sign-in cookies are different: the API sets
 * them as HttpOnly, so no script can read them.
 */

/** The visitor's answer to the cookie banner. Essential: without it the banner would ask on every page. */
export const CONSENT_COOKIE = "bizfinder_consent";
/** Preferences (theme, the map's style), kept only when the visitor allows preference cookies. */
export const PREFS_COOKIE = "bizfinder_prefs";
/** Where the theme was kept before the cookie banner: still read until the visitor answers it, then removed. */
export const LEGACY_THEME_COOKIE = "bizfinder_theme";

export const CONSENT_DAYS = 180; // then the banner asks again
export const PREFS_DAYS = 365;

export type Theme = "light" | "dark";
export const isTheme = (v: unknown): v is Theme => v === "light" || v === "dark";

/** The saved theme, or undefined to follow the device. `get` reads a cookie by name. */
export function savedTheme(get: (name: string) => string | undefined): Theme | undefined {
  const prefs = get(PREFS_COOKIE);
  const theme = prefs !== undefined ? new URLSearchParams(prefs).get("theme") : get(LEGACY_THEME_COOKIE);
  return isTheme(theme) ? theme : undefined;
}
