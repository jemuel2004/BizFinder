import type { Role } from "./constants";
import type { SettingGroup } from "./settings";

/**
 * Role-based access: the one place that decides what each staff role may see and do. Every staff API
 * route checks one of these permissions, and the console uses the same table for its navigation,
 * pages and buttons, so a role never sees a page or button it can't use.
 *
 *   Administrator  runs the system: staff accounts and roles, every setting (branding, sign-in,
 *                  security), the audit log, and everything the other roles do.
 *   Data manager   keeps the data: places, imports, sources, data quality, categories and geography,
 *                  data jobs and the import/data-quality settings; also analytics and downloads.
 *   Reviewer       keeps records correct: verifies places, reviews visitors' corrections, and reads
 *                  the data quality report.
 *   Analyst        studies the data, read-only: dashboard, analytics, reports and downloads.
 *
 * Everyone manages their own account (Settings → My account).
 */
export const PERMISSIONS = {
  "dashboard.view": ["admin", "data_manager", "reviewer", "analyst"],

  // Places
  "pois.viewAll": ["admin", "data_manager", "reviewer"],
  "pois.verify": ["admin", "data_manager", "reviewer"],
  "pois.edit": ["admin", "data_manager"],
  "pois.delete": ["admin", "data_manager"],

  // Keeping the data
  "corrections.review": ["admin", "data_manager", "reviewer"],
  "quality.view": ["admin", "data_manager", "reviewer"],
  "quality.manage": ["admin", "data_manager"],
  "imports.manage": ["admin", "data_manager"],
  "sources.view": ["admin", "data_manager"],
  "sources.manage": ["admin", "data_manager"],
  "taxonomy.manage": ["admin", "data_manager"],
  "geography.manage": ["admin", "data_manager"],
  "jobs.run": ["admin", "data_manager"],

  // Analysis
  "analytics.view": ["admin", "data_manager", "analyst"],
  "exports.run": ["admin", "data_manager", "analyst"],

  // Administration
  "settings.data": ["admin", "data_manager"],
  "settings.manage": ["admin"],
  "users.manage": ["admin"],
  "audit.view": ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return !!role && (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function canAny(role: Role | null | undefined, ...permissions: Permission[]): boolean {
  return permissions.some((p) => can(role, p));
}

/**
 * Who may open and change each settings group. Site-wide behaviour (name and branding, the public
 * directory and map, the correction policy, sign-in and security, downloads) is for administrators;
 * the data-processing groups are also for data managers.
 */
export const SETTING_GROUP_ACCESS: Record<SettingGroup, Permission> = {
  general: "settings.manage",
  directory: "settings.manage",
  map: "settings.manage",
  imports: "settings.data",
  quality: "settings.data",
  corrections: "settings.manage",
  security: "settings.manage",
  exports: "settings.manage",
};

export const canSettingGroup = (role: Role | null | undefined, group: SettingGroup) => can(role, SETTING_GROUP_ACCESS[group]);

/** Permissions that open any part of Settings besides My account. */
export const SETTINGS_PERMISSIONS: Permission[] = ["settings.manage", "settings.data", "taxonomy.manage", "geography.manage", "jobs.run"];

/** Plain-language summary of the access table, shown in Users & roles. */
export const ACCESS_SUMMARY: { area: string; permission: Permission }[] = [
  { area: "Dashboard", permission: "dashboard.view" },
  { area: "View places", permission: "pois.viewAll" },
  { area: "Verify places and mark them for review", permission: "pois.verify" },
  { area: "Review visitors' corrections", permission: "corrections.review" },
  { area: "Data quality report", permission: "quality.view" },
  { area: "Add, edit, hide and delete places", permission: "pois.edit" },
  { area: "Imports, sources and versions", permission: "imports.manage" },
  { area: "Categories, geography and data jobs", permission: "taxonomy.manage" },
  { area: "Import and data-quality settings", permission: "settings.data" },
  { area: "Analytics and reports", permission: "analytics.view" },
  { area: "Download data (CSV, Excel, GeoJSON)", permission: "exports.run" },
  { area: "Site, branding, sign-in and security settings", permission: "settings.manage" },
  { area: "Staff accounts and roles", permission: "users.manage" },
  { area: "Audit log", permission: "audit.view" },
];

/** A staff member limited to some categories or regions may only change records inside them. */
export type Scope = { categoryScope: number[]; regionScope: string[] };

export function inScope(scope: Scope, poi: { categoryId: number | null; regionCode: string | null }): boolean {
  if (scope.categoryScope.length && (poi.categoryId === null || !scope.categoryScope.includes(poi.categoryId))) return false;
  if (scope.regionScope.length && (poi.regionCode === null || !scope.regionScope.includes(poi.regionCode))) return false;
  return true;
}
