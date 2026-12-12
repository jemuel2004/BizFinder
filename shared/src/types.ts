/** Response shapes of the BizFinder API. Timestamps are ISO 8601 strings. */
import type {
  AreaLevel, ColumnMapping, ImportBatchStatus, ImportFormat, ImportJobStatus, ImportStage, IssueCode,
  PoiStatus, ReportKind, ReportStatus, Role, SourceKind, UserStatus, Verification,
} from "./constants";
import type { PublicSettings } from "./settings";

export type CategoryRef = { id: number; slug: string; name: string; color: string; icon: string };
export type Subcategory = { id: number; categoryId: number; slug: string; name: string; count: number; synonyms?: string[]; isActive?: boolean; sortOrder?: number };
export type Category = CategoryRef & {
  short: string;
  description: string | null;
  sortOrder: number;
  count: number;
  isActive?: boolean;
  subcategories: Subcategory[];
};

export type AreaRef = { code: string; name: string; level: AreaLevel };

export type SourceRef = {
  id: number;
  name: string;
  kind: SourceKind;
  license: string | null;
  attribution: string | null;
  homepageUrl: string | null;
  isAuthoritative: boolean;
};

export type Meta = {
  settings: PublicSettings;
  categories: Category[];
  regions: { code: string; name: string; shortName: string | null; count: number }[];
  totals: { pois: number; cities: number; citiesCovered: number; provinces: number; regions: number; sources: number };
  lastUpdated: string | null;
  sources: { name: string; attribution: string | null; license: string | null; url: string | null }[];
  geographyLoaded: boolean;
  /** An uploaded site logo replaces the built-in mark. */
  branding: { logoUrl: string | null; logoThumbUrl: string | null };
};

/** What every page shows of the site's identity; open pages refetch it when settings change (GET /api/meta/brand). */
export type SiteBranding = {
  siteName: string;
  tagline: string;
  announcement: string;
  logoUrl: string | null;
  logoThumbUrl: string | null;
};

export type PoiSummary = {
  id: number;
  slug: string;
  name: string;
  category: CategoryRef | null;
  subcategory: { id: number; name: string } | null;
  /** Street-level address line ("12 Rizal St., Brgy. Poblacion"), may be empty. */
  address: string;
  /** Locality line ("Makati City, Metro Manila"). */
  area: string;
  lat: number;
  lon: number;
  distanceM: number | null;
  verification: Verification;
  completeness: number;
  phone: string | null;
  website: string | null;
  openingHours: string | null;
  updatedAt: string;
};

export type PoiDetail = PoiSummary & {
  altName: string | null;
  description: string | null;
  street: string | null;
  houseNumber: string | null;
  addressFull: string | null;
  postcode: string | null;
  email: string | null;
  barangay: AreaRef | null;
  city: AreaRef | null;
  province: AreaRef | null;
  region: AreaRef | null;
  tags: Record<string, string>;
  source: SourceRef | null;
  sourceRef: string | null;
  sourceUrl: string | null;
  sourceUpdatedAt: string | null;
  createdAt: string;
  verifiedAt: string | null;
  verificationNote: string | null;
  issues: IssueCode[];
  status: PoiStatus;
  origin: "import" | "manual";
  lockedFields: string[];
  mergedInto: number | null;
  /** A photo uploaded by staff (large and small WebP), if any. */
  photoUrl: string | null;
  photoThumbUrl: string | null;
};

/** The best available photo of a place: one uploaded by staff, or a matching one from Wikimedia Commons. */
export type PlacePhoto = {
  url: string;
  thumbUrl: string;
  source: "upload" | "commons";
  /** Author or "BizFinder", shown with the license. */
  credit: string | null;
  license: string | null;
  /** The file's page (Commons), for attribution. */
  link: string | null;
};

/** Data for the home page map: places grouped into ~9 km cells, with regions, highlights and sample places. */
export type HeroMap = {
  cell: number;
  /** [longitude, latitude, places, region index or -1] for every cell that has places. */
  points: [number, number, number, number][];
  max: number;
  regions: { code: string; name: string; count: number }[];
  /** For each quick-search chip: its total and [point index, places] pairs. */
  chips: Record<string, { total: number; cells: [number, number][] }>;
  /** Real places for the "live" pings. */
  pings: { name: string; kind: string; place: string; lon: number; lat: number; color: string; icon: string }[];
};

export type Paged<T> = { items: T[]; total: number; totalCapped: boolean; page: number; pageSize: number; pages: number };

export type NearbyResult = {
  center: { lat: number; lon: number };
  radiusM: number;
  items: PoiSummary[];
  byCategory: { categoryId: number; count: number }[];
  total: number;
  area: { barangay: AreaRef | null; city: AreaRef | null; province: AreaRef | null; region: AreaRef | null } | null;
};

