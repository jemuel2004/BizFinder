# BizFinder

A Philippine-wide **points of interest directory and geographic information system**. Visitors search, filter and map hospitals, schools, banks, government offices, restaurants, terminals and 300,000 other places; staff import and clean the data, review corrections and duplicates, and analyse how places are distributed across regions, provinces, cities and barangays.

| Folder | What it is | Runs on | Deploys as |
|---|---|---|---|
| [`frontend/`](frontend) | Next.js 16 web app: public portal and staff console (React 19, Tailwind CSS 4, MapLibre GL, motion, Recharts). No database access. | port 3000 | `frontend/Dockerfile`, Vercel, Netlify, any Node host |
| [`backend/`](backend) | Express 5 REST API and background worker on PostgreSQL + PostGIS. | port 4000 | `backend/Dockerfile`, Render, Railway, Fly.io, any Node host |
| [`shared/`](shared) | Types, taxonomy, settings registry, permissions, validation and formatting used by both. | — | bundled into both |
| [`docs/`](docs) | [System specification](docs/SYSTEM_SPECIFICATION.md) · [Deployment guide](docs/DEPLOYMENT.md) | | |

## Quick start (Windows)

You need **Node.js 22.13+** and **PostgreSQL 18** installed (the EnterpriseDB installer). Nothing else: the setup copies PostgreSQL into `.local/`, adds the PostGIS bundle and runs its own server on port **5434**, without admin rights and without touching any system PostgreSQL.

1. Double-click **`setup.bat`** (first time only, about 10 minutes). It installs dependencies, creates the database, loads the 42,000 barangay boundaries, the categories and staff accounts, and imports about 300,000 places from OpenStreetMap.
2. Double-click **`start-dev.bat`** and open **http://localhost:3000**.

The staff console is at **http://localhost:3000/admin**. With `BIZFINDER_DEMO=1` (the default for local development) the sign-in page lists the demo accounts; they all use the password `BizFinder#2026`:

| Role | Email | Can |
|---|---|---|
| Administrator | `admin@bizfinder.ph` | everything: staff accounts and roles, all settings (branding, sign-in, security), the audit log |
| Data manager | `data@bizfinder.ph` | places (add, edit, delete), imports, sources, data quality, categories, geography, data jobs, the import and data-quality settings, analytics and downloads |
| Reviewer | `reviewer@bizfinder.ph` | view and verify places, review visitors' corrections, read the data quality report |
| Analyst | `analyst@bizfinder.ph` | dashboard, analytics, reports and downloads (read-only) |

Each role sees only its own pages and buttons; the API refuses the rest. The full table is in `shared/src/permissions.ts` and on the *Users & roles* page.

On the sign-in page you can also click a demo account to sign in with it. Passwords are case-sensitive (the form warns when Caps Lock is on). After 5 wrong tries in a row, sign-in with that email is blocked for 5 minutes (then 10, then 15); a forgotten password, a blocked or a suspended account is fixed with `npm run user:password -- <email>` (prints a temporary password) or `npm run user:password -- <email> "new password"`.

## Running the backend and frontend

| Double-click | Or run | Starts | Address |
|---|---|---|---|
| `start-dev.bat` | `npm run start:dev` | database, API, worker and website | http://localhost:3000 |
| `start-backend.bat` | `npm run dev:backend` | database, API and worker | http://localhost:4000/api/health |
| `start-frontend.bat` | `npm run dev:frontend` | the website only (start the backend first) | http://localhost:3000 |
| `setup.bat` | `npm run setup` | first-time setup (add `--skip-data` to skip the OpenStreetMap download) | |

On macOS or Linux use `./start.sh setup|dev|backend|frontend|prod` with your own PostgreSQL + PostGIS (set `DATABASE_URL` in `backend/.env.local`), or Docker: `cp .env.docker.example .env && docker compose up -d --build`.

Every start also:
- starts the local database if it is stopped, and applies any new database updates (migrations);
- notices when BizFinder is already running and only starts the missing part, instead of failing with "port in use";
- restarts the API, worker or website automatically if one of them stops unexpectedly.

While the backend restarts, the website waits up to 12 seconds and retries instead of showing an error.

**Production mode:** `npm run build` then `npm start` (or `node scripts/start.mjs prod`).

**Deploy for free (Neon + Render + Vercel):** follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). In short: push the code to GitHub, create a Neon project (Postgres 18, Singapore), copy your local data into it with `npm run db:copy -- "<neon connection string>"`, create the backend from [`render.yaml`](render.yaml) (Render → New → Blueprint) and the website on Vercel with root directory `frontend`.

The local database keeps running in the background after you close the app. Manage it with `npm run db:start|db:stop|db:status|db:psql -w backend`; `npm run db:reset -w backend` recreates it empty (development only).

## Importing data

Staff import from **Console → Imports**: drop any number of files or a whole folder, paste links, or pick a ready-made dataset. Files upload in resumable 4 MB pieces, several at once, and the worker processes several files in parallel.

