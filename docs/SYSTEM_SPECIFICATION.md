# BizFinder: System Specification

**A Philippine-wide Points of Interest Directory and Geographic Information System**

This is the refined specification behind the implementation in this repository. It keeps the eighteen features of the original brief and makes them precise and testable. Items marked **Added** did not exist in the brief; items marked **Clarified** existed but were ambiguous.

---

## 1. Purpose and objectives

BizFinder is a web-based GIS that gathers Points of Interest (POIs) across the Philippines (businesses, restaurants, shopping centers, hospitals, schools, universities, government offices, police and fire stations, banks, hotels, tourist attractions, transport terminals, parks and other public facilities) into one searchable directory and interactive map, and lets authorized staff manage, clean and analyze them.

| # | Objective | Measure |
|---|---|---|
| O1 | A centralized nationwide directory | ≥ 100,000 valid POIs from open data, each traceable to its source (**achieved: 301,741**) |
| O2 | Easy discovery | Search, filters, map and nearby search answer in under 0.5 s on the full dataset |
| O3 | Trustworthy data | Every record shows its source, license, dates, completeness and verification status |
| O4 | Geographic understanding | Distribution, density and coverage at region, province, city/municipality and barangay level |
| O5 | Sustainable upkeep | Newer datasets can be re-imported safely; corrections and staff edits survive re-imports |

## 2. Users and roles — **Added**

| Role | Purpose | Main permissions |
|---|---|---|
| Visitor (no account) | Find places | Search, map, nearby, insights, area pages; report problems; suggest missing places; download filtered results (limited) |
| Analyst | Study the data (read-only) | Dashboard, analytics, reports, downloads |
| Reviewer | Keep records correct | Dashboard; view places (details read-only); verify places and mark them for review; review visitors' corrections; read the data quality report |
| Data manager | Keep the data | Reviewer and analyst permissions + add, edit, hide and delete places; imports, sources and versions; duplicate checks; categories, geography and data jobs; the import and data-quality settings |
| Administrator | Run the system | Everything, including staff accounts and roles, site-wide settings (branding, directory, map, corrections, sign-in and security, downloads) and the audit log |

Access is decided by one permission table (`shared/src/permissions.ts`): every staff API endpoint checks it, and the console uses the same table for its menu, pages and buttons, so a role never sees a page or button it can't use. Settings are split by group: administrators change all of them, data managers only the data settings, and reviewers and analysts none (everyone manages their own profile, password and sessions in *My account*). Users & roles shows the full table. Staff can also be **scoped** to categories and/or regions; they can only change records inside their scope. Visitors never need an account.

## 3. Data foundation — **Added**

### 3.1 Sources
- **OpenStreetMap** via the weekly Humanitarian OpenStreetMap Team exports on HDX (points of interest, airports, ports, cultural places; optionally health, education and financial services). License **ODbL 1.0**.
- **Administrative boundaries:** the Philippine Standard Geographic Code (PSA) — 18 regions, 88 provinces/districts, 1,642 cities and municipalities, 42,008 barangays — with 10-digit PSGC codes.
- Any other dataset staff import (government registries, LGU lists, commercial data), each registered as a **data source** with type, license, attribution and an optional update link.

### 3.2 Taxonomy
Sixteen categories with about 110 subcategories: Food & Dining · Shopping & Retail · Health & Medical · Education · Government Offices · Police, Fire & Emergency · Banks & Finance · Hotels & Lodging · Tourism & Culture · Transport & Terminals · Automotive & Fuel · Parks & Recreation · Places of Worship · Business & Services · Public & Community Facilities · Other. Classification uses editable **rules** (`amenity=hospital → Hospital`, `shop=* → Specialty Store`, `man_made=bridge → excluded`) and **synonyms** for text categories ("botika", "palengke", "sari-sari store").

### 3.3 Record model
Name and other name · category and subcategory · street, house number, full address, ZIP code · barangay, city/municipality, province and region (PSGC codes) · latitude/longitude · phone, e-mail, website · opening hours (OpenStreetMap syntax) · description · original attributes · source, source record ID and link, source update date · first and last dataset version · status (active, hidden, archived, merged) · verification (unverified, verified, needs review, flagged) with note and reviewer · quality issues · fields locked by staff · created/updated timestamps and users.

### 3.4 Quality model — **Clarified**
- **Completeness (0–100):** name 15 · category 15 · area 10 · street or full address 15 · house number or ZIP 5 · phone 15 · website or e-mail 10 · opening hours 15. A record under the configurable threshold (default 45) counts as *incomplete*.
- **Valid record:** has a name (or, by setting, is named after its type), coordinates inside the Philippines (matched to a municipality or within ~5 km of one), and a category that is not excluded.
- **Issues:** unclassified · outside mapped boundaries · possible duplicate · missing from the latest snapshot · has open reports.
- **Verification** distinguishes imported information from information confirmed through an authoritative source; the confirming source is recorded.