export type Suggestion =
  | { kind: "poi"; id: number; slug: string; name: string; detail: string; color: string | null }
  | { kind: "area"; code: string; level: AreaLevel; name: string; detail: string }
  | { kind: "subcategory"; id: number; categoryId: number; name: string; detail: string; color: string };

// --- Areas and analytics ---------------------------------------------------

export type CoverageLevel = "none" | "limited" | "typical" | "high";

export type AreaStat = {
  code: string;
  name: string;
  level: AreaLevel;
  parentName: string | null;
  count: number;
  areaKm2: number | null;
  /** Records per 100 km². */
  density: number | null;
  population: number | null;
  /** Records per 10,000 residents, when population is known. */
  per10k: number | null;
  share: number;
  coverage: CoverageLevel;
};

export type CategoryStat = { categoryId: number; slug: string; name: string; color: string; icon: string; count: number; share: number };

export type AreaDetail = {
  code: string;
  name: string;
  level: AreaLevel;
  kind: string | null;
  parents: AreaRef[];
  areaKm2: number | null;
  population: number | null;
  populationYear: number | null;
  count: number;
  density: number | null;
  per10k: number | null;
  rankInParent: number | null;
  siblings: number | null;
  coverage: CoverageLevel;
  bbox: [number, number, number, number] | null;
  center: [number, number] | null;
  categories: CategoryStat[];
  topSubcategories: { id: number; name: string; categoryId: number; count: number }[];
  children: AreaStat[];
  childLevel: AreaLevel | null;
};

export type InsightsOverview = {
  totals: { pois: number; categories: number; citiesCovered: number; cities: number; verified: number; withContact: number; withHours: number };
  byRegion: AreaStat[];
  byCategory: CategoryStat[];
  topCities: AreaStat[];
  leastCovered: AreaStat[];
  completeness: { bucket: string; count: number }[];
  lastUpdated: string | null;
};

export type DotGrid = { cell: number; points: [number, number, number][]; max: number };

// --- Staff -----------------------------------------------------------------

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: UserStatus;
  categoryScope: number[];
  regionScope: string[];
  mustChangePassword: boolean;
  /** How this session was started (only for the signed-in staff member's own session). */
  signInMethod?: "password" | "google";
  /** Profile photo (large and small), or null for initials. */
  avatarUrl: string | null;
  avatarThumbUrl: string | null;
};

export type StaffUser = SessionUser & {
  createdAt: string;
  lastLoginAt: string | null;
  /** The Google account connected for "Continue with Google", if any. */
  googleEmail: string | null;
};

/** A place where the staff member is signed in (Settings → My account). */
export type AccountSession = {
  /** Short public id of the session (never the session token). */
  id: string;
  current: boolean;
  method: "password" | "google";
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
};

export type AccountActivity = { id: number; action: string; summary: string | null; ip: string | null; userAgent: string | null; createdAt: string };

/** What waits for the six-digit code sent by email: a sign-in, or a new sign-in email (My account). */
export type EmailCodePurpose = "login" | "email";

/** The step that asks for the code sent by email. */
export type EmailCodeStep = {
  purpose: EmailCodePurpose;
  /** Where the code went; null while the account has no address that can receive email (one is asked for first). */
  email: string | null;
  /** Seconds the code still works (0 before the first one is sent). */
  expiresIn: number;
  /** Seconds until another code can be sent. */
  resendIn: number;
};

/** The staff member who just signed in. */
export type SignedInUser = { id: string; email: string; fullName: string; role: Role; mustChangePassword: boolean };

/** The answer to the email and password: signed in, or the code sent by email comes next. */
export type LoginResult = { ok: true; user: SignedInUser; code?: undefined } | { ok: true; code: EmailCodeStep; user?: undefined };

/** Settings → Accounts & security → Email codes (the app password is never sent back). */
export type EmailSettingsView = {
  /** The account emails come from; null before one is saved. */
  account: {
    user: string;
    host: string;
    port: number;
    /** False when the saved app password can't be read any more (the server's secret changed): enter it again. */
    passwordReadable: boolean;
  } | null;
  /** When a test email last went through with the account as saved; null until then. Codes and alerts wait for it. */
  testedAt: string | null;
  /** Why the last test email failed. */
  lastError: string | null;
  /** The switches as set: sign-in codes, and sign-in alerts. */
  codes: boolean;
  alerts: boolean;
  /** What is in force now: switched on, and a test email went through. */
  codesActive: boolean;
  alertsActive: boolean;
  /** How emails leave: by SMTP from the API, or through the website (where the API's host may block SMTP). */
  via: "smtp" | "relay";
  /** Staff accounts on addresses that can't receive email: they are asked for a real one at their next sign-in. */
  unreachableAccounts: number;
  /** Where test emails go: the administrator's own address, or null when it can't receive email. */
  testTo: string | null;
};

