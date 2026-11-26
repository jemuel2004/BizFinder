import { sql } from "@/config/database";
import { emit } from "@/lib/events";
import { queueStatsRefresh } from "@/lib/jobs/queue";
import { getSettings } from "@/lib/settings";
import { getTaxonomy } from "@/lib/taxonomy";

/**
 * Automatic duplicate handling: one place, one record.
 *
 * Two active records are the same place when all of these hold:
 *  - they are the same kind of place (same subcategory, or one of them is unclassified or "other");
 *  - their names are identical after normalization, or nearly identical (Settings → Data quality);
 *  - they are close: identical names within the merge distance (60 m by default), nearly identical
 *    names within 25 m, chain names (20 or more records nationwide) within 25 m, and generic names
 *    such as "Sari-sari Store" or "Waiting Shed" within 10 m;
 *  - nothing in the names tells them apart: different numbers ("Building 1" and "Building 2") or
 *    words such as Male/Female, North/South, Annex, Elementary/High;
 *  - staff have not marked the pair as different places.
 *
 * The record with the most information (verified, from an authoritative source, most complete,
 * then the oldest) is kept and takes over the details it lacks; the others are hidden as "merged"
 * into it. Their source references stay, so re-importing a file never brings a merged duplicate
 * back, and links to a merged record lead to the one that was kept.
 */

type Rec = {
  id: number; norm: string; sub: number | null; lon: number; lat: number;
  completeness: number; verified: boolean; authoritative: boolean;
};
type Rules = { maxM: number; minSim: number; generic: Set<number>; freq: Map<string, number> };

const DISTINGUISHING = new Set([
  "male", "female", "men", "mens", "women", "womens", "ladies", "gents", "boys", "girls",
  "north", "south", "east", "west", "upper", "lower", "annex", "extension", "ext",
  "elementary", "elem", "high", "senior", "junior", "main", "old", "new", "entrance", "exit",
  "gate", "phase", "tower", "wing", "block", "blk", "inbound", "outbound", "northbound", "southbound",
  "night", "day", "evening", "morning", "satellite", "lower", "primary", "secondary", "integrated", "pre", "kinder",
]);

/** Names made only of these words are generic ("Sari-sari Store", "Waiting Shed", "Barangay Hall"). */
const GENERIC = new Set([
  "store", "stores", "shop", "sari", "sarisari", "mini", "mart", "minimart", "grocery", "canteen", "carinderia", "eatery",
  "waiting", "shed", "comfort", "room", "cr", "toilet", "toilets", "restroom", "parking", "court", "basketball", "covered",
  "chapel", "church", "school", "daycare", "day", "care", "center", "centre", "hall", "barangay", "brgy", "health", "station",
  "office", "house", "home", "residence", "apartment", "building", "bldg", "terminal", "stop", "park", "playground", "plaza",
  "market", "talipapa", "water", "refilling", "vulcanizing", "repair", "laundry", "salon", "barber", "barbershop", "pharmacy",
  "drugstore", "bakery", "bakeshop", "atm", "police", "outpost", "tanod", "post", "unnamed", "the", "of", "ng", "sa", "de", "la",
  "and", "public", "private", "multi", "purpose", "multipurpose", "gym", "gymnasium", "clinic", "food", "stall", "kiosk",
  "boarding", "dormitory", "dorm", "apartments", "apartelle", "lodge", "lodging", "inn", "pension", "bedspace", "transient",
  "garage", "warehouse", "shop", "bakeshop", "karinderya", "tindahan", "variety", "general", "merchandise", "trading", "enterprise",
  "enterprises", "residence", "residential", "compound", "subdivision", "village", "chapel", "mosque", "masjid", "basketball",
]);

const digitsOf = (s: string) => (s.match(/\d+/g) ?? []).join(" ");
const wordsOf = (s: string) => new Set(s.split(" ").filter(Boolean));
const isGeneric = (s: string) => {
  const w = s.split(" ").filter(Boolean);
  return w.length === 0 || w.every((x) => GENERIC.has(x) || /^\d+$/.test(x));
};

