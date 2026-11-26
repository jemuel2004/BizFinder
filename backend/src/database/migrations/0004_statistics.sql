-- Pre-aggregated counts per city and category, refreshed by the worker after imports
-- and edits. Province, region and country figures are sums of these rows, so
-- dashboards and choropleths stay instant however large the directory grows.

CREATE MATERIALIZED VIEW stats_city_category AS
SELECT coalesce(city_code, '')          AS city_code,
       coalesce(province_code, '')      AS province_code,
       coalesce(region_code, '')        AS region_code,
       coalesce(category_id, 0)::smallint AS category_id,
       count(*)::int                                                                       AS total,
       count(*) FILTER (WHERE verification = 'verified')::int                              AS verified,
       count(*) FILTER (WHERE phone IS NOT NULL OR email IS NOT NULL OR website IS NOT NULL)::int AS with_contact,
       count(*) FILTER (WHERE opening_hours IS NOT NULL)::int                              AS with_hours,
       sum(completeness)::bigint                                                           AS completeness_sum
  FROM pois
 WHERE status = 'active'
 GROUP BY 1, 2, 3, 4;

CREATE UNIQUE INDEX stats_city_category_key ON stats_city_category (city_code, province_code, region_code, category_id);
CREATE INDEX stats_city_category_province_idx ON stats_city_category (province_code);
CREATE INDEX stats_city_category_region_idx ON stats_city_category (region_code);
