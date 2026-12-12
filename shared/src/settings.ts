/**
 * System settings registry. Each setting is defined once here, with its group,
 * type, limits and default. The API validates writes against it, the public
 * meta endpoint exposes the `public` ones, and the admin console renders the
 * Settings pages from it, one page per group.
 */
export const SETTING_GROUPS = [
  { id: "general", label: "General", description: "Site name, tagline, contact details and announcements." },
  { id: "directory", label: "Directory & search", description: "What visitors see in listings and search results." },
  { id: "map", label: "Map & visualization", description: "Basemap, marker grouping, heatmaps and nearby search." },
  { id: "imports", label: "Imports & processing", description: "Uploads, parallel processing and how imported rows are treated." },
  { id: "quality", label: "Data quality", description: "Automatic duplicate merging and completeness rules." },
  { id: "corrections", label: "Corrections & feedback", description: "How visitors report problems and suggest places." },
  { id: "security", label: "Accounts & security", description: "Sign-in codes by email, sign-in with Google, sessions, sign-in protection and password rules." },
  { id: "exports", label: "Exports & downloads", description: "Limits and attribution for downloaded data." },
] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number]["id"];

type Base = { group: SettingGroup; label: string; help: string; public?: boolean };
export type SettingDef =
  | (Base & { type: "boolean"; default: boolean })
  | (Base & { type: "integer" | "number"; default: number; min: number; max: number; step?: number; unit?: string })
  | (Base & { type: "string" | "text"; default: string; maxLength: number })
  | (Base & { type: "select"; default: string; options: { value: string; label: string }[] });

