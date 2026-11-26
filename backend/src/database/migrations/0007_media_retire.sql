-- A replaced or removed image is kept for a day before it is deleted, because cached pages
-- (and browsers) may still show it for a while. The worker removes retired, unused images.
ALTER TABLE media ADD COLUMN retired_at timestamptz;
CREATE INDEX media_retired_idx ON media (retired_at) WHERE retired_at IS NOT NULL;
