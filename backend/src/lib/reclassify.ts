import { sql } from "@/config/database";
import { emit } from "@/lib/events";
import { Classifier } from "@/lib/imports/classifier";
import { queueStatsRefresh } from "@/lib/jobs/queue";

/**
 * Re-runs classification over imported records after the taxonomy or its rules
 * change, using each record's stored tags and original category text. Records
 * whose category staff set by hand (a locked field) are left alone.
 */
export async function reclassifyAll(progress: (share: number) => Promise<void> = async () => {}) {
  const classifier = await Classifier.load();
  const [range] = await sql<{ lo: number; hi: number }[]>`SELECT coalesce(min(id), 0)::bigint AS lo, coalesce(max(id), 0)::bigint AS hi FROM pois`;
  const lo = Number(range.lo);
  const hi = Number(range.hi);
  const step = 10_000;
  let changed = 0;
  for (let start = lo; start <= hi; start += step) {
    const rows = await sql<{ id: string; name: string; tags: Record<string, string>; subcategory_id: number | null }[]>`
      SELECT id, name, tags, subcategory_id FROM pois
       WHERE id BETWEEN ${start} AND ${start + step - 1} AND origin = 'import' AND status <> 'merged' AND NOT ('subcategory_id' = ANY(locked_fields))`;
    const ids: number[] = [];
    const subs: number[] = [];
    const cats: number[] = [];
    const hints: (string | null)[] = [];
    const unclassified: boolean[] = [];
    for (const r of rows) {
      const tags = r.tags ?? {};
      const c = classifier.classify(tags, [tags["source:category"], tags.fclass], r.name);
      if (c.excluded || c.subcategoryId === r.subcategory_id) continue;
      ids.push(Number(r.id));
      subs.push(c.subcategoryId);
      cats.push(c.categoryId);
      hints.push(c.hint);
      unclassified.push(c.unclassified);
    }
    if (ids.length) {
      await sql`
        UPDATE pois p SET subcategory_id = u.sub, category_id = u.cat, category_hint = u.hint, updated_at = now(),
               issues = CASE WHEN u.unclassified THEN array_append(array_remove(p.issues, 'unclassified'), 'unclassified') ELSE array_remove(p.issues, 'unclassified') END
          FROM unnest(${ids}::bigint[], ${subs}::int[], ${cats}::smallint[], ${hints}::text[], ${unclassified}::boolean[]) AS u(id, sub, cat, hint, unclassified)
         WHERE p.id = u.id`;
      await sql`
        INSERT INTO poi_changes (poi_id, action, reason, changes)
        SELECT u.id, 'updated', 'Reclassified after a taxonomy change', jsonb_build_object('subcategory_id', jsonb_build_array(NULL, u.sub))
          FROM unnest(${ids}::bigint[], ${subs}::int[]) AS u(id, sub)`;
      changed += ids.length;
    }
    await progress(hi > lo ? (start - lo) / (hi - lo) : 1);
  }
  await refreshKeywords();
  await queueStatsRefresh();
  await emit("pois_changed");
  return { changed };
}

/** Rebuilds the search keywords (category and area names) after renames or reclassification. */
export async function refreshKeywords(subcategoryId?: number) {
  const res = await sql`
    UPDATE pois p SET keywords = concat_ws(' ', sc.name, array_to_string(sc.synonyms, ' '), k.name,
             (SELECT name FROM barangays WHERE code = p.barangay_code), (SELECT name FROM cities WHERE code = p.city_code),
             (SELECT name FROM provinces WHERE code = p.province_code))
      FROM subcategories sc JOIN categories k ON k.id = sc.category_id
     WHERE sc.id = p.subcategory_id ${subcategoryId ? sql`AND p.subcategory_id = ${subcategoryId}` : sql``}`;
  return res.count;
}