## 4. Functional requirements

### A. Public portal

**1. Nationwide POI directory.** Browse all listed places; each card shows name, type, area, address and the facts it has (open now, phone, website). Each place has its own page (feature 5). Only *active* records that meet the visibility settings are shown.

**2. Advanced search and filtering.** Keyword search over names, other names, category names, synonyms and area names, tolerant of typos, accents and apostrophes (full-text + trigram similarity; "st lukes" finds "St. Luke’s") · **Added:** best match puts places that match every word first and ranks places of the named type above look-alike names ("hospital" lists hospitals before a signpost called "Hospital"; "pharmacy makati" lists pharmacies in Makati) · filters: category, subcategory, region → province → city/municipality, has phone/website/hours/address, verified only · sorting: best match, name, nearest first (uses the visitor's location), recently updated, most complete · filters combine and live in the URL so every result list can be shared · typeahead suggestions for places, categories and areas · **Added:** download of the current results as CSV or GeoJSON (with attribution, limited by a setting).

**3. Interactive map.** Places are drawn from server-side vector tiles: grouped into numbered bubbles at low zoom (so 300,000 records load in kilobytes), single colored points with names at street level · a filter panel in sections: name search, category chips (the eight largest, then "+N more"), a Places/Density switch and tools (measure, nearby) · click a place for its **place card** (feature 5b) · a list of places in the current view · density heatmap · straight-line distance measuring · map types: clean (light/dark), streets, satellite · the view and filters are kept in the URL · switch between map and directory with the filters preserved.

**4. Nearby discovery.** Choose a starting point: your location, a searched place or town, or **Pick on map** (only in that mode does a map click move the starting point; the pin can also be dragged) · radius from 0.5 km up to a configurable maximum · category chips with counts inside the radius · results sorted by distance · clicking a result or a map point opens its place card on the map; clicking empty map closes it · the barangay and city of the chosen point.

**5. POI profile.** Name, category, subcategory, verification badge, open-now status · full address with links to its barangay, city, province and region pages · coordinates · phone, website, e-mail (tap to call or open) · weekly opening hours with today highlighted · details from the source (cuisine, brand, operator, accessibility…) · map with directions · source, license, link to the original record, added and last-updated dates, completeness meter, explanation of the verification status · nearby places of the same type and others · **Added:** share, copy coordinates, "Suggest an edit", structured data (schema.org) for search engines. Missing fields are shown as "Not listed yet", never as errors.

**5b. Place card — Added.** A compact view of a place without leaving the map (map, nearby and area pages): a photo of the place (uploaded by staff, or a Wikimedia Commons photo taken there whose title names it, credited with author and license), otherwise a satellite view of the exact spot · type, name, address, open-now · phone and website · **Directions**, **View details** and **Share**.

**Added — Area pages.** Every region, province and city/municipality has a page: records, density per 100 km², rank among its siblings, coverage level, category mix, most common kinds of places, a boundary map with its places, and the list of its child areas (down to barangays).

### B. Geographic information and spatial analysis

**6. Distribution analysis.** Records per region, province and city/municipality, optionally per category · share of the national total · density per 100 km² · per 10,000 residents where population is loaded · comparison of up to four areas of any level across categories · areas with the most records.

**7. Density heatmap.** Heatmap from grid-aggregated vector tiles, filterable by category and name, on the sequential color ramp; choropleth maps shading regions, provinces or cities by records per 100 km² · **Added:** selecting an area (on the map or in the ranking) lights it up in place (a glowing outline; the other areas fade back; the view does not move) and shows its figures beside the map: places, density, rank, coverage and top categories, with a link to the area page · the home page map draws every ~9 km cell with places, brighter and larger where more are mapped, with a warm glow over the busiest areas; hovering a region or a quick search (hospitals, schools…) lights up those places.

**8. Coverage analysis — Clarified.** Each area gets a coverage level by comparing its record density with the **median** area at the same level: *none* (no records), *limited* (below a configurable share of the median, default 25%), *typical*, *high* (over twice the median). Coverage reports list the areas with limited or no records. **Rule:** fewer records is always described as fewer records *in the dataset*, never as fewer establishments; the caveat appears wherever coverage is shown.

**9. Distance and spatial search.** Radius search on the geodesic distance (PostGIS geography) · nearest-first ordering with a spatial index · bounding-box search for the map · filtering inside any administrative boundary · geodesic distance and bearing between two points (API) · reverse lookup: which barangay, city, province and region a point is in.

### C. Data management and administration

**10. Centralized POI database.** Create, view, edit, verify, hide, archive and delete records according to permissions · bulk actions (verify, mark for review, hide, list again, archive, move to another category, delete) · every change is recorded with field-level before/after values, the person, the reason and the time.

**11. Bulk import and processing — Clarified and extended.**
- Formats: CSV/TSV, Excel (.xlsx), JSON and NDJSON, GeoJSON and GeoJSON sequences, KML/KMZ, OpenStreetMap XML, Overpass API JSON, Shapefile (with reprojection from UTM and PRS92), GeoPackage, and ZIP archives of any of these.
- Many files at once (drag a folder), links, and one-click ready-made datasets; resumable chunked uploads of several gigabytes; parallel processing in a background worker.
- Automatic column mapping with a manual fallback dialog; automatic classification; coordinate validation and correction of swapped latitude/longitude; detection of projected coordinates.
- Re-import is idempotent: records are matched by source and source ID; only changed records are updated; unchanged records are not rewritten.
- **Summary per file and per import:** rows read, new, updated, unchanged, duplicates, rejected — with rejection reasons and a downloadable error report.
- Performance target: ≥ 10,000 rows per second end to end on a laptop for GeoJSON (**measured: 421,482 features read in 19 s, located in 16 s**).

**12. Duplicate detection and cleaning — Changed: automatic.** One place, one record. Two active records are the same place when they are the same kind of place (same subcategory, or one is unclassified), their names are identical (or nearly identical: similarity ≥ 0.85) and they are close: identical names within 60 m, nearly identical names within 25 m, chain names (20+ records) within 25 m, generic names ("Sari-sari Store") within 10 m — and nothing in the names tells them apart (different numbers, or words such as Male/Female, North/South, Night, Annex) · the record with the most information (verified, from an authoritative source, most complete, oldest) is kept, takes over the details it lacks, and the other is hidden as *merged* (its source reference stays, so re-imports never bring it back; links lead to the kept record) · this runs after every import and once a day over the whole directory; each run first re-checks earlier automatic merges and restores any that no longer meet the rules (thresholds are in Settings → Data quality) · staff adding a place by hand, or approving a suggested place, are stopped if it already exists at that spot · data quality report (field coverage, issues, completeness, quality per source, rejection reasons, duplicates merged).

**13. Dataset sources and updates.** A registry of sources (type, license, attribution, website, update link) · every import creates a dataset version with counts of new, modified, unchanged and possibly removed records · a **full snapshot** import flags records of that source that are no longer present as *missing from the latest snapshot* (never deleted automatically) · one-click update from a source's update link · complete import history.

**14. Verification and correction.** Visitors report a problem (wrong information, missing information, wrong location, closed, duplicate, other) and may propose corrected values; they can suggest missing places with a map pin · spam protection (honeypot, rate limits) · reviewers edit the proposed values, record a reason, approve or reject · approved values are **locked** so later imports don't overwrite them (configurable) · records with several open reports are flagged for review automatically · the history shows which values came from imports, corrections or staff.

**15. Users and access.** Staff accounts with roles and optional category/region scopes · temporary passwords shown once and changed at first sign-in · suspension (signs the person out everywhere) · at least one active administrator is always kept · **Added:** sign-in blocking (5 wrong passwords or codes in a row block that email for 5 minutes, then 10, then 15; also per internet connection) · **Added:** optional two-step sign-in with a six-digit code sent by email (one use, 10 minutes, only in the browser that asked for it; also when the sign-in email changes) and sign-in alerts by email · every important action in the audit log with person, IP and details · each person's activity view · **Added:** a profile for each person (name, and a profile photo cropped in the browser and stored in HD) · administrators can replace the site logo (fitted in the browser, transparency kept; shown in the header, console, sign-in page and browser tab) · images are stored in the database in two WebP sizes · **Added:** *Settings → My account* for every staff member: name and photo, sign-in email (confirmed with the password), password with a strength meter (signs out other devices), the devices they are signed in on with remote sign-out, and recent account activity · **sign in with Google** (OpenID Connect authorization code flow with PKCE, state and nonce; each person connects their own Google account, identified by its Google id; optional automatic connection when the verified Google email is the staff email; administrators set it up in Settings → Accounts & security and can disconnect a person's Google account) · administrators can change a person's email.