/** pg_trgm's similarity(), for comparing records that were not paired directly by the database. */
function trigrams(s: string) {
  const out = new Set<string>();
  for (const w of s.split(" ").filter(Boolean)) {
    const p = `  ${w} `;
    for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  }
  return out;
}
export function trigramSimilarity(a: string, b: string) {
  if (a === b) return 1;
  const ta = trigrams(a);
  const tb = trigrams(b);
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  const union = ta.size + tb.size - common;
  return union ? common / union : 0;
}

const metres = (a: Rec, b: Rec) => {
  const dx = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  const dy = (b.lat - a.lat) * 110_574;
  return Math.sqrt(dx * dx + dy * dy);
};

function samePlace(a: Rec, b: Rec, rules: Rules) {
  const kindOk = a.sub === b.sub || a.sub === null || b.sub === null || rules.generic.has(a.sub) || rules.generic.has(b.sub);
  if (!kindOk || !a.norm || !b.norm) return false;
  if (digitsOf(a.norm) !== digitsOf(b.norm)) return false;
  const wa = wordsOf(a.norm);
  const wb = wordsOf(b.norm);
  for (const w of wa) if (!wb.has(w) && DISTINGUISHING.has(w)) return false;
  for (const w of wb) if (!wa.has(w) && DISTINGUISHING.has(w)) return false;
  const exact = a.norm === b.norm;
  let limit = exact ? rules.maxM : trigramSimilarity(a.norm, b.norm) >= rules.minSim ? Math.min(25, rules.maxM) : -1;
  if (limit < 0) return false;
  if ((rules.freq.get(a.norm) ?? 0) >= 20 || (rules.freq.get(b.norm) ?? 0) >= 20) limit = Math.min(limit, 25);
  if (isGeneric(a.norm) || isGeneric(b.norm)) limit = Math.min(limit, 10);
  return metres(a, b) <= limit;
}

/** Which record of two is kept: verified, then authoritative source, then more complete, then older. */
const better = (a: Rec, b: Rec) =>
  a.verified !== b.verified ? (a.verified ? a : b)
    : a.authoritative !== b.authoritative ? (a.authoritative ? a : b)
      : a.completeness !== b.completeness ? (a.completeness > b.completeness ? a : b)
        : a.id < b.id ? a : b;

async function loadRules(): Promise<Omit<Rules, "freq">> {
  const [s, tax] = await Promise.all([getSettings(), getTaxonomy()]);
  const generic = new Set<number>();
  for (const c of tax.categories) for (const sub of c.subcategories) if (/^other|^specialty$|-other$/.test(sub.slug)) generic.add(sub.id);
  return { maxM: s["quality.mergeDistanceM"], minSim: s["quality.mergeSimilarity"], generic };
}

type Pair = { a: number; b: number };

/**
 * Candidate pairs: same kind, identical or nearly identical names, within the merge distance.
 * With importJobId, only records that import added are compared (with everything else and with
 * each other); otherwise every record in the id range is compared with the records after it.
 */
