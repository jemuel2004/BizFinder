import { useSyncExternalStore } from "react";
import { formatDate } from "@bizfinder/shared/format";
import { CONSENT_COOKIE, CONSENT_DAYS, isTheme, LEGACY_THEME_COOKIE, PREFS_COOKIE, PREFS_DAYS } from "./cookies";

/**
 * The cookie banner's state in the browser: the visitor's answer, and the preferences that preference cookies keep.
 * Until the visitor allows preference cookies, preferences last for the visit only: they stay in memory, so they
 * survive moving between pages but not a reload. Other open tabs of the site follow a change at once.
 */

export type PrefKey = "theme" | "basemap";

/** The visitor's answer to the cookie banner. */
export interface CookieChoice {
  /** Preference cookies allowed (essential cookies always are). */
  preferences: boolean;
  /** The day they chose, as YYYY-MM-DD. */
  date: string;
}

/** Where the map's style was kept before the cookie banner (localStorage): read until the visitor answers. */
const LEGACY_BASEMAP_KEY = "bizfinder.basemap";

function attempt<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null; // cookies or storage blocked by the browser
  }
}

function readCookie(name: string): string | null {
  for (const part of document.cookie.split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

const attributes = () => `; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
const writeCookie = (name: string, value: string, days: number) => attempt(() => {
  document.cookie = `${name}=${value}; Max-Age=${days * 86_400}${attributes()}`;
});
const removeCookie = (name: string) => attempt(() => {
  document.cookie = `${name}=; Max-Age=0${attributes()}`;
});

const parseChoice = (raw: string | null): CookieChoice | null => {
  const m = /^v1\.(all|essential)\.(\d{4}-\d{2}-\d{2})$/.exec(raw ?? "");
  return m ? { preferences: m[1] === "all", date: m[2] } : null;
};
const formatChoice = (c: CookieChoice) => `v1.${c.preferences ? "all" : "essential"}.${c.date}`;

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface State {
  choice: CookieChoice | null;
  prefs: URLSearchParams;
  settingsOpen: boolean;
}
let state: State | null = null;
const SERVER: State = { choice: null, prefs: new URLSearchParams(), settingsOpen: false };

/** Read from the browser on first use. On the server there is no visitor: nothing is kept there. */
function current(): State {
  if (state) return state;
  if (typeof window === "undefined") return SERVER;
  const choice = attempt(() => parseChoice(readCookie(CONSENT_COOKIE)));
  const prefs = new URLSearchParams(attempt(() => readCookie(PREFS_COOKIE)) ?? "");
  if (!choice) {
    // Until the visitor answers, what earlier versions saved still applies.
    const theme = attempt(() => readCookie(LEGACY_THEME_COOKIE));
    if (isTheme(theme) && !prefs.has("theme")) prefs.set("theme", theme);
    const basemap = attempt(() => localStorage.getItem(LEGACY_BASEMAP_KEY));
    if (basemap && !prefs.has("basemap")) prefs.set("basemap", basemap);
  }
  state = { choice, prefs, settingsOpen: false };
  return state;
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

interface Message {
  choice: string | null;
  prefs: string;
}
let channel: BroadcastChannel | null | undefined;

/** Other open tabs of the site follow a change (the answer, or a preference such as the theme) at once. */
function listen() {
  if (channel !== undefined) return;
  channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("bizfinder-cookies");
  channel?.addEventListener("message", (e: MessageEvent<Message>) => {
    const s = current();
    const theme = s.prefs.get("theme");
    s.choice = parseChoice(e.data.choice);
    s.prefs = new URLSearchParams(e.data.prefs);
    if (s.prefs.get("theme") !== theme) applyTheme(s.prefs.get("theme"));
    emit();
  });
}

function broadcast() {
  listen();
  const s = current();
  channel?.postMessage({ choice: s.choice && formatChoice(s.choice), prefs: s.prefs.toString() } satisfies Message);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  listen();
  return () => void listeners.delete(cb);
}

function savePrefs(s: State) {
  const value = s.prefs.toString();
  if (value) writeCookie(PREFS_COOKIE, value, PREFS_DAYS);
  else removeCookie(PREFS_COOKIE);
}

/** The visitor's answer: null until they answer, undefined while the page is still loading (not known yet). */
export function useCookieChoice(): CookieChoice | null | undefined {
  return useSyncExternalStore(subscribe, () => current().choice, () => undefined);
}

export function useCookieSettingsOpen(): boolean {
  return useSyncExternalStore(subscribe, () => current().settingsOpen, () => false);
}

export function openCookieSettings(): void {
  current().settingsOpen = true;
  emit();
}

export function closeCookieSettings(): void {
  current().settingsOpen = false;
  emit();
}

/** Saves the answer. With preference cookies allowed, preferences are saved; without, saved ones are deleted. */
export function saveCookieChoice(preferences: boolean): void {
  const s = current();
  s.choice = { preferences, date: today() };
  writeCookie(CONSENT_COOKIE, formatChoice(s.choice), CONSENT_DAYS);
  if (preferences) savePrefs(s);
  else removeCookie(PREFS_COOKIE);
  // What earlier versions saved now lives in the preference cookie, or nowhere.
  removeCookie(LEGACY_THEME_COOKIE);
  attempt(() => localStorage.removeItem(LEGACY_BASEMAP_KEY));
  s.settingsOpen = false;
  emit();
  broadcast();
}

/** The answer in words, for the cookie policy and My account. */
export function describeCookieChoice(c: CookieChoice | null): string {
  if (!c) return "You haven't chosen yet, so only essential cookies are used.";
  return `${c.preferences ? "Essential and preference cookies are allowed" : "Only essential cookies are allowed"}, chosen on ${formatDate(c.date)}.`;
}

/** A remembered preference, or null. */
export function getPref(key: PrefKey): string | null {
  return current().prefs.get(key);
}

/** Remembers a preference (null forgets it): in the preference cookie when allowed, otherwise for this visit only. */
export function setPref(key: PrefKey, value: string | null): void {
  const s = current();
  if (value === null) s.prefs.delete(key);
  else s.prefs.set(key, value);
  if (s.choice?.preferences) savePrefs(s);
  broadcast();
}

/** Shows a theme now, on <html data-theme> (which the server sets from the cookie), and tells the page. */
export function applyTheme(theme: string | null): void {
  if (isTheme(theme)) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  window.dispatchEvent(new Event("bizfinder:theme"));
}
