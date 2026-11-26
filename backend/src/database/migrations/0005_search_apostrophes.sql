-- Apostrophes join a word instead of splitting it: "St. Luke's Medical Center" is found by "st lukes",
-- "Max's" by "maxs". Name matching (norm_name) and the full-text column use the same rule, and the
-- search query applies it too (queryTerms in src/lib/pois.ts). Rebuilding the two columns rewrites
-- the table once (about a minute for 300,000 places).

SET LOCAL maintenance_work_mem = '256MB';

-- Accent-free text with apostrophes (straight, curly, modifier letter, backtick, acute) removed.
CREATE OR REPLACE FUNCTION search_text(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT translate(public.f_unaccent(coalesce($1, '')), '''’‘ʼ`´', '') $$;

CREATE OR REPLACE FUNCTION norm_name(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT btrim(regexp_replace(lower(public.search_text($1)), '[^a-z0-9]+', ' ', 'g')) $$;

ALTER TABLE pois
  DROP COLUMN name_norm,
  DROP COLUMN search,
  ADD COLUMN name_norm text GENERATED ALWAYS AS (public.norm_name(name)) STORED,
  ADD COLUMN search tsvector GENERATED ALWAYS AS (
       setweight(to_tsvector('simple', public.search_text(coalesce(name, '') || ' ' || coalesce(alt_name, ''))), 'A')
    || setweight(to_tsvector('simple', public.search_text(keywords)), 'B')
    || setweight(to_tsvector('simple', public.search_text(coalesce(street, '') || ' ' || coalesce(address_full, ''))), 'C')) STORED;

CREATE INDEX pois_name_trgm_idx ON pois USING gin (name_norm gin_trgm_ops);
CREATE INDEX pois_search_idx ON pois USING gin (search);
ANALYZE pois;