### D. Analytics and reporting

**16. Dashboard.** Imported records · valid (listed) records · hidden and archived · verified · incomplete · duplicates merged · corrections waiting · needing verification · unclassified · missing from the latest snapshot · records by category, region, top provinces and cities · records added per month · latest imports · worker status.

**17. Statistical reports.** Records by category · regional summary · provincial summary · top cities and municipalities · category comparison across areas · data completeness and quality · geographic coverage · import history — each filterable by area, category and date added, shown as a table and chart, printable · **Added:** a print template for every page (A4, letterhead, reference number, page *X of Y*, light colours) with dedicated layouts for reports (with signature lines), place fact sheets (satellite view, QR code) and area profiles.

**18. Export and download.** Records as CSV, Excel or GeoJSON with the active filters (public downloads limited; staff downloads up to a configurable limit), streamed so large exports don't exhaust memory · every row carries its source, license, source ID and PSGC codes, and every file carries the attribution text · reports as CSV or Excel.

**Added — Settings.** All configuration is grouped by area and editable without code: General · Directory & search · Map & visualization · Imports & processing · Data quality & duplicates · Corrections & feedback · Accounts & security · Exports & downloads, plus Categories & classification, Geography and System & jobs. Each setting has a description, limits, a default and a record of who changed it.

