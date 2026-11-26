/** Values shared by the API and the web app. Keep them in sync with the CHECK constraints in the migrations. */

export const APP_NAME = "BizFinder";

/** Philippine bounding box used for coordinate validation (lon/lat, WGS 84). */
export const PH_BOUNDS = { minLon: 114.0, maxLon: 127.0, minLat: 4.2, maxLat: 21.5 } as const;
/** Default map view: the whole archipelago. */
export const PH_VIEW: [[number, number], [number, number]] = [[116.6, 4.6], [127.0, 21.0]];

export const ROLES = ["admin", "data_manager", "reviewer", "analyst"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrator",
  data_manager: "Data manager",
  reviewer: "Reviewer",
  analyst: "Analyst",
};
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: "Runs the system: staff accounts and roles, all settings, branding and sign-in, the audit log, and everything the other roles do.",
  data_manager: "Keeps the data: places, imports, sources, data quality, categories, geography and data jobs, plus analytics and downloads.",
  reviewer: "Keeps records correct: verifies places, reviews visitors' corrections and reads the data quality report.",
  analyst: "Studies the data, read-only: dashboard, analytics, reports and downloads.",
};

export const USER_STATUSES = ["active", "suspended"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const POI_STATUSES = ["active", "hidden", "archived", "merged"] as const;
export type PoiStatus = (typeof POI_STATUSES)[number];
export const POI_STATUS_LABELS: Record<PoiStatus, string> = {
  active: "Active",
  hidden: "Hidden",
  archived: "Archived",
  merged: "Merged",
};

export const VERIFICATION = ["unverified", "verified", "needs_review", "flagged"] as const;
export type Verification = (typeof VERIFICATION)[number];
export const VERIFICATION_LABELS: Record<Verification, string> = {
  unverified: "Imported, not yet verified",
  verified: "Verified",
  needs_review: "Needs review",
  flagged: "Flagged",
};

/** Quick searches under the home search box. Hovering one lights up those places on the hero map. */
export type HeroChip = { key: string; label: string; subs?: string[]; cats?: string[] };
export const HERO_CHIPS: HeroChip[] = [
  { key: "hospitals", label: "Hospitals", subs: ["hospital"] },
  { key: "schools", label: "Schools", cats: ["education"] },
  { key: "restaurants", label: "Restaurants", cats: ["food"] },
  { key: "banks", label: "Banks", subs: ["bank"] },
  { key: "hotels", label: "Hotels", cats: ["lodging"] },
  { key: "city-halls", label: "City halls", subs: ["town-hall"] },
];

/** "City of Iloilo" reads as "Iloilo City"; "NCR, Second District" style names read as Metro Manila. */
export function friendlyPlaceName(name: string | null | undefined) {
  if (!name) return "";
  const city = name.match(/^City of (.+)$/i);
  return city ? `${city[1]} City` : name.replace(/^NCR\b.*/, "Metro Manila");
}

/** Quality issue flags stored on records. */
export const ISSUES = {
  unclassified: "No matching category",
  unassigned_area: "Outside mapped boundaries",
  possible_duplicate: "Possible duplicate",
  missing_in_latest: "Missing from the latest dataset snapshot",
  reported: "Has open correction reports",
} as const;
export type IssueCode = keyof typeof ISSUES;

/** Why an imported row was not saved. Shown in import summaries and error reports. */
export const REJECT_REASONS = {
  missing_name: "No name",
  missing_coordinates: "No coordinates",
  invalid_coordinates: "Coordinates aren't valid",
  outside_philippines: "Located outside the Philippines",
  not_a_place: "Infrastructure, not a place (bridges, cabinets, towers…)",
  bad_geometry: "The geometry couldn't be read",
  unknown_projection: "Coordinates use an unknown projection",
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;

export const REPORT_KINDS = ["wrong_info", "missing_info", "wrong_location", "closed", "duplicate", "new_place", "other"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  wrong_info: "Some information is wrong",
  missing_info: "Information is missing",
  wrong_location: "The map location is wrong",
  closed: "This place has closed",
  duplicate: "This place is listed twice",
  new_place: "A missing place",
  other: "Something else",
};
export const REPORT_STATUSES = ["pending", "approved", "rejected"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Fields a correction may propose, and that an administrator may lock against re-imports. */
export const EDITABLE_FIELDS = [
  "name", "alt_name", "subcategory_id", "description", "street", "house_number", "address_full", "postcode",
  "phone", "email", "website", "opening_hours", "location",
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];
export const FIELD_LABELS: Record<EditableField, string> = {
  name: "Name",
  alt_name: "Other name",
  subcategory_id: "Category",
  description: "Description",
  street: "Street",
  house_number: "House or building number",
  address_full: "Full address",
  postcode: "ZIP code",
  phone: "Phone",
  email: "Email",
  website: "Website",
  opening_hours: "Opening hours",
  location: "Map location",
};

export const SOURCE_KINDS = ["openstreetmap", "government", "commercial", "community", "manual", "other"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  openstreetmap: "OpenStreetMap",
  government: "Government / authoritative",
  commercial: "Commercial",
  community: "Community",
  manual: "Entered manually",
  other: "Other",
};

/** File types the import engine reads. Archives (.zip, .kmz) are expanded into one job per file inside. */
export const IMPORT_FORMATS = {
  csv: "CSV",
  tsv: "TSV / tab-separated",
  xlsx: "Excel workbook",
  json: "JSON",
  ndjson: "Newline-delimited JSON",
  geojson: "GeoJSON",
  geojsonl: "GeoJSON sequence",
  kml: "KML",
  osm: "OpenStreetMap XML",
  overpass: "Overpass API JSON",
  shapefile: "Shapefile",
  gpkg: "GeoPackage",
  zip: "ZIP archive",
} as const;
export type ImportFormat = keyof typeof IMPORT_FORMATS;
export const IMPORT_EXTENSIONS = [".csv", ".tsv", ".txt", ".xlsx", ".json", ".ndjson", ".jsonl", ".geojson", ".geojsonl", ".geojsons", ".kml", ".kmz", ".osm", ".shp", ".dbf", ".prj", ".cpg", ".shx", ".gpkg", ".zip"];

export const IMPORT_JOB_STATUSES = ["queued", "downloading", "reading", "processing", "completed", "failed", "needs_mapping", "cancelled", "expanded"] as const;
export type ImportJobStatus = (typeof IMPORT_JOB_STATUSES)[number];
export const IMPORT_BATCH_STATUSES = ["queued", "running", "finalizing", "completed", "completed_with_errors", "failed", "cancelled"] as const;
export type ImportBatchStatus = (typeof IMPORT_BATCH_STATUSES)[number];

/** Import stages shown as progress steps. */
export const IMPORT_STAGES = {
  queued: "Waiting in queue",
  downloading: "Downloading",
  reading: "Reading and validating rows",
  locating: "Matching places to barangays and cities",
  merging: "Saving new and updated records",
  duplicates: "Looking for duplicates",
  finishing: "Finishing up",
  done: "Done",
} as const;
export type ImportStage = keyof typeof IMPORT_STAGES;

/** Target fields for column mapping (CSV, Excel and other tabular files). */
export const MAPPING_FIELDS = {
  name: "Name",
  alt_name: "Other name",
  category: "Category or type",
  lat: "Latitude",
  lon: "Longitude",
  coordinates: "Coordinates (lat, lon or WKT)",
  address: "Full address",
  street: "Street",
  house_number: "House number",
  barangay: "Barangay",
  city: "City / municipality",
  province: "Province",
  postcode: "ZIP code",
  phone: "Phone",
  email: "Email",
  website: "Website",
  opening_hours: "Opening hours",
  description: "Description",
  source_ref: "Record ID in the source",
  source_url: "Link to the source record",
  updated_at: "Last updated in the source",
} as const;
export type MappingField = keyof typeof MAPPING_FIELDS;
export type ColumnMapping = Partial<Record<MappingField, string>>;

export const AREA_LEVELS = ["region", "province", "city", "barangay"] as const;
export type AreaLevel = (typeof AREA_LEVELS)[number];
export const AREA_LEVEL_LABELS: Record<AreaLevel, string> = {
  region: "Region",
  province: "Province",
  city: "City / municipality",
  barangay: "Barangay",
};

export const SORTS = ["relevance", "name", "distance", "recent", "complete"] as const;
export type SortKey = (typeof SORTS)[number];
export const SORT_LABELS: Record<SortKey, string> = {
  relevance: "Best match",
  name: "Name (A–Z)",
  distance: "Nearest first",
  recent: "Recently updated",
  complete: "Most complete",
};

/** The one rule the analytics copy must follow everywhere. */
export const COVERAGE_CAVEAT =
  "Fewer records means fewer places in the dataset, not necessarily fewer establishments on the ground. Coverage follows where data contributors have been active.";