async function candidatePairs(scope: { importJobId?: number; lo: number; hi: number }, rules: Omit<Rules, "freq">): Promise<Pair[]> {
  const deg = rules.maxM / 103_000; // degrees covering maxM anywhere in the Philippines
  const dist = sql`sqrt(power((ST_X(o.geom) - ST_X(n.geom)) * 111320 * cos(radians(ST_Y(n.geom))), 2) + power((ST_Y(o.geom) - ST_Y(n.geom)) * 110574, 2))`;
  const generic = [...rules.generic];
  const where = scope.importJobId
    ? sql`n.first_import_id = ${scope.importJobId} AND n.id BETWEEN ${scope.lo} AND ${scope.hi}`
    : sql`n.id BETWEEN ${scope.lo} AND ${scope.hi}`;
  const pairScope = scope.importJobId
    ? sql`(o.first_import_id IS DISTINCT FROM ${scope.importJobId} OR o.id < n.id)`
    : sql`o.id > n.id`;
  const rows = await sql<{ a: string; b: string }[]>`
    SELECT n.id AS a, x.id AS b
      FROM pois n
      CROSS JOIN LATERAL (
        SELECT o.id FROM pois o
         WHERE ST_DWithin(o.geom, n.geom, ${deg}) AND o.status = 'active' AND o.id <> n.id AND ${pairScope}
           AND (o.subcategory_id IS NOT DISTINCT FROM n.subcategory_id OR o.subcategory_id IS NULL OR n.subcategory_id IS NULL
                OR o.subcategory_id = ANY(${generic}::int[]) OR n.subcategory_id = ANY(${generic}::int[]))
           AND (o.name_norm = n.name_norm OR (similarity(n.name_norm, o.name_norm) >= ${rules.minSim} AND ${dist} <= 25))
           AND ${dist} <= ${rules.maxM}
      ) x
     WHERE n.status = 'active' AND ${where}`;
  return rows.map((r) => ({ a: Number(r.a), b: Number(r.b) }));
}

async function loadRecords(ids: number[]) {
  const rows = await sql<{ id: string; norm: string; sub: number | null; lon: number; lat: number; completeness: number; verified: boolean; authoritative: boolean }[]>`
    SELECT p.id, p.name_norm AS norm, p.subcategory_id AS sub, ST_X(p.geom) AS lon, ST_Y(p.geom) AS lat, p.completeness,
           p.verification = 'verified' AS verified, coalesce(s.is_authoritative, false) AS authoritative
      FROM pois p LEFT JOIN data_sources s ON s.id = p.source_id
     WHERE p.id = ANY(${ids}) AND p.status = 'active'`;
  const map = new Map<number, Rec>();
  for (const r of rows) map.set(Number(r.id), { ...r, id: Number(r.id) });
  const names = [...new Set(rows.map((r) => r.norm).filter(Boolean))];
  const freq = new Map<string, number>();
  for (let i = 0; i < names.length; i += 5000) {
    const counts = await sql<{ norm: string; n: number }[]>`
      SELECT name_norm AS norm, count(*)::int AS n FROM pois WHERE status IN ('active', 'merged') AND name_norm = ANY(${names.slice(i, i + 5000)}) GROUP BY 1`;
    for (const c of counts) freq.set(c.norm, c.n);
  }
  const dismissed = new Set<string>();
  const ds = await sql<{ a: string; b: string }[]>`
    SELECT poi_a AS a, poi_b AS b FROM duplicate_pairs WHERE status = 'dismissed' AND (poi_a = ANY(${ids}) OR poi_b = ANY(${ids}))`;
  for (const d of ds) dismissed.add(`${Number(d.a)}:${Number(d.b)}`);
  return { map, freq, dismissed };
}

const FILL = ["alt_name", "description", "street", "house_number", "address_full", "postcode", "phone", "email", "website", "opening_hours"] as const;

/**
 * Merges every duplicate found among the candidate pairs. Each record that is dropped is checked
 * against the record it finally merges into, so a chain of look-alikes far apart is never collapsed.
 */