| Format | Notes |
|---|---|
| CSV, TSV, TXT | Delimiter and encoding detected (UTF-8 or Windows-1252). Columns such as "Business Name", "Contact No.", "Brgy", "City/Municipality" or "Latitude (DD)" are recognised automatically; a dialog asks when they aren't. |
| Excel `.xlsx` | Every sheet with a header row, streamed. |
| JSON, NDJSON | Arrays of records, nested `{lat, lng}` objects, Overpass API output. |
| GeoJSON, GeoJSONSeq | Points, lines and polygons (polygons become their centroid). Streamed with a custom parser: a 350 MB file never sits in memory. |
| KML, KMZ | Placemarks with `ExtendedData`. |
| OpenStreetMap XML | Tagged nodes and ways. |
| Shapefile | `.shp` + `.dbf` (+ `.prj`, `.cpg`), zipped or uploaded together; UTM 50–52N, PRS92 and Web Mercator are reprojected. |
| GeoPackage | Every feature table. |
| ZIP | Expanded into one import per file inside. |

Every row is validated (name, coordinates inside the Philippines, swapped latitude/longitude fixed, e-mails and websites checked), classified into the taxonomy, matched to its barangay, city/municipality, province and region, and compared with existing records from the same source (new, changed, unchanged). Rejected rows go to a downloadable CSV report.

**Duplicates are merged automatically (one place, one record).** A new record that is the same place as an existing one (the same kind of place, the same or nearly the same name, a few meters apart, nothing in the names telling them apart) is merged into the more complete record, after every import and in a daily check of the whole directory. See *Console → Data quality* and the thresholds in *Settings → Data quality*.

## Logo, profile photos and place photos

- **Logo:** *Settings → General → Logo* (administrators). Fit it in the square, zoom out to leave space; transparency is kept. It replaces the built-in mark in the header, footer, console, sign-in page and browser tab.
- **Profile photo:** click your name in the console header → *My profile* → *Change photo*, then crop it in the circle.
- **Place photos:** open a place in *Console → Places* → *Photo* → *Upload a photo*. Without one, visitors see a matching Wikimedia Commons photo taken at that spot (credited), or a satellite view.

Pictures are cropped in the browser, then stored in HD (WebP, two sizes) in the database, so they survive redeploys and are part of database backups.

## Staff accounts and sign-in with Google

Every staff member manages their own account in **Settings → My account** (also in the menu under their name): name and profile photo, sign-in email (confirmed with the current password), password (with a strength meter; changing it signs out their other devices), the browsers and devices they are signed in on (sign out one, or all others), and the recent activity on their account. Administrators can also change a person's email, or disconnect their Google account, in **Users & roles**.

**Sign in with Google** (optional):

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **OAuth client ID** of type *Web application*.
2. Add your `APP_URL` (for example `http://localhost:3000`) as an *Authorized JavaScript origin* and `APP_URL/api/auth/google/callback` as an *Authorized redirect URI*.
3. Paste the client ID and secret in **Settings → Accounts & security → Sign in with Google** (or set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for the backend).
4. Each staff member connects their Google account in **Settings → My account**; from then on the sign-in page offers **Continue with Google**. An administrator can also let staff connect automatically on their first Google sign-in when the verified Google email is their staff email.

Google identifies a person by their Google account id, never by the email alone, and every sign-in is checked with state, PKCE and nonce.

## Security

- **Passwords** are hashed with scrypt (N = 2^15; older hashes are upgraded at the next sign-in). Unknown addresses take the same time as real ones, so the sign-in form doesn't reveal who has an account.
- **Blocking:** 5 wrong passwords or codes in a row block sign-in with that email for 5 minutes, the next 5 for 10, then 15 minutes each time, even with the right password. It is kept in the database, works the same for addresses without an account, and the number is set in *Settings → Accounts & security*. Each internet connection is also limited to 60 failed sign-ins in 15 minutes. `npm run user:password -- <email>` lifts a block.
- **Two-step sign-in:** set up in **Settings → Accounts & security → Email codes**, in three steps: connect a Gmail address with an app password, send a test email, turn codes on ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), step 8). From then on, signing in with a password and changing a sign-in email also need a six-digit code sent by email. A code works once, for 10 minutes, only in the browser that asked for it; wrong codes count as wrong passwords; only hashes are stored. Signing in with Google needs no code. The app password is stored encrypted (AES-256-GCM) and never shown again; codes only switch on after a test email went through, and `npm run email:off` switches them off from the command line if email ever stops working.
- **Sign-in alerts** by email (their own switch, next to the codes): after every sign-in (time, device, IP address), when wrong tries block an account, and to the old address when the sign-in email changes.
- **Temporary passwords** (new accounts, resets, `npm run db:copy`) must be replaced first: until then the API refuses every other staff request.
- **Sessions** are kept in PostgreSQL (only a SHA-256 hash of the token) behind an HttpOnly, SameSite=Lax cookie, named `__Host-…` and Secure on HTTPS. Signing in always starts a new session; changing the password, a reset or a suspension ends the others.
- **Forged requests:** anything that changes data must come from the site itself (Origin check), on top of the SameSite cookie.
- **Headers:** the API answers with a deny-all Content-Security-Policy, `nosniff`, `X-Frame-Options: DENY` and HSTS on HTTPS; the website limits framing, plugins, `<base>` and form targets, and also sends HSTS.
- Every request is validated (zod), all SQL is parameterised, every staff endpoint checks the role's permissions (hiding a button is never the only protection), errors never show database details, and important actions go to the audit log.

