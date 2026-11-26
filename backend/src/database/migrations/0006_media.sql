-- Images: the site logo, staff profile photos and place photos. They are stored in the
-- database (two WebP sizes each), so they survive redeploys on hosts without a persistent
-- disk and are included in database backups. Every upload is a new row, so an id always
-- serves the same picture and can be cached forever.
CREATE TABLE media (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('logo', 'avatar', 'place_photo')),
  mime        text NOT NULL,
  width       int NOT NULL,
  height      int NOT NULL,
  data        bytea NOT NULL,
  thumb       bytea NOT NULL,
  bytes       int NOT NULL,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN avatar_id uuid REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE pois ADD COLUMN photo_id uuid REFERENCES media(id) ON DELETE SET NULL;
CREATE INDEX pois_photo_idx ON pois (photo_id) WHERE photo_id IS NOT NULL;

-- Photos of places found on Wikimedia Commons (geotagged near the place, with a title that
-- names it). Checked once per place and again after 60 days; url is null when none was found.
CREATE TABLE poi_photo_lookups (
  poi_id      bigint PRIMARY KEY REFERENCES pois(id) ON DELETE CASCADE,
  url         text,
  thumb_url   text,
  page_url    text,
  title       text,
  author      text,
  license     text,
  checked_at  timestamptz NOT NULL DEFAULT now()
);
