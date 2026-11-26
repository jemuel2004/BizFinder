import { CLASSIFY_KEYS, worshipSubcategory } from "@bizfinder/shared/taxonomy";
import { sql, type Db } from "@/config/database";

type Target = { subId: number | null; exclude: boolean; rule: string };
export type Classification =
  | { excluded: false; subcategoryId: number; categoryId: number; hint: string | null; unclassified: boolean }
  | { excluded: true; rule: string };

export const normText = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Words too generic to classify a place by its name alone ("Price Club" is not a nightclub). */
const GENERIC_NAME_WORDS = new Set([
  "store", "shop", "office", "company", "business", "club", "court", "agency", "center", "centre", "plant", "market",
  "park", "garden", "hall", "station", "house", "home", "place", "point", "service", "services", "lodge", "studio",
  "workshop", "plaza", "port", "pier", "coffee", "grill", "diner", "burger", "spa", "tailor", "parking", "vet",
]);

/**
 * Classifies records from their tags and category text, using the rules and
 * synonyms in the database (so administrators can tune them without code):
 *
 *  1. the first exact `key=value` rule along CLASSIFY_KEYS (includes win over excludes),
 *  2. then `key=*` fallbacks in the same order,
 *  3. then category text from the file ("Hospital", "fast_food", "amenity=bank"),
 *     matched against subcategory names and synonyms,
 *  4. then whole-word synonyms found in the name ("… Elementary School"),
 *  5. otherwise "Other place", flagged as unclassified.
 */
export class Classifier {
  private exact = new Map<string, Target>();
  private wild = new Map<string, Target>();
  private synonymMap = new Map<string, number>();
  private phrases: [string, number][] = [];
  private nameWords: [string, number][] = [];
  private subToCat = new Map<number, number>();
  private subNames = new Map<number, string>();
  private subBySlug = new Map<string, number>();
  private worshipSubs = new Set<number>();
  private otherSub = 0;

  static async load(db: Db = sql) {
    const c = new Classifier();
    const subs = await db<{ id: number; category_id: number; slug: string; name: string; synonyms: string[]; cat_slug: string; cat_name: string; cat_short: string }[]>`
      SELECT s.id, s.category_id, s.slug, s.name, s.synonyms, k.slug AS cat_slug, k.name AS cat_name, k.short_name AS cat_short
        FROM subcategories s JOIN categories k ON k.id = s.category_id
       WHERE s.is_active AND k.is_active
       ORDER BY k.sort_order, s.sort_order, s.id`;
    const rules = await db<{ tag_key: string; tag_value: string; subcategory_id: number | null; action: string }[]>`
      SELECT tag_key, tag_value, subcategory_id, action FROM classification_rules`;
    const activeSubs = new Set(subs.map((s) => s.id));
    const catDefault = new Map<string, number>();
    for (const s of subs) {
      c.subToCat.set(s.id, s.category_id);
      c.subNames.set(s.id, s.name);
      c.subBySlug.set(s.slug, s.id);
      if (s.slug === "other") c.otherSub = s.id;
      if (s.slug === "church" || s.slug === "mosque" || s.slug === "worship-other") c.worshipSubs.add(s.id);
      const words = new Set([normText(s.name), normText(s.slug), ...s.synonyms.map(normText)]);
      for (const w of words) if (w && !c.synonymMap.has(w)) c.synonymMap.set(w, s.id);
      for (const syn of s.synonyms) {
        const w = normText(syn);
        if (w.length >= 4 && !GENERIC_NAME_WORDS.has(w)) c.nameWords.push([w, s.id]);
      }
    }
    for (const r of rules) {
      if (r.action === "include" && (!r.subcategory_id || !activeSubs.has(r.subcategory_id))) continue;
      const target = { subId: r.subcategory_id, exclude: r.action === "exclude", rule: `${r.tag_key}=${r.tag_value}` };
      if (r.tag_value === "*") {
        c.wild.set(r.tag_key, target);
        if (r.subcategory_id) {
          const cat = subs.find((s) => s.id === r.subcategory_id);
          if (cat && !catDefault.has(cat.cat_slug)) catDefault.set(cat.cat_slug, r.subcategory_id);
        }
      } else c.exact.set(`${r.tag_key}=${r.tag_value}`, target);
    }
    // Category names map to the category's catch-all subcategory (or its last one).
    for (const s of subs) {
      const fallback = catDefault.get(s.cat_slug) ?? subs.filter((x) => x.cat_slug === s.cat_slug).at(-1)!.id;
      for (const w of [normText(s.cat_name), normText(s.cat_short), normText(s.cat_slug)]) if (w && !c.synonymMap.has(w)) c.synonymMap.set(w, fallback);
    }
    c.phrases = [...c.synonymMap.entries()].filter(([w]) => w.length >= 3).sort((a, b) => b[0].length - a[0].length);
    c.nameWords.sort((a, b) => b[0].length - a[0].length);
    if (!c.otherSub) c.otherSub = subs.at(-1)?.id ?? 0;
    return c;
  }