`npm test -w backend` checks sign-in blocking, codes, the email setup and sessions against the local database (it refuses to run against any other).

## Cookies

A banner asks each visitor once (and again after six months) which cookies the site may keep: **Essential only** or **Accept all**, with the details under **Cookie settings** (also in the site footer and in *My account*). It never blocks the page. Essential cookies (the sign-in session, the email-code and Google sign-in checks, and the answer itself) are always on. The preference cookie remembers the theme and the map style, and is written only with permission; without it, both last for the visit. There are no advertising, analytics or tracking cookies. The page `/cookies` lists every cookie, what it does and how long it is kept.

## Printing

Every page prints on A4 with the site's letterhead, the page title, who printed it and when, a reference number, and *Page X of Y* on every page; navigation, buttons and maps are left out and dark mode prints light. Three pages have their own printed layout: a **report** (Reports & exports, with Prepared/Reviewed/Approved signature lines), a **place fact sheet** (with a satellite view and a QR code to the live page) and an **area profile**.

## Live updates

Open pages update by themselves: a new logo, site name or announcement, a changed profile photo or name, new corrections and finished imports show without reloading, in every open tab and for other staff (server-sent events from `GET /api/live`, relayed between tabs).

From the command line: `npm run import -w backend -- ./folder-or-files --source "DOH Facilities" --kind government [--snapshot]`, and `npm run data:osm -w backend [-- --all]` to refresh the OpenStreetMap places.

**Measured on this project's laptop:** the full Philippine OpenStreetMap export (421,482 features, 350 MB GeoJSON) reads in 19 s, is matched to 42,000 barangay boundaries in 16 s and merged in about a minute. Re-importing unchanged data touches no rows.

## Where things are

```
backend/src/
  server.ts · worker.ts · app.ts       API entry, worker entry, Express app
  config/                              environment and the connection pool
  modules/                             one router per area: public, pois, areas, tiles, insights, exports, live,
                                       auth (sign-in, My account, Google), media,
                                       admin/{dashboard, pois, imports, sources, quality, corrections, analytics,
                                       users, audit, settings, google, email}
  lib/imports/                         the import engine: readers/ (csv, xlsx, json, xml, shapefile, gpkg), formats,
                                       normalize (column mapping and cleaning), classifier, copy (COPY writer),
                                       pipeline (stages), uploads (chunked), batches, runner
  lib/                                 pois (search), tiles (vector tiles), stats, geo, duplicates, exports,
                                       auth (sessions, passwords, Google, sign-in blocks, email codes),
                                       mail (email settings, sending, security emails), secret-box (encrypted
                                       secrets in the database), events (live updates), media, …
  database/                            migrations/, migrate, seed, local-db.mjs, loaders/ (geography, OSM, files)
frontend/src/
  app/(public)/                        home, directory, map, places/[id], nearby, insights, areas, about, suggest,
                                       cookies (cookie policy)
  app/admin/                           dashboard, places, imports, sources, quality, corrections, analytics,
                                       reports, users, audit, settings/[account|group|taxonomy|geography|system]
  app/api/[...path]/route.ts           forwards /api to the backend (so the two can be hosted anywhere)
  app/api/send-mail/route.ts           mail relay for the backend's emails, where its host blocks SMTP (step 8)
  components/                          ui/ (design system), layout/, poi/, map/, charts/, insights/, admin/, home/,
                                       live/ (live updates), print/ (print template), auth/
  lib/                                 api (server), client (browser), uploader (chunked uploads), meta, live,
                                       cookies + cookie-consent (the cookie banner's names and state)
shared/src/                            constants, taxonomy, settings, permissions, types, validation, format, opening-hours
```

## Data and licenses

| Data | Source | License |
|---|---|---|
| Places | [OpenStreetMap](https://www.openstreetmap.org/copyright) via the weekly HOT exports on [HDX](https://data.humdata.org/organization/hot) | ODbL 1.0 — exports carry the attribution |
| Regions to barangays | PSA PSGC via [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) | MIT |
| Basemaps | [OpenFreeMap](https://openfreemap.org) (vector), Esri World Imagery (satellite) | ODbL / Esri terms |

Fewer records in an area means fewer *mapped* places, not necessarily fewer establishments: the analytics say so wherever coverage is shown.