const defs = {
  // General
  "site.name": { group: "general", type: "string", default: "BizFinder", maxLength: 60, public: true, label: "Site name", help: "Shown in the header, page titles and emails." },
  "site.tagline": { group: "general", type: "string", default: "Every place that matters, mapped.", maxLength: 120, public: true, label: "Tagline", help: "The headline on the home page." },
  "site.description": {
    group: "general", type: "text", maxLength: 400, public: true, label: "Description", help: "Used for search engines and link previews.",
    default: "Search hospitals, schools, restaurants, banks, government offices and more than 300,000 other places across the Philippines, on a map and in a searchable directory.",
  },
  "site.contactEmail": { group: "general", type: "string", default: "", maxLength: 120, public: true, label: "Contact email", help: "Shown on the About page. Leave empty to hide it." },
  "site.announcement": { group: "general", type: "text", default: "", maxLength: 280, public: true, label: "Announcement", help: "A short notice shown at the top of the public site. Leave empty for none." },

  // Directory
  "directory.pageSize": { group: "directory", type: "integer", default: 24, min: 12, max: 96, step: 12, public: true, label: "Results per page", help: "How many places the directory shows per page." },
  "directory.defaultSort": {
    group: "directory", type: "select", default: "relevance", public: true, label: "Default sort", help: "Order of results before a visitor picks one.",
    options: [{ value: "relevance", label: "Best match" }, { value: "name", label: "Name (A–Z)" }, { value: "recent", label: "Recently updated" }, { value: "complete", label: "Most complete" }],
  },
  "directory.showUnverified": { group: "directory", type: "boolean", default: true, public: true, label: "Show unverified records", help: "Imported records that staff haven't verified yet. Turning this off hides most of the directory until records are verified." },
  "directory.minCompleteness": { group: "directory", type: "integer", default: 0, min: 0, max: 100, step: 5, unit: "%", label: "Minimum completeness to list", help: "Records with less information than this are hidden from visitors (staff still see them)." },
  "directory.publicExport": { group: "directory", type: "boolean", default: true, public: true, label: "Allow visitors to download results", help: "Adds CSV and GeoJSON downloads of search results to the public directory." },
  "directory.publicExportLimit": { group: "directory", type: "integer", default: 5000, min: 100, max: 50000, step: 100, unit: "rows", public: true, label: "Visitor download limit", help: "Largest download a visitor can make. Staff downloads use the export limit instead." },

  // Map
  "map.defaultBasemap": {
    group: "map", type: "select", default: "default", public: true, label: "Default basemap", help: "The map style visitors see first.",
    options: [{ value: "default", label: "Clean (follows light and dark mode)" }, { value: "streets", label: "Streets" }, { value: "satellite", label: "Satellite" }],
  },
  "map.clusterMaxZoom": { group: "map", type: "integer", default: 14, min: 10, max: 16, public: true, label: "Group markers until zoom", help: "Below this zoom level nearby markers are grouped into counts so the map stays readable." },
  "map.heatmapRadius": { group: "map", type: "integer", default: 22, min: 6, max: 60, unit: "px", public: true, label: "Heatmap radius", help: "How far each place spreads on the density heatmap." },
  "map.nearbyDefaultRadiusKm": { group: "map", type: "number", default: 2, min: 0.5, max: 50, step: 0.5, unit: "km", public: true, label: "Default nearby radius", help: "Starting search radius for Nearby." },
  "map.nearbyMaxRadiusKm": { group: "map", type: "number", default: 25, min: 1, max: 100, step: 1, unit: "km", public: true, label: "Largest nearby radius", help: "The most a visitor can choose." },

  // Imports
  "imports.chunkSizeMb": { group: "imports", type: "integer", default: 4, min: 1, max: 64, unit: "MB", label: "Upload chunk size", help: "Files upload in pieces of this size, several at a time, and resume after a dropped connection. Keep it at 4 MB or less when the website runs on Vercel or Netlify (4.5 MB request limit)." },
  "imports.parallelUploads": { group: "imports", type: "integer", default: 4, min: 1, max: 8, label: "Parallel upload pieces", help: "How many pieces of a file upload at the same time." },
  "imports.maxFileSizeMb": { group: "imports", type: "integer", default: 4096, min: 10, max: 20480, unit: "MB", label: "Largest file", help: "Uploads larger than this are refused." },
  "imports.concurrency": { group: "imports", type: "integer", default: 2, min: 1, max: 6, label: "Files processed at once", help: "The worker processes this many files in parallel. Higher is faster on a strong database server." },
  "imports.skipUnnamed": { group: "imports", type: "boolean", default: true, label: "Skip places without a name", help: "Unnamed rows are listed in the error report. When off, they are kept and named after their type (for example “ATM”)." },
  "imports.overwriteLockedFields": { group: "imports", type: "boolean", default: false, label: "Let imports overwrite staff corrections", help: "When off, fields corrected by staff or approved corrections keep their value when a newer dataset is imported." },
  "imports.errorReportDays": { group: "imports", type: "integer", default: 30, min: 1, max: 365, unit: "days", label: "Keep uploaded files and error reports", help: "Uploaded files and error reports are deleted after this many days." },

  // Quality
  "quality.mergeDistanceM": { group: "quality", type: "integer", default: 60, min: 10, max: 200, step: 5, unit: "m", label: "Same place: identical names within", help: "Two records of the same kind with the same name this close are one place. The more complete record is kept, and the other is merged into it automatically during imports and edits. Chain stores and generic names (“Sari-sari Store”) use a shorter distance." },
  "quality.mergeSimilarity": { group: "quality", type: "number", default: 0.85, min: 0.7, max: 1, step: 0.05, label: "Same place: nearly identical names", help: "Names at least this alike (0 to 1) also count as the same place when the records are within 25 m. Names with different numbers or words such as Male/Female or North/South are never merged." },
  "quality.incompleteBelow": { group: "quality", type: "integer", default: 45, min: 0, max: 100, step: 5, unit: "%", label: "Incomplete below", help: "Records with a completeness score under this count as incomplete in the dashboard and reports." },
  "quality.lowCoverageRatio": { group: "quality", type: "number", default: 0.25, min: 0.05, max: 1, step: 0.05, label: "Limited coverage threshold", help: "Areas whose record density is below this share of the median area are marked as having limited data coverage." },

  // Corrections
  "corrections.enabled": { group: "corrections", type: "boolean", default: true, public: true, label: "Accept correction reports", help: "Shows “Suggest an edit” on every place page." },
  "corrections.allowNewPlaces": { group: "corrections", type: "boolean", default: true, public: true, label: "Accept missing-place suggestions", help: "Lets visitors suggest a place that isn't listed yet." },
  "corrections.requireEmail": { group: "corrections", type: "boolean", default: false, public: true, label: "Require an email address", help: "Ask for an email address so reviewers can follow up." },
  "corrections.flagAfter": { group: "corrections", type: "integer", default: 3, min: 1, max: 20, label: "Flag a record after", unit: "open reports", help: "A record with this many open reports is marked for review." },

  // Security
  "security.sessionDays": { group: "security", type: "integer", default: 14, min: 1, max: 90, unit: "days", label: "Stay signed in for", help: "Staff sessions end after this long." },
  "security.maxLoginAttempts": { group: "security", type: "integer", default: 5, min: 3, max: 20, label: "Failed sign-ins before a block", help: "After this many wrong passwords or codes in a row, sign-in with that email is blocked for 5 minutes, then 10, then 15 minutes each time." },
  "security.passwordMinLength": { group: "security", type: "integer", default: 10, min: 8, max: 64, unit: "characters", label: "Minimum password length", help: "Applies to new passwords." },

  // Exports
  "exports.maxRows": { group: "exports", type: "integer", default: 500000, min: 1000, max: 5000000, step: 1000, unit: "rows", label: "Staff export limit", help: "Largest export staff can download at once." },
  "exports.includeTags": { group: "exports", type: "boolean", default: false, label: "Include original attributes", help: "Adds every original source attribute as JSON to CSV and Excel exports." },
  "exports.attribution": {
    group: "exports", type: "text", maxLength: 600, label: "Attribution text", help: "Added to every export. OpenStreetMap data requires credit and the ODbL license.",
    default: "Contains information from OpenStreetMap, © OpenStreetMap contributors, available under the Open Database License (ODbL). Boundaries: PSA PSGC via philippines-json-maps.",
  },
} satisfies Record<string, SettingDef>;

