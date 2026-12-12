# Deploying BizFinder

BizFinder is three independently deployable parts:

| Part | Needs | Typical hosts |
|---|---|---|
| **Database** | PostgreSQL 15+ with PostGIS 3.3+, `pg_trgm`, `unaccent`, `citext` | **Neon**, Supabase, Amazon RDS, Google Cloud SQL, your own server, the `postgis/postgis` Docker image |
| **Backend** (API + worker) | Node.js 22.13+, `DATABASE_URL` | **Render**, Railway, Fly.io, a VPS, Docker |
| **Frontend** (website + console) | Node.js 22.13+, `BACKEND_URL` | **Vercel**, Netlify, Render, a VPS, Docker |

The browser only ever talks to the frontend: its `/api/*` route forwards requests to `BACKEND_URL`, streaming both ways. Cookies stay first-party and no CORS setup is needed, whichever hosts you choose. Uploads are sent in pieces of at most 4 MB, so they also pass through serverless platforms with request-size limits.

---

## Free hosting: Neon + Render + Vercel, step by step

```
visitor ──► Vercel (website + /api proxy) ──► Render (API + worker) ──► Neon (PostgreSQL + PostGIS)
            frontend/, region sin1              render.yaml, Singapore      Postgres 18, Singapore
```

All three run in Singapore, close to the Philippines. Allow about 30 minutes. You need a GitHub account (Render and Vercel deploy from a GitHub repository; a private one is fine) and accounts on [Neon](https://neon.com), [Render](https://render.com) and [Vercel](https://vercel.com) (sign up with GitHub).

### 1. Put the code on GitHub

Create an empty **private** repository on GitHub (no README), then in the project folder:

```bash
git init
git add .
git commit -m "BizFinder"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/bizfinder.git
git push -u origin main
```

`.gitignore` keeps your secrets and local data out of the repository: `backend/.env.local`, `frontend/.env.local`, the local database in `.local/` and uploads in `backend/storage/`. Check with `git status` before the first commit that none of them are listed.

### 2. Create the database on Neon

1. In the Neon console: **New project** → name `bizfinder`, **Postgres version 18**, region **AWS Asia Pacific (Singapore)**.
2. Open **Connect** and copy the connection string (`postgresql://…neon.tech/neondb?sslmode=require…`). Pooled or direct both work: BizFinder switches to the direct connection by itself.

### 3. Copy your data into Neon (from your computer)

Your local database already has every place, boundary, statistic, setting, logo and photo. Copy it in one command (keep the quotes):

```bash
npm run db:copy -- "postgresql://USER:PASSWORD@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
```

It takes a few minutes and ends with something like:

```
✔ 299,702 places copied; the database now uses 426 MB.

  Sign in as admin@bizfinder.ph with this temporary password (shown once):

      Kp7-wQ2-rTz-8Lm
```

**Write that password down** (lost it? see *Troubleshooting*). Because the demo password is public, the copy gives the administrator a new temporary one (you choose your own at the first sign-in) and suspends the other demo accounts until you reset them in *Users & roles*. Sign-in sessions and finished background jobs are not copied. The target must be empty; to copy again, create a new Neon project (or delete and recreate the database).

<details>
<summary>Start with an empty database instead</summary>

Point the backend at Neon for these commands only, then load the data from scratch (about 15 minutes; it downloads the OpenStreetMap export):

```powershell
$env:DATABASE_URL = "postgresql://…neon.tech/neondb?sslmode=require"
$env:ADMIN_EMAIL = "you@example.com"; $env:ADMIN_PASSWORD = "a long password of your own"
$env:BIZFINDER_DEMO = "0"   # no demo accounts with the public password
npm run db:migrate; npm run data:geo; npm run db:seed; npm run data:osm
```

(On macOS/Linux, `export DATABASE_URL=…` instead of `$env:`.)
</details>

### 4. Deploy the backend on Render

1. In the Render dashboard: **New → Blueprint**, connect GitHub and choose the repository. Render reads [`render.yaml`](../render.yaml): one free web service, `bizfinder-api`, in Singapore.
2. Render asks for two values:
   - `DATABASE_URL`: the Neon connection string from step 2.
   - `APP_URL`: the website's future address, `https://bizfinder.vercel.app` (or the project name you will use on Vercel). You can correct it in step 6.
3. **Apply.** The first build takes 3–5 minutes. When the service is *Live*, open `https://bizfinder-api.onrender.com/api/health` (your service's address): it should answer `{"status":"ok","database":"ok"}`.
4. In the service's **Environment** tab, copy the value of `PROXY_SECRET` (generated for you). The website needs the same value.

### 5. Deploy the website on Vercel

1. In Vercel: **Add New → Project** → import the repository.
2. **Root Directory**: click *Edit* and choose `frontend`. The framework is detected as Next.js; leave the build settings as they are ([`frontend/vercel.json`](../frontend/vercel.json) installs from the repository root and runs the functions in Singapore). Keep *Include files outside the root directory* enabled (the default).
3. **Environment Variables**:

   | Name | Value |
   |---|---|
   | `BACKEND_URL` | the Render address, e.g. `https://bizfinder-api.onrender.com` |
   | `APP_URL` | the Vercel address, e.g. `https://bizfinder.vercel.app` |
   | `PROXY_SECRET` | the value copied from Render in step 4 |

4. **Deploy** (2–3 minutes), then open the address.

### 6. Connect the two

If the Vercel address isn't exactly what you entered as `APP_URL` on Render, change it there (*Environment* → edit → *Save, rebuild and deploy*). It must be the exact `https://` address without a trailing slash: sign-in cookies and Google sign-in depend on it. Do the same on both sides if you later add your own domain.

### 7. Sign in and finish

1. Open `https://YOUR-SITE.vercel.app/login`, sign in as `admin@bizfinder.ph` with the temporary password from step 3, and choose your own password. Nothing else in the console opens until you do.
2. In **Settings → My account**, change the email to one you can open (sign-in codes go there once step 8 is done).
3. In **Users & roles**, give the other staff accounts new temporary passwords (that also reactivates them), or remove them.
4. Optional, **sign in with Google**: in Google Cloud, use `https://YOUR-SITE.vercel.app` as the JavaScript origin and `https://YOUR-SITE.vercel.app/api/auth/google/callback` as the redirect URI, then save the client ID and secret in *Settings → Accounts & security*.

From now on, every `git push` to `main` redeploys both automatically; database updates (migrations) run on Render each time it starts.

### 8. Email: sign-in codes and sign-in alerts (optional, recommended)

Without email, signing in needs only the password. (Wrong passwords always count: 5 in a row block sign-in with that email for 5 minutes, then 10, then 15 minutes each time.) With email:

- every sign-in with a password also asks for a **six-digit code sent to the person's email**, and so does changing a sign-in email (the code goes to the new address, and the old one is told);
- people get an **email after every sign-in** to their account (time, device, IP address), and when wrong tries block it.

Signing in with Google needs no code: Google has already checked the person.

The emails come from a Gmail account. Render's free plan blocks outgoing email (SMTP), so the API hands each message to a small function on the website, [`frontend/src/app/api/send-mail/route.ts`](../frontend/src/app/api/send-mail/route.ts), which Vercel runs:

```
Render (the API) ──► Vercel /api/send-mail ──► Gmail ──► the person
```

**The easy way, on Windows:** double-click **`setup-email.bat`** in the project folder. It opens each page, copies each value for you, and tests the Gmail account and the website before anything is switched on. The same by hand:

1. **Check the accounts.** Everyone needs an email they can open (*Users & roles*, or each person in *Settings → My account*). Accounts on `@bizfinder.ph`, such as the sample ones, are asked for a real address at their next sign-in. Then stay signed in as an administrator in that browser tab until you are done.
2. **Gmail app password.** Turn on 2-Step Verification for the Gmail account that will send the emails ([myaccount.google.com/security](https://myaccount.google.com/security)), then create an app password at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) and copy its 16 letters. A new Gmail account just for BizFinder is best: everyone who gets an email sees the address it came from.
3. **A secret** that only Vercel and Render know. On your computer:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

4. **Vercel** → the project → **Settings → Environment Variables**, add for *Production*:

   | Name | Value |
   |---|---|
   | `SMTP_USER` | the Gmail address |
   | `SMTP_PASSWORD` | the app password |
   | `MAIL_RELAY_SECRET` | the secret |

   Then **Deployments → the latest one → ⋯ → Redeploy**: settings only reach new deployments.
5. **Render** → `bizfinder-api` → **Environment**: add `MAIL_RELAY_SECRET` with the same secret and save. Render redeploys; from then on, signing in with a password needs a code.
6. In the tab where you are still signed in: **Settings → Accounts & security → Email and two-step sign-in → Send a test email**. If it doesn't work, it says why.

**If codes don't arrive**, or to switch codes off, delete `MAIL_RELAY_SECRET` on Render: once Render has redeployed, signing in needs only the password again. Gmail sends up to 500 emails a day, enough for about 250 sign-ins.

On your own computer or server, where SMTP isn't blocked, skip the relay: put `SMTP_USER` and `SMTP_PASSWORD` in `backend/.env.local` (or the server's environment) and restart the API.

### What to expect on the free plans

| | Free plan behaviour | What BizFinder does about it |
|---|---|---|
| **Render** | Sleeps after 15 minutes without visitors; the next visit waits about a minute while it starts. 512 MB of memory, 0.1 CPU, 750 instance hours a month, no disk. | Pages show *BizFinder is waking up* and retry by themselves; the `/api` proxy and page rendering wait for the backend instead of failing. The worker runs inside the API (`WORKER=embedded`), so no paid background worker or disk is needed. Render's *Starter* instance ($7/month) stays awake. |
| **Neon** | Sleeps after 5 minutes without queries and wakes in about a second. 1 GB of storage, 100 compute-hours a month. | The database uses about 430 MB. With nobody on the site BizFinder sends no queries at all (health checks and live-update polls don't touch the database), so Neon sleeps and the compute hours last. |
| **Vercel** | Functions run up to 300 seconds; request bodies up to 4.5 MB; billed by function time. | Uploads go in 4 MB pieces. Live updates use short polls (every 10 s in the console, 45 s on the public site) instead of a connection held open all day. |

**Big imports:** the free Render instance is small. Spreadsheets and ordinary files import fine from *Console → Imports*; for the full OpenStreetMap export (350 MB), run the import from your computer straight into Neon: set `DATABASE_URL` as in the box in step 3, then `npm run data:osm`.

### Troubleshooting

| Problem | Fix |
|---|---|
| Render build: `tsup: not found` | The build command must install development tools: `npm ci --include=dev && npm run build -w backend` (as in `render.yaml`). |
| Render log: `password authentication failed` or `could not connect` | Check `DATABASE_URL` on Render (copy it again from Neon → Connect). |
| Lost the temporary admin password, forgot a password, or sign-in is blocked after wrong tries | From your computer: `$env:DATABASE_URL = "<Neon connection string>"` then `npm run user:password -- admin@bizfinder.ph` prints a new temporary password (add `"new password"` to set one yourself). It also lifts a sign-in block and reactivates a suspended account. A block also ends by itself after 5 to 15 minutes. |
| Sign-in codes don't arrive | Look in the spam folder. *Settings → Accounts & security → Send a test email* says what's wrong (usually `MAIL_RELAY_SECRET` not exactly the same on Vercel and Render, or Vercel not redeployed after adding it). Nobody can sign in? Delete `MAIL_RELAY_SECRET` on Render: after its redeploy, the password is enough again (step 8). |
| Render log: `MAIL_RELAY_SECRET must be …` and the new version doesn't start | The secret is shorter than 24 characters: make a new one as in step 8 and put it on both sides. Until then Render keeps running the previous version. |
| You're signed out right after signing in | `APP_URL` on Render must be the exact `https://` Vercel address. |
| Pages keep saying *waking up* for minutes | Open the Render logs; the service may have failed to start (often `DATABASE_URL`). |
| Google: `redirect_uri_mismatch` | The redirect URI in Google Cloud must be `APP_URL` + `/api/auth/google/callback`. |
| Neon: `project size limit exceeded` | Storage is full (1 GB on the free plan): remove old imports' records you don't need, or upgrade. |

---

## Other setups

### One server with Docker Compose

```bash
cp .env.docker.example .env          # set POSTGRES_PASSWORD, APP_URL, ADMIN_PASSWORD
docker compose up -d --build         # database, migrations, API, worker and website
docker compose run --rm backend sh -c "node dist/load-geography.js && node dist/seed.js && node dist/import-osm.js"
```

Open `http://<server>:3000`. Put a reverse proxy (Caddy, Nginx, Traefik) in front for HTTPS and set `APP_URL=https://your-domain` so session cookies are marked Secure.

### Other hosts

**Database.** Create a database and enable the extensions (most managed providers allow this for the owner):

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS citext;
```

**Backend** (Render, Railway, Fly.io…):
- **Root directory:** the repository root (the backend uses the shared workspace).
- **Build:** `npm ci --include=dev && npm run build -w backend`
- **Release / pre-deploy:** `npm run migrate -w backend`
- **Start:** `npm run start -w backend`
- **Worker:** either `WORKER=embedded` on the API (one service; uploads and the worker share the machine), or a separate background service running `npm run worker -w backend` with the same environment. A separate worker needs `STORAGE_DIR` on a disk both services can read.
- **Image processing** uses `sharp`; `npm ci` installs its prebuilt binary for the host (Linux glibc or musl, macOS, Windows) automatically.
- Or deploy `backend/Dockerfile` (API by default; `node dist/worker.js` for the worker).

First data load without a local copy (once, from a shell on the backend or your computer with `DATABASE_URL` set):
```bash
npm run data:geo --workspace backend      # PSGC boundaries
npm run db:seed --workspace backend       # categories, sources, first administrator
npm run data:osm --workspace backend      # ~300,000 places from OpenStreetMap (5–8 minutes)
```

**Frontend** (Vercel, Netlify…):
- **Root directory:** `frontend`; install from the repository root (`cd .. && npm ci --include=dev`).
- **Build command:** `npm run build` · **Output:** Next.js default.
- **Environment:** `BACKEND_URL`, `APP_URL`, and `PROXY_SECRET` (same value as the backend); for the mail relay, also `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_RELAY_SECRET` (step 8).
- Or deploy `frontend/Dockerfile` (standalone Next.js server).

## Environment variables

**Backend** (`backend/.env.local` locally, platform settings in production)

| Variable | Required | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | `postgres://user:password@host:5432/bizfinder`; hosted databases with `?sslmode=require` (Neon: pooled or direct, the direct one is used) |
| `PORT`, `HOST` | no | API address (default `0.0.0.0:4000`; Render sets `PORT`) |
| `APP_URL` | yes in production | Public site address; `https://` makes session cookies Secure, and Google sign-in returns to `APP_URL/api/auth/google/callback` |
| `WORKER` | no | `separate` (default: run `npm run worker` too) or `embedded` (the worker runs inside the API; idle-friendly for databases that scale to zero) |
| `WORKER_IDLE_MINUTES` | no | Embedded worker: minutes it keeps checking for work after the last visitor (default 5) |
| `DATABASE_LISTEN` | no | LISTEN/NOTIFY between processes (default on, off with `WORKER=embedded`) |
| `PROXY_SECRET` | recommended across hosts | Same value as the frontend's: the backend then trusts the visitor IP the frontend forwards (sign-in limits, rate limits, audit log, sign-in alerts) |
| `STORAGE_DIR` | recommended | Folder for uploads and error reports (default `./storage`) |
| `DATABASE_POOL_MAX`, `DATABASE_WORKER_POOL_MAX` | no | Connections of the API (default 12) and of an embedded worker (default 6) |
| `CORS_ORIGINS` | no | Only if browsers call the API directly instead of through the frontend |
| `TRUST_PROXY` | no | Proxies trusted for client IPs (default: private networks) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | first run | First administrator created by the seed |
| `BIZFINDER_DEMO` | never in production | `1` creates demo staff accounts with a public password |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Sign in with Google. Alternatively enter them in *Settings → Accounts & security*; the environment wins when both are set |
| `MAIL_RELAY_SECRET` | no | Email through the website's mail relay (step 8); switches on sign-in codes and sign-in alerts. At least 24 characters, the same as on the frontend |
| `MAIL_RELAY_URL` | no | Only when the relay isn't at `APP_URL/api/send-mail`; must be `https://` |
| `SMTP_USER`, `SMTP_PASSWORD` | no | Email straight from the API, where SMTP isn't blocked (your own server): a Gmail address and an app password. `SMTP_HOST` and `SMTP_PORT` (default `smtp.gmail.com`, 465) for another provider. Also switches on sign-in codes |

**Frontend**

| Variable | Required | Meaning |
|---|---|---|
| `BACKEND_URL` | yes | Where the frontend reaches the API |
| `APP_URL` | yes in production | Public site address (link previews) |
| `PROXY_SECRET` | recommended across hosts | Same value as the backend's (see above) |
| `NEXT_PUBLIC_LIVE_MODE` | no | Live updates: `sse` (default) or `poll` (automatic on Vercel) |
| `BIZFINDER_DEMO` | no | `1` lists demo accounts on the sign-in page |
| `NEXT_PUBLIC_MAP_STYLE_LIGHT`, `_DARK`, `_STREETS` | no | Custom MapLibre style URLs (build-time) |
| `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_RELAY_SECRET` | for the mail relay | The Gmail address, its app password and the backend's `MAIL_RELAY_SECRET` (step 8). Read only by the server side; never prefix them with `NEXT_PUBLIC_`. `SMTP_HOST`, `SMTP_PORT` for another provider |

## Operating

- **Workers:** with `WORKER=separate`, run at least one worker; more workers process more files in parallel (each also respects *Settings → Imports → Files processed at once*). The dashboard warns when no worker is online.
- **Updates:** *Console → Sources → Update from link* imports a newer snapshot; `npm run data:osm` does the same for OpenStreetMap from a shell.
- **Statistics** refresh automatically after imports and edits; *Settings → System & jobs* can refresh them on demand.
- **Backups:** use your database provider's backups (Neon keeps a restore window) or `pg_dump`; also back up `STORAGE_DIR` if you keep uploaded files.
- **Sign in with Google:** in Google Cloud Console → Credentials, create an OAuth client ID (*Web application*) with your `APP_URL` as the JavaScript origin and `APP_URL/api/auth/google/callback` as the redirect URI, then save the ID and secret in *Settings → Accounts & security* (or the variables above). Each staff member connects their own Google account in *Settings → My account*.
- **Security checklist:** HTTPS, no account left on the demo password (`npm run db:copy` takes care of that), `BIZFINDER_DEMO` unset, `PROXY_SECRET` set on both apps, the database reachable only with its password over TLS, and email set up (step 8) so that signing in also needs a code sent by email. Secrets (`DATABASE_URL`, `SMTP_PASSWORD`, `MAIL_RELAY_SECRET`, the Google client secret) live only in the platforms' environment settings and your own `.env.local` files, never in the repository.