async function mergePairs(pairs: Pair[]) {
  if (!pairs.length) return 0;
  const rulesBase = await loadRules();
  const ids = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
  const { map, freq, dismissed } = await loadRecords(ids);
  const rules: Rules = { ...rulesBase, freq };
  const parent = new Map<number, number>();
  const root = (id: number): number => {
    let r = id;
    while (parent.has(r)) r = parent.get(r)!;
    return r;
  };
  const ordered = pairs
    .map((p) => ({ ...p, d: map.get(p.a) && map.get(p.b) ? metres(map.get(p.a)!, map.get(p.b)!) : Infinity }))
    .sort((x, y) => x.d - y.d);
  // Records already grouped under each kept record: when two groups join, every member must still
  // be the same place as the record that is finally kept (no chains of look-alikes far apart).
  const members = new Map<number, number[]>();
  const groupOf = (id: number) => members.get(id) ?? [id];
  for (const p of ordered) {
    if (dismissed.has(`${Math.min(p.a, p.b)}:${Math.max(p.a, p.b)}`)) continue;
    const ra = map.get(root(p.a));
    const rb = map.get(root(p.b));
    if (!ra || !rb || ra.id === rb.id) continue;
    const keep = better(ra, rb);
    const drop = keep === ra ? rb : ra;
    const all = [...groupOf(keep.id), ...groupOf(drop.id)];
    if (!groupOf(drop.id).every((m) => samePlace(keep, map.get(m)!, rules))) continue;
    if (!groupOf(keep.id).every((m) => m === keep.id || samePlace(keep, map.get(m)!, rules))) continue;
    parent.set(drop.id, keep.id);
    members.set(keep.id, all);
    members.delete(drop.id);
  }
  const drops = [...parent.keys()];
  if (!drops.length) return 0;
  const keeps = drops.map(root);
  const ranks = drops.map((d) => -Math.round((map.get(d)?.completeness ?? 0) * 10) + (map.get(d)?.verified ? -10_000 : 0));

  for (let i = 0; i < drops.length; i += 5000) {
    const d = drops.slice(i, i + 5000);
    const k = keeps.slice(i, i + 5000);
    const r = ranks.slice(i, i + 5000);
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL synchronous_commit = off");
      await tx`CREATE TEMP TABLE merge_map (drop_id bigint PRIMARY KEY, keep_id bigint NOT NULL, rank int NOT NULL) ON COMMIT DROP`;
      await tx`INSERT INTO merge_map SELECT * FROM unnest(${d}::bigint[], ${k}::bigint[], ${r}::int[])`;
      // The kept record takes over details it lacks (fields staff locked stay as they are).
      const set = FILL.map((f) => `${f} = CASE WHEN nullif(k.${f}, '') IS NOT NULL OR '${f}' = ANY(k.locked_fields) THEN k.${f} ELSE coalesce(x.${f}, k.${f}) END`).join(", ");
      const agg = FILL.map((f) => `(array_agg(p.${f} ORDER BY m.rank) FILTER (WHERE nullif(p.${f}, '') IS NOT NULL))[1] AS ${f}`).join(", ");
      await tx.unsafe(`
        UPDATE pois k SET ${set}, updated_at = now(),
               verification = CASE WHEN x.any_verified THEN 'verified' ELSE k.verification END,
               issues = array_remove(k.issues, 'possible_duplicate')
          FROM (SELECT m.keep_id, ${agg}, bool_or(p.verification = 'verified') AS any_verified
                  FROM merge_map m JOIN pois p ON p.id = m.drop_id GROUP BY m.keep_id) x
         WHERE k.id = x.keep_id`);
      await tx`
        UPDATE pois p SET status = 'merged', merged_into = m.keep_id, updated_at = now(), issues = array_remove(p.issues, 'possible_duplicate')
          FROM merge_map m WHERE p.id = m.drop_id`;
      // Records merged into a dropped one earlier now lead straight to the kept record.
      await tx`UPDATE pois p SET merged_into = m.keep_id FROM merge_map m WHERE p.merged_into = m.drop_id`;
      await tx`
        INSERT INTO poi_changes (poi_id, action, reason, changes)
        SELECT drop_id, 'merged', 'Merged automatically: the same place as #' || keep_id,
               jsonb_build_object('status', jsonb_build_array('active', 'merged'), 'merged_into', jsonb_build_array(NULL, keep_id))
          FROM merge_map`;
      await tx`
        INSERT INTO poi_changes (poi_id, action, reason, changes)
        SELECT keep_id, 'merged', 'Merged automatically with ' || count(*) || ' duplicate record' || CASE WHEN count(*) > 1 THEN 's' ELSE '' END,
               jsonb_build_object('merged_from', jsonb_build_array(NULL, jsonb_agg(drop_id)))
          FROM merge_map GROUP BY keep_id`;
      await tx`
        INSERT INTO duplicate_pairs (poi_a, poi_b, score, distance_m, name_similarity, status, detected_by, reviewed_at)
        SELECT least(m.drop_id, m.keep_id), greatest(m.drop_id, m.keep_id), 1,
               round(ST_Distance(a.geom::geography, b.geom::geography)::numeric, 1), round(similarity(a.name_norm, b.name_norm)::numeric, 3),
               'merged', 'auto', now()
          FROM merge_map m JOIN pois a ON a.id = m.drop_id JOIN pois b ON b.id = m.keep_id
        ON CONFLICT (poi_a, poi_b) DO UPDATE SET status = 'merged', detected_by = 'auto', reviewed_at = now(), reviewed_by = NULL`;
    });
  }
  return drops.length;
}