## 5. Non-functional requirements — **Added**

| Area | Requirement |
|---|---|
| Performance | Search, filters and nearby < 500 ms; map tiles < 300 ms first render, cached afterwards; pages usable on 3G-class connections (map data in vector tiles of a few kilobytes) |
| Scalability | Designed for 1–5 million records: set-based imports with PostgreSQL COPY, spatial (GiST) and text (GIN) indexes, pre-aggregated statistics, stateless API instances, any number of workers |
| Reliability | Imports run in a background job queue; interrupted jobs are detected and can be re-run safely; batches finish consistently even when files fail |
| Security | Passwords hashed with scrypt; HTTP-only session cookies (`__Host-` and Secure on HTTPS, renewed at every sign-in); optional sign-in with Google (OIDC with PKCE, state and nonce); sign-in blocking after repeated failures and optional email codes; temporary passwords replaced before any other action; Origin checks against forged requests; staff can see and end their own sessions; role checks on every staff endpoint; input validation; rate limits on public writes and sign-in; no secrets in the browser; security headers (Content-Security-Policy, HSTS) |
| Privacy | POIs are establishments, not people; reporter e-mail addresses are visible to staff only; IP addresses kept for abuse prevention and the audit log |
| Accessibility | WCAG 2.2 AA intent: keyboard navigation, visible focus, labelled controls, text alternatives, color never the only carrier of meaning, reduced-motion support |
| Usability and design | Mobile-first responsive layout; light and dark themes; calm, uncluttered layout with progressive disclosure; consistent motion (page transitions, staggered reveals, skeleton loading); **live updates**: open pages follow changes to settings, the logo, profiles, corrections and data without reloading |
| Maintainability | TypeScript end to end; shared types and validation; modules per area; SQL migrations; documented commands |
| Portability | Frontend and backend deploy independently (Docker, PaaS, VPS); the frontend reaches the backend through one variable (`BACKEND_URL`) |

## 6. Licensing and attribution — **Added**

OpenStreetMap data is © OpenStreetMap contributors under the ODbL: the site footer, place pages and every export carry the attribution, and exports of the database must remain under the ODbL. Boundary data is MIT-licensed. Basemap credits are displayed on every map.

## 7. Acceptance criteria — **Added**

1. The directory holds at least 100,000 active records from open data, each with a source and license. *(301,741)*
2. A search for "hospital" filtered to one region returns ranked results in under a second, and the URL reproduces the result.
3. The map shows the whole country with grouped markers in under 3 seconds on a broadband connection and individual places at street level.
4. Nearby search returns places sorted by distance within the chosen radius, with distances.
5. Importing a CSV with Filipino-style headers maps its columns automatically; rows outside the Philippines, without names or with invalid coordinates are rejected with reasons; swapped coordinates are corrected.
6. Re-importing the same file reports all rows as unchanged and creates no duplicates.
7. A full-snapshot import flags records that disappeared from the source.
8. Approving a correction changes the record, records the reason in its history, and the corrected value survives the next import.
9. Merging a duplicate keeps one listed record and preserves the other's source reference.
10. Each role sees only the console sections and buttons its permissions allow, the API refuses everything else (403), and a page opened from an old link explains that it isn't part of the role; scoped staff cannot change records outside their scope.
11. Exports include source, license and attribution; reports download as CSV and Excel.
12. Coverage views always state that fewer records do not mean fewer establishments.
13. Five wrong passwords in a row block sign-in with that email for 5 minutes, even with the right password, and longer after further failures; with email set up, a sign-in also needs the six-digit code sent by email, which works once, for 10 minutes, in the browser that asked for it.

## 8. Future enhancements

- Population figures per province and municipality (PSA census) for per-capita coverage on every level
- Business-owner claims of their listing; photos; reviews
- Routing and travel time (OSRM) for "nearest by road"
- Filipino-language interface; offline-capable mobile app
- Scheduled automatic updates from source links; change notifications for watched areas
