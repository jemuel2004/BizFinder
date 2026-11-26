/**
 * Seeds reference data: the category taxonomy and classification rules, the
 * OpenStreetMap data source, and the first administrator (plus demo staff when
 * BIZFINDER_DEMO=1). Safe to run again: existing rows are kept as edited.
 *
 *   npm run db:seed -w backend               add what's missing
 *   npm run db:seed -w backend -- --taxonomy  also reset categories and rules to the defaults
 */
import { randomBytes } from "node:crypto";
import { EXCLUDED_TAGS, TAXONOMY } from "@bizfinder/shared/taxonomy";
import { sql } from "@/config/database";
import { hashPassword } from "@/lib/auth/password";

export const OSM_SOURCE = {
  slug: "openstreetmap-hot",
  name: "OpenStreetMap (HOT export)",
  kind: "openstreetmap",
  homepage: "https://data.humdata.org/dataset/hotosm_phl_points_of_interest",
  license: "ODbL 1.0",
  attribution: "© OpenStreetMap contributors",
  description: "Points of interest, airports, ports and cultural places in the Philippines from OpenStreetMap, exported weekly by the Humanitarian OpenStreetMap Team and published on HDX.",
  updateUrl: "https://production-raw-data-api.s3.amazonaws.com/ISO3/PHL/points_of_interest/hotosm_phl_points_of_interest_osm_geojson.zip",
};

export const DEMO_PASSWORD = "BizFinder#2026";

export async function seedTaxonomy(reset = false) {
  let order = 10;
  for (const cat of TAXONOMY) {
    const [c] = reset
      ? await sql<{ id: number }[]>`
          INSERT INTO categories (slug, name, short_name, description, color, icon, sort_order)
          VALUES (${cat.slug}, ${cat.name}, ${cat.short}, ${cat.description}, ${cat.color}, ${cat.icon}, ${order})
          ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, short_name = EXCLUDED.short_name, description = EXCLUDED.description,
            color = EXCLUDED.color, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order, is_active = true
          RETURNING id`
      : await sql<{ id: number }[]>`
          INSERT INTO categories (slug, name, short_name, description, color, icon, sort_order)
          VALUES (${cat.slug}, ${cat.name}, ${cat.short}, ${cat.description}, ${cat.color}, ${cat.icon}, ${order})
          ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id`;
    order += 10;
    let subOrder = 10;
    for (const sub of cat.subs) {
      const [s] = await sql<{ id: number }[]>`
        INSERT INTO subcategories (category_id, slug, name, synonyms, sort_order)
        VALUES (${c.id}, ${sub.slug}, ${sub.name}, ${sub.synonyms ?? []}, ${subOrder})
        ON CONFLICT (slug) DO UPDATE SET ${reset ? sql`category_id = EXCLUDED.category_id, name = EXCLUDED.name, synonyms = EXCLUDED.synonyms, sort_order = EXCLUDED.sort_order` : sql`slug = EXCLUDED.slug`}
        RETURNING id`;
      subOrder += 10;
      for (const tag of sub.tags ?? []) {
        const [key, value] = tag.split("=");
        await sql`
          INSERT INTO classification_rules (tag_key, tag_value, subcategory_id, action) VALUES (${key}, ${value}, ${s.id}, 'include')
          ON CONFLICT (tag_key, tag_value) DO ${reset ? sql`UPDATE SET subcategory_id = EXCLUDED.subcategory_id, action = 'include'` : sql`NOTHING`}`;
      }
    }
  }
  for (const tag of EXCLUDED_TAGS) {
    const [key, value] = tag.split("=");
    await sql`
      INSERT INTO classification_rules (tag_key, tag_value, subcategory_id, action) VALUES (${key}, ${value}, NULL, 'exclude')
      ON CONFLICT (tag_key, tag_value) DO ${reset ? sql`UPDATE SET subcategory_id = NULL, action = 'exclude'` : sql`NOTHING`}`;
  }
  const [counts] = await sql<{ categories: number; subcategories: number; rules: number }[]>`
    SELECT (SELECT count(*) FROM categories)::int AS categories, (SELECT count(*) FROM subcategories)::int AS subcategories,
           (SELECT count(*) FROM classification_rules)::int AS rules`;
  return counts;
}

export async function seedSources() {
  await sql`
    INSERT INTO data_sources (slug, name, kind, homepage_url, license, attribution, description, update_url)
    VALUES (${OSM_SOURCE.slug}, ${OSM_SOURCE.name}, ${OSM_SOURCE.kind}, ${OSM_SOURCE.homepage}, ${OSM_SOURCE.license},
            ${OSM_SOURCE.attribution}, ${OSM_SOURCE.description}, ${OSM_SOURCE.updateUrl})
    ON CONFLICT (slug) DO NOTHING`;
  await sql`
    INSERT INTO data_sources (slug, name, kind, description)
    VALUES ('manual', 'Added by BizFinder staff', 'manual', 'Places created by staff or from approved visitor suggestions.')
    ON CONFLICT (slug) DO NOTHING`;
}

export async function seedUsers() {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users`;
  const demo = process.env.BIZFINDER_DEMO === "1";
  const created: string[] = [];
  if (n === 0) {
    const email = (process.env.ADMIN_EMAIL || "admin@bizfinder.ph").toLowerCase();
    const password = process.env.ADMIN_PASSWORD || (demo ? DEMO_PASSWORD : randomBytes(9).toString("base64url"));
    await sql`
      INSERT INTO users (email, full_name, password_hash, role, must_change_password)
      VALUES (${email}, 'BizFinder Administrator', ${await hashPassword(password)}, 'admin', ${!process.env.ADMIN_PASSWORD && !demo})`;
    created.push(`Administrator: ${email}  password: ${password}${!process.env.ADMIN_PASSWORD && !demo ? "  (change it after signing in)" : ""}`);
  }
  if (demo) {
    const staff = [
      { email: "data@bizfinder.ph", name: "Dana Reyes", role: "data_manager" },
      { email: "reviewer@bizfinder.ph", name: "Miguel Santos", role: "reviewer" },
      { email: "analyst@bizfinder.ph", name: "Ana Villanueva", role: "analyst" },
    ];
    for (const s of staff) {
      const res = await sql`
        INSERT INTO users (email, full_name, password_hash, role) VALUES (${s.email}, ${s.name}, ${await hashPassword(DEMO_PASSWORD)}, ${s.role})
        ON CONFLICT (email) DO NOTHING`;
      if (res.count) created.push(`Demo ${s.role.replace("_", " ")}: ${s.email}  password: ${DEMO_PASSWORD}`);
    }
  }
  return created;
}

async function main() {
  const reset = process.argv.includes("--taxonomy");
  const t = await seedTaxonomy(reset);
  console.log(`Taxonomy: ${t.categories} categories, ${t.subcategories} subcategories, ${t.rules} classification rules${reset ? " (reset to defaults)" : ""}.`);
  await seedSources();
  console.log("Data sources ready.");
  const users = await seedUsers();
  for (const u of users) console.log(u);
  if (!users.length) console.log("Staff accounts already exist (unchanged).");
}

if (/seed\.(ts|js)$/.test(process.argv[1] ?? "")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => sql.end({ timeout: 5 }));
}