/** Runs the candidate search over an id range in parallel slices (four connections at a time). */
async function searchRange(lo: number, hi: number, importJobId: number | undefined, rules: Omit<Rules, "freq">, progress?: (share: number) => Promise<void>) {
  const step = 20_000;
  const parts: { lo: number; hi: number }[] = [];
  for (let start = lo; start <= hi; start += step) parts.push({ lo: start, hi: Math.min(hi, start + step - 1) });
  const pairs: Pair[] = [];
  for (let i = 0; i < parts.length; i += 4) {
    const found = await Promise.all(parts.slice(i, i + 4).map((p) => candidatePairs({ ...p, importJobId }, rules)));
    for (const f of found) pairs.push(...f);
    await progress?.(Math.min(1, (i + 4) / parts.length));
  }
  return pairs;
}

/** Merges duplicates among the records a file import just added (called by the import pipeline). */
export async function mergeImportDuplicates(importJobId: number) {
  const [range] = await sql<{ lo: string | null; hi: string | null }[]>`SELECT min(id) AS lo, max(id) AS hi FROM pois WHERE first_import_id = ${importJobId}`;
  if (range.lo === null || range.hi === null) return 0;
  const rules = await loadRules();
  const merged = await mergePairs(await searchRange(Number(range.lo), Number(range.hi), importJobId, rules));
  if (merged) await recheckAutoMerges();
  return merged;
}

/**
 * Earlier automatic merges are checked again with the current rules (they may have been tightened
 * in Settings, or improved): a record that no longer counts as the same place is restored.
 */
async function recheckAutoMerges() {
  // Each merged record is compared with the record it now leads to. Merges staff made by hand
  // (a reviewed pair) are never undone here.
  const rows = await sql<{ id: string; norm: string; sub: number | null; lon: number; lat: number; kid: string; knorm: string; ksub: number | null; klon: number; klat: number }[]>`
    SELECT d.id, d.name_norm AS norm, d.subcategory_id AS sub, ST_X(d.geom) AS lon, ST_Y(d.geom) AS lat,
           k.id AS kid, k.name_norm AS knorm, k.subcategory_id AS ksub, ST_X(k.geom) AS klon, ST_Y(k.geom) AS klat
      FROM pois d JOIN pois k ON k.id = d.merged_into
     WHERE d.status = 'merged'
       AND NOT EXISTS (SELECT 1 FROM duplicate_pairs p WHERE p.status = 'merged' AND p.reviewed_by IS NOT NULL AND (p.poi_a = d.id OR p.poi_b = d.id))`;
  if (!rows.length) return 0;
  const names = [...new Set(rows.flatMap((r) => [r.norm, r.knorm]).filter(Boolean))];
  const freq = new Map<string, number>();
  for (let i = 0; i < names.length; i += 5000) {
    for (const c of await sql<{ norm: string; n: number }[]>`
      SELECT name_norm AS norm, count(*)::int AS n FROM pois WHERE status IN ('active', 'merged') AND name_norm = ANY(${names.slice(i, i + 5000)}) GROUP BY 1`) freq.set(c.norm, c.n);
  }
  const rules: Rules = { ...(await loadRules()), freq };
  const rec = (id: string, norm: string, sub: number | null, lon: number, lat: number): Rec => ({ id: Number(id), norm, sub, lon, lat, completeness: 0, verified: false, authoritative: false });
  const restore = rows
    .filter((r) => !samePlace(rec(r.kid, r.knorm, r.ksub, r.klon, r.klat), rec(r.id, r.norm, r.sub, r.lon, r.lat), rules))
    .map((r) => Number(r.id));
  if (!restore.length) return 0;
  await sql.begin(async (tx) => {
    await tx`UPDATE pois SET status = 'active', merged_into = NULL, updated_at = now() WHERE id = ANY(${restore}) AND status = 'merged'`;
    await tx`
      INSERT INTO poi_changes (poi_id, action, reason, changes)
      SELECT id, 'status', 'Restored: not the same place under the current duplicate rules', jsonb_build_object('status', jsonb_build_array('merged', 'active'))
        FROM unnest(${restore}::bigint[]) id`;
    await tx`DELETE FROM duplicate_pairs WHERE reviewed_by IS NULL AND (poi_a = ANY(${restore}) OR poi_b = ANY(${restore}))`;
  });
  return restore.length;
}

