-- BizFinder foundation: extensions, text helpers, Philippine geography (PSGC),
-- staff accounts, sessions, audit log and system settings.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS citext;

-- Per-import scratch tables live here and are dropped when an import finishes.
CREATE SCHEMA IF NOT EXISTS staging;

-- unaccent() is only STABLE; this wrapper is IMMUTABLE so generated columns and indexes can use it.
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  SET search_path = public, extensions, pg_catalog
AS $$ SELECT unaccent('unaccent', $1) $$;

-- Lowercase, accent-free, punctuation-free text used for matching and duplicate detection.
-- Calls are schema-qualified: PostgreSQL 17+ builds indexes with a restricted search_path.
CREATE OR REPLACE FUNCTION norm_name(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT btrim(regexp_replace(lower(public.f_unaccent($1)), '[^a-z0-9]+', ' ', 'g')) $$;

CREATE OR REPLACE FUNCTION make_slug(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT coalesce(nullif(left(btrim(regexp_replace(lower(public.f_unaccent($1)), '[^a-z0-9]+', '-', 'g'), '-'), 80), ''), 'place') $$;

-- --- Geography: PSGC region → province/district → city/municipality → barangay ---

CREATE TABLE regions (
  code            text PRIMARY KEY,               -- 10-digit PSGC code
  name            text NOT NULL,
  short_name      text,
  island_group    text CHECK (island_group IN ('luzon', 'visayas', 'mindanao')),
  area_km2        numeric,
  population      bigint,
  population_year int,
  geom            geometry(MultiPolygon, 4326),
  centroid        geometry(Point, 4326)
);

CREATE TABLE provinces (
  code            text PRIMARY KEY,
  region_code     text NOT NULL REFERENCES regions(code),
  name            text NOT NULL,
  kind            text,                           -- province | district
  area_km2        numeric,
  population      bigint,
  population_year int,
  geom            geometry(MultiPolygon, 4326),
  centroid        geometry(Point, 4326)
);
CREATE INDEX provinces_region_idx ON provinces (region_code);

CREATE TABLE cities (
  code            text PRIMARY KEY,
  province_code   text NOT NULL REFERENCES provinces(code),
  region_code     text NOT NULL REFERENCES regions(code),
  name            text NOT NULL,
  kind            text,                           -- city | municipality | submunicipality
  area_km2        numeric,
  population      bigint,
  geom            geometry(MultiPolygon, 4326),
  centroid        geometry(Point, 4326)
);
CREATE INDEX cities_province_idx ON cities (province_code);
CREATE INDEX cities_region_idx ON cities (region_code);

CREATE TABLE barangays (
  code            text PRIMARY KEY,
  city_code       text NOT NULL REFERENCES cities(code),
  name            text NOT NULL,
  geom            geometry(MultiPolygon, 4326),
  centroid        geometry(Point, 4326)
);
CREATE INDEX barangays_city_idx ON barangays (city_code);

-- Boundaries cut into small pieces (ST_Subdivide) so point-in-polygon lookups for
-- hundreds of thousands of imported points stay fast.
CREATE TABLE city_parts (
  code text NOT NULL REFERENCES cities(code) ON DELETE CASCADE,
  geom geometry(Geometry, 4326) NOT NULL
);
CREATE INDEX city_parts_geom_idx ON city_parts USING gist (geom);

CREATE TABLE barangay_parts (
  code text NOT NULL REFERENCES barangays(code) ON DELETE CASCADE,
  geom geometry(Geometry, 4326) NOT NULL
);
CREATE INDEX barangay_parts_geom_idx ON barangay_parts USING gist (geom);

CREATE INDEX regions_geom_idx ON regions USING gist (geom);
CREATE INDEX provinces_geom_idx ON provinces USING gist (geom);
CREATE INDEX cities_geom_idx ON cities USING gist (geom);
CREATE INDEX barangays_geom_idx ON barangays USING gist (geom);
CREATE INDEX regions_name_trgm ON regions USING gin (norm_name(name) gin_trgm_ops);
CREATE INDEX provinces_name_trgm ON provinces USING gin (norm_name(name) gin_trgm_ops);
CREATE INDEX cities_name_trgm ON cities USING gin (norm_name(name) gin_trgm_ops);
CREATE INDEX barangays_name_trgm ON barangays USING gin (norm_name(name) gin_trgm_ops);

-- --- Staff accounts --------------------------------------------------------------

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                citext NOT NULL UNIQUE,
  full_name            text NOT NULL,
  password_hash        text NOT NULL,
  role                 text NOT NULL CHECK (role IN ('admin', 'data_manager', 'reviewer', 'analyst')),
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  category_scope       smallint[] NOT NULL DEFAULT '{}',   -- empty = every category
  region_scope         text[] NOT NULL DEFAULT '{}',       -- empty = every region
  must_change_password boolean NOT NULL DEFAULT false,
  last_login_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE sessions (
  id           text PRIMARY KEY,                  -- sha256 of the cookie token
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ip           inet,
  user_agent   text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE login_attempts (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email      citext NOT NULL,
  ip         inet,
  success    boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_recent_idx ON login_attempts (created_at);

CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity_type text,
  entity_id   text,
  summary     text,
  details     jsonb NOT NULL DEFAULT '{}',
  ip          inet,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_user_idx ON audit_logs (user_id, created_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

CREATE TABLE system_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL
);