  get ready() {
    return this.otherSub > 0;
  }

  subName(id: number) {
    return this.subNames.get(id) ?? "Place";
  }

  private result(subId: number, hint: string | null, tags: Record<string, string>, name: string | null, unclassified = false): Classification {
    let id = subId;
    // Places of worship are refined by religion tag or name.
    if (tags.amenity === "place_of_worship" || this.worshipSubs.has(id)) {
      const refined = this.subBySlug.get(worshipSubcategory(tags, name));
      if (refined) id = refined;
    }
    return { excluded: false, subcategoryId: id, categoryId: this.subToCat.get(id)!, hint, unclassified };
  }

  private fromTags(tags: Record<string, string>, name: string | null): Classification | null {
    let exclude: string | null = null;
    for (const pass of [this.exact, this.wild] as const) {
      for (const key of CLASSIFY_KEYS) {
        const raw = tags[key];
        if (!raw) continue;
        const value = raw.split(";")[0].trim();
        const t = pass === this.exact ? this.exact.get(`${key}=${value}`) : this.wild.get(key);
        if (!t) continue;
        if (t.exclude) {
          exclude ??= `${key}=${value}`;
          continue;
        }
        return this.result(t.subId!, `${key}=${value}`, tags, name);
      }
    }
    return exclude ? { excluded: true, rule: exclude } : null;
  }

  classify(tags: Record<string, string>, hints: (string | null | undefined)[], name: string | null): Classification {
    const fromTags = this.fromTags(tags, name);
    if (fromTags && !fromTags.excluded) return fromTags;

    for (const raw of hints) {
      if (!raw) continue;
      const hint = String(raw).trim();
      if (!hint) continue;
      const kv = hint.match(/^([a-z_:]+)\s*=\s*([\w:;-]+)$/i);
      if (kv) {
        const r = this.fromTags({ [kv[1].toLowerCase()]: kv[2].toLowerCase() }, name);
        if (r && !r.excluded) return { ...r, hint };
        if (r?.excluded) return r;
      }
      const n = normText(hint);
      const direct = this.synonymMap.get(n) ?? this.synonymMap.get(n.replace(/s$/, ""));
      if (direct) return this.result(direct, hint, tags, name);
      // OSM values used as plain text, e.g. "fast_food" or "car repair".
      const asValue = n.replace(/ /g, "_");
      for (const key of CLASSIFY_KEYS) {
        const t = this.exact.get(`${key}=${asValue}`);
        if (t && !t.exclude) return this.result(t.subId!, hint, tags, name);
      }
      const padded = ` ${n} `;
      for (const [phrase, sub] of this.phrases) if (padded.includes(` ${phrase} `)) return this.result(sub, hint, tags, name);
    }

    if (fromTags?.excluded) return fromTags;

    if (name) {
      const padded = ` ${normText(name)} `;
      for (const [word, sub] of this.nameWords) if (padded.includes(` ${word} `)) return this.result(sub, "name", tags, name);
    }
    return this.result(this.otherSub, null, tags, name, true);
  }
}