/**
 * Checks the whole directory and merges every duplicate (Data quality → Check for duplicates now,
 * and once a day). Earlier automatic merges are re-checked first, and the review queue of earlier
 * versions is retired.
 */
export async function mergeAllDuplicates(progress: (share: number) => Promise<void> = async () => {}) {
  const restored = await recheckAutoMerges();
  const rules = await loadRules();
  const [range] = await sql<{ lo: string; hi: string }[]>`SELECT coalesce(min(id), 0) AS lo, coalesce(max(id), 0) AS hi FROM pois WHERE status = 'active'`;
  const pairs = await searchRange(Number(range.lo), Number(range.hi), undefined, rules, (s) => progress(s * 0.7));
  const merged = await mergePairs(pairs);
  const settled = merged ? await recheckAutoMerges() : 0;
  await progress(0.95);
  const cleared = await sql`DELETE FROM duplicate_pairs WHERE status = 'pending'`;
  await sql`UPDATE pois SET issues = array_remove(issues, 'possible_duplicate') WHERE 'possible_duplicate' = ANY(issues)`;
  if (merged || restored) {
    await queueStatsRefresh();
    await emit("pois_changed");
  }
  return { checked: pairs.length, merged: merged - settled, restored, retiredSuggestions: cleared.count };
}

/**
 * Before staff add a place by hand (or approve a suggested one): the record it would duplicate,
 * if any, so the place is not entered twice.
 */
export async function findSamePlace(input: { name: string; subcategoryId: number | null; lat: number; lon: number }, excludeId?: number) {
  const rules = await loadRules();
  const deg = rules.maxM / 103_000;
  const [me] = await sql<{ norm: string }[]>`SELECT norm_name(${input.name}) AS norm`;
  const near = await sql<{ id: string; name: string; norm: string; sub: number | null; lon: number; lat: number }[]>`
    SELECT id, name, name_norm AS norm, subcategory_id AS sub, ST_X(geom) AS lon, ST_Y(geom) AS lat
      FROM pois
     WHERE status = 'active' AND ST_DWithin(geom, ST_SetSRID(ST_MakePoint(${input.lon}, ${input.lat}), 4326), ${deg})
       AND (name_norm = ${me.norm} OR similarity(name_norm, ${me.norm}) >= ${rules.minSim})
       ${excludeId ? sql`AND id <> ${excludeId}` : sql``}
     LIMIT 20`;
  if (!near.length) return null;
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM pois WHERE status IN ('active', 'merged') AND name_norm = ${me.norm}`;
  const freq = new Map([[me.norm, n]]);
  const self: Rec = { id: 0, norm: me.norm, sub: input.subcategoryId, lon: input.lon, lat: input.lat, completeness: 0, verified: false, authoritative: false };
  for (const o of near) {
    const other: Rec = { id: Number(o.id), norm: o.norm, sub: o.sub, lon: o.lon, lat: o.lat, completeness: 0, verified: false, authoritative: false };
    if (samePlace(self, other, { ...rules, freq })) return { id: Number(o.id), name: o.name };
  }
  return null;
}
