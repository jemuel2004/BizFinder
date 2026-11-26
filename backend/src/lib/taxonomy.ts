import type { Category, CategoryRef, Subcategory } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { onEvent } from "@/lib/events";

/**
 * Categories and subcategories change rarely and are needed on almost every
 * response, so each process keeps them in memory (cleared on taxonomy edits).
 */
type Taxonomy = { categories: Category[]; byId: Map<number, Category>; subById: Map<number, Subcategory> };
let cached: { at: number; value: Taxonomy } | null = null;

onEvent("taxonomy_changed", () => (cached = null));

export async function getTaxonomy(): Promise<Taxonomy> {
  if (cached && Date.now() - cached.at < 120_000) return cached.value;
  const cats = await sql<{ id: number; slug: string; name: string; short_name: string; description: string | null; color: string; icon: string; sort_order: number; is_active: boolean }[]>`
    SELECT id, slug, name, short_name, description, color, icon, sort_order, is_active FROM categories ORDER BY sort_order, id`;
  const subs = await sql<{ id: number; category_id: number; slug: string; name: string; synonyms: string[]; sort_order: number; is_active: boolean }[]>`
    SELECT id, category_id, slug, name, synonyms, sort_order, is_active FROM subcategories ORDER BY sort_order, id`;
  const categories: Category[] = cats.map((c) => ({
    id: c.id, slug: c.slug, name: c.name, short: c.short_name, description: c.description, color: c.color, icon: c.icon,
    sortOrder: c.sort_order, isActive: c.is_active, count: 0,
    subcategories: subs.filter((s) => s.category_id === c.id).map((s) => ({
      id: s.id, categoryId: s.category_id, slug: s.slug, name: s.name, synonyms: s.synonyms, sortOrder: s.sort_order, isActive: s.is_active, count: 0,
    })),
  }));
  const value: Taxonomy = {
    categories,
    byId: new Map(categories.map((c) => [c.id, c])),
    subById: new Map(categories.flatMap((c) => c.subcategories.map((s) => [s.id, s] as const))),
  };
  cached = { at: Date.now(), value };
  return value;
}

export function clearTaxonomyCache() {
  cached = null;
}

export function categoryRef(t: Taxonomy, id: number | null): CategoryRef | null {
  const c = id ? t.byId.get(id) : undefined;
  return c ? { id: c.id, slug: c.slug, name: c.name, color: c.color, icon: c.icon } : null;
}
