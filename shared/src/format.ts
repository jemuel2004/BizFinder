/** Formatting used by both apps (en-PH conventions). */

const nf = new Intl.NumberFormat("en-PH");
const nf1 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });

export const formatNumber = (n: number | null | undefined) => (n === null || n === undefined ? "—" : nf.format(n));
export const formatDecimal = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "—" : new Intl.NumberFormat("en-PH", { maximumFractionDigits: digits }).format(n);

/** 1,234 → "1.2K", 1,234,567 → "1.2M". */
export function formatCompact(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  if (Math.abs(n) < 1000) return nf.format(n);
  if (Math.abs(n) < 1_000_000) return `${nf1.format(n / 1000)}K`;
  return `${nf1.format(n / 1_000_000)}M`;
}

export const formatPercent = (share: number | null | undefined, digits = 1) =>
  share === null || share === undefined ? "—" : `${new Intl.NumberFormat("en-PH", { maximumFractionDigits: digits }).format(share * 100)}%`;

/** Metres as "350 m" or "2.4 km". */
export function formatDistance(m: number | null | undefined) {
  if (m === null || m === undefined || !Number.isFinite(m)) return "";
  if (m < 1000) return `${Math.round(m / 10) * 10 || Math.round(m)} m`;
  return `${nf1.format(m / 1000)} km`;
}

export function formatBytes(bytes: number | null | undefined) {
  if (!bytes && bytes !== 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : nf1.format(v)} ${units[i]}`;
}

export function formatDuration(ms: number | null | undefined) {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

const dateFmt = new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Manila" });
const dateTimeFmt = new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

export const formatDate = (iso: string | Date | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : "—");
export const formatDateTime = (iso: string | Date | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : "—");

/** "3 minutes ago", "yesterday", "on 4 Mar 2026". */
export function formatRelative(iso: string | Date | null | undefined, now = Date.now()) {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  const diff = Math.round((now - t) / 1000);
  if (diff < 45) return "just now";
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86_400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 172_800) return "yesterday";
  if (diff < 30 * 86_400) return `${Math.round(diff / 86_400)} days ago`;
  return formatDate(iso);
}

export function slugify(text: string, max = 80) {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "") || "place";
}

/** URL path of a place page: /places/123-jollibee-sm-north-edsa. */
export const placePath = (p: { id: number; slug?: string | null }) => `/places/${p.id}${p.slug ? `-${p.slug}` : ""}`;

/** Plural helper: plural(3, "place") → "3 places". */
export const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

/** A website value as a clickable URL. */
export function websiteUrl(raw: string | null | undefined) {
  if (!raw) return null;
  const v = raw.trim().split(/[;\s]+/)[0];
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** First phone number in a value like "+63 2 8123 4567; 0917 123 4567", as a tel: link target. */
export function telHref(raw: string | null | undefined) {
  if (!raw) return null;
  const first = raw.split(/[;,/]/)[0].trim();
  const digits = first.replace(/[^\d+]/g, "");
  return digits.length >= 7 ? `tel:${digits}` : null;
}

/** Great-circle distance in metres (haversine), for instant client-side feedback. */
export function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6_371_008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "Chrome on Windows" from a browser's user-agent string, and whether it is a phone or tablet. */
export function describeUserAgent(ua: string | null | undefined): { browser: string; os: string; mobile: boolean; label: string } {
  const s = ua ?? "";
  const browser = /Edg(e|A|iOS)?\//.test(s) ? "Edge"
    : /OPR\/|Opera/.test(s) ? "Opera"
    : /SamsungBrowser\//.test(s) ? "Samsung Internet"
    : /Firefox\/|FxiOS\//.test(s) ? "Firefox"
    : /Chrome\/|CriOS\//.test(s) ? "Chrome"
    : /Safari\//.test(s) && /Version\//.test(s) ? "Safari"
    : /node|undici|curl|python|axios/i.test(s) ? "Script or app"
    : s ? "Browser" : "Unknown device";
  const os = /Windows NT/.test(s) ? "Windows"
    : /iPhone|iPad|iPod/.test(s) ? "iOS"
    : /Android/.test(s) ? "Android"
    : /Mac OS X|Macintosh/.test(s) ? "macOS"
    : /CrOS/.test(s) ? "ChromeOS"
    : /Linux/.test(s) ? "Linux" : "";
  const mobile = /Mobi|Android|iPhone|iPad|iPod/.test(s);
  return { browser, os, mobile, label: os ? `${browser} on ${os}` : browser };
}