export const SETTINGS: Record<SettingKey, SettingDef> = defs;
export type SettingKey = keyof typeof defs;
export type SettingValues = { -readonly [K in SettingKey]: (typeof defs)[K]["default"] };

export const DEFAULT_SETTINGS = Object.fromEntries(
  Object.entries(defs).map(([k, d]) => [k, d.default]),
) as SettingValues;

export const PUBLIC_SETTING_KEYS = (Object.keys(defs) as SettingKey[]).filter((k) => (defs[k] as SettingDef).public);
export type PublicSettings = Pick<SettingValues, (typeof PUBLIC_SETTING_KEYS)[number]>;

/** Checks one value against its definition. Returns the cleaned value, or an error message. */
export function parseSetting(key: string, raw: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const def = (defs as Record<string, SettingDef>)[key];
  if (!def) return { ok: false, error: "Unknown setting" };
  switch (def.type) {
    case "boolean":
      if (typeof raw === "boolean") return { ok: true, value: raw };
      if (raw === "true" || raw === "false") return { ok: true, value: raw === "true" };
      return { ok: false, error: "Choose on or off" };
    case "integer":
    case "number": {
      const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim());
      if (!Number.isFinite(n)) return { ok: false, error: "Enter a number" };
      if (def.type === "integer" && !Number.isInteger(n)) return { ok: false, error: "Enter a whole number" };
      if (n < def.min || n > def.max) return { ok: false, error: `Use a value from ${def.min} to ${def.max}` };
      return { ok: true, value: n };
    }
    case "string":
    case "text": {
      const s = String(raw ?? "").trim();
      if (s.length > def.maxLength) return { ok: false, error: `Use at most ${def.maxLength} characters` };
      if (key === "site.contactEmail" && s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return { ok: false, error: "Enter a valid email address" };
      if (key === "site.name" && !s) return { ok: false, error: "The site needs a name" };
      return { ok: true, value: s };
    }
    case "select": {
      const s = String(raw ?? "");
      if (!def.options.some((o) => o.value === s)) return { ok: false, error: "Choose one of the options" };
      return { ok: true, value: s };
    }
  }
}