/** Everything Settings → My account shows. */
export type AccountOverview = {
  user: SessionUser;
  createdAt: string;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  passwordMinLength: number;
  /**
   * Set up by an administrator: enabled, sign-in asks for a code sent to the sign-in email; alerts, an email
   * follows every sign-in.
   */
  twoStep: { enabled: boolean; alerts: boolean; emailReachable: boolean };
  google: {
    /** An administrator has set up sign-in with Google and it is turned on. */
    available: boolean;
    email: string | null;
    linkedAt: string | null;
  };
  sessions: AccountSession[];
  activity: AccountActivity[];
};

/** Settings → Accounts & security → Sign in with Google (the client secret is never sent back). */
export type GoogleSignInConfig = {
  /** env: GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET on the server; settings: saved here; none: not set up. */
  source: "env" | "settings" | "none";
  clientId: string;
  hasSecret: boolean;
  enabled: boolean;
  autoLink: boolean;
  redirectUri: string;
  origin: string;
  linkedAccounts: number;
};

export type ImportTotals = { rowsRead: number; inserted: number; updated: number; unchanged: number; duplicates: number; rejected: number };

export type ImportJob = ImportTotals & {
  id: number;
  batchId: number;
  parentId: number | null;
  fileName: string;
  fileSize: number | null;
  format: ImportFormat | null;
  status: ImportJobStatus;
  stage: ImportStage;
  progress: number;
  rowsValid: number;
  rejectReasons: Record<string, number>;
  warnings: string[];
  errorMessage: string | null;
  hasErrorReport: boolean;
  detectedColumns: string[] | null;
  mapping: ColumnMapping | null;
  sampleErrors: { row: number; reason: string; name: string | null }[];
  timings: Record<string, number>;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type ImportBatch = {
  id: number;
  label: string;
  status: ImportBatchStatus;
  source: { id: number; name: string } | null;
  versionId: number | null;
  isFullSnapshot: boolean;
  createdBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  totals: ImportTotals;
  jobCount: number;
  jobsDone: number;
  missingCount: number | null;
  jobs?: ImportJob[];
};

export type DataSource = SourceRef & {
  slug: string;
  description: string | null;
  updateUrl: string | null;
  recordCount: number;
  lastImportAt: string | null;
  versionCount: number;
  createdAt: string;
};

export type DatasetVersion = {
  id: number;
  sourceId: number;
  label: string;
  isFullSnapshot: boolean;
  createdAt: string;
  batchId: number | null;
  stats: { inserted: number; updated: number; unchanged: number; missing: number; rejected: number; duplicates: number };
};

export type DuplicatePair = {
  id: number;
  score: number;
  distanceM: number;
  nameSimilarity: number;
  status: "pending" | "merged" | "dismissed";
  createdAt: string;
  a: PoiDetail;
  b: PoiDetail;
};

export type Correction = {
  id: number;
  kind: ReportKind;
  status: ReportStatus;
  message: string | null;
  proposed: Record<string, unknown>;
  reporterName: string | null;
  reporterEmail: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  resolutionNote: string | null;
  poi: PoiDetail | null;
};

export type ChangeEntry = {
  id: number;
  action: string;
  reason: string | null;
  changes: Record<string, [unknown, unknown]>;
  user: string | null;
  importJobId: number | null;
  correctionId: number | null;
  createdAt: string;
};

export type AuditEntry = {
  id: number;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string | null;
  details: Record<string, unknown>;
  user: { id: string; name: string; email: string } | null;
  ip: string | null;
  createdAt: string;
};

export type Dashboard = {
  totals: {
    imported: number;
    active: number;
    hidden: number;
    archived: number;
    incomplete: number;
    duplicatesMerged: number;
    needsReview: number;
    verified: number;
    correctionsPending: number;
    unclassified: number;
    missingInLatest: number;
  };
  byCategory: CategoryStat[];
  byRegion: AreaStat[];
  topProvinces: AreaStat[];
  topCities: AreaStat[];
  latestImports: ImportBatch[];
  addedByMonth: { month: string; count: number }[];
  worker: { online: boolean; lastSeen: string | null; queued: number; running: number };
};

export type ReportTable = {
  title: string;
  description: string;
  columns: { key: string; label: string; numeric?: boolean; percent?: boolean }[];
  rows: Record<string, string | number | null>[];
  chart?: { labelKey: string; valueKey: string; colorKey?: string };
  generatedAt: string;
  filters: Record<string, string>;
};

export type ApiErrorBody = { error: string; code?: string; fieldErrors?: Record<string, string>; retryAfter?: number };
