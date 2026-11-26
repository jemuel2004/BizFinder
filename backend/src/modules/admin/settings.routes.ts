import { Router } from "express";
import { z } from "zod";
import { canSettingGroup } from "@bizfinder/shared/permissions";
import { DEFAULT_SETTINGS, parseSetting, SETTINGS, type SettingKey } from "@bizfinder/shared/settings";
import type { SessionUser } from "@bizfinder/shared/types";
import { categoryInputSchema, ruleInputSchema, subcategoryInputSchema } from "@bizfinder/shared/validation";
import { slugify } from "@bizfinder/shared/format";
import { sql } from "@/config/database";
import { permit, permitAny, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/events";
import { enqueueJob } from "@/lib/jobs/queue";
import { retireMedia, imageBody, mediaUrl, processImage, saveMedia } from "@/lib/media";
import { getSettings } from "@/lib/settings";
import { clearTaxonomyCache } from "@/lib/taxonomy";
import { conflict, forbidden, handle, HttpError, intParam, notFound, parseBody } from "@/utils/http";
import { imageUpload } from "../media/media.routes";

export const settingsRouter = Router();
const canSettings = permit("settings.manage");
const canTaxonomy = permit("taxonomy.manage");
const canGeography = permit("geography.manage");
const canJobs = permit("jobs.run");
/** Administrators see every settings group; data managers the data-processing ones (see SETTING_GROUP_ACCESS). */
const canSomeSettings = permitAny("settings.manage", "settings.data");

/** The setting keys this person may see and change. */
const allowedKeys = (user: SessionUser) => (Object.keys(SETTINGS) as SettingKey[]).filter((k) => canSettingGroup(user.role, SETTINGS[k].group));
const pick = <T,>(obj: Record<string, T>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));

// --- System settings -----------------------------------------------------------------

settingsRouter.get("/settings", canSomeSettings, handle(async () => {
  const keys = allowedKeys(await requireUser());
  const values = await getSettings();
  const rows = await sql<{ key: string; updated_at: Date; name: string | null }[]>`
    SELECT s.key, s.updated_at, u.full_name AS name FROM system_settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.key = ANY(${keys})`;
  return {
    values: pick(values as Record<string, unknown>, keys),
    defaults: pick(DEFAULT_SETTINGS as Record<string, unknown>, keys),
    changed: Object.fromEntries(rows.map((r) => [r.key, { at: r.updated_at.toISOString(), by: r.name }])),
  };
}));

settingsRouter.put("/settings", canSomeSettings, handle(async (req) => {
  const user = await requireUser();
  const { values } = parseBody(z.object({ values: z.record(z.string(), z.unknown()) }), req);
  const mine = new Set<string>(allowedKeys(user));
  if (Object.keys(values).some((k) => k in SETTINGS && !mine.has(k))) throw forbidden("Only administrators can change these settings.");
  const current = await getSettings();
  const errors: Record<string, string> = {};
  const clean: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(values)) {
    const r = parseSetting(key, raw);
    if (!r.ok) errors[key] = r.error;
    else if (JSON.stringify(r.value) !== JSON.stringify((current as Record<string, unknown>)[key])) clean[key] = r.value;
  }
  if (Object.keys(errors).length) throw new HttpError(422, Object.values(errors)[0], "invalid", errors);
  for (const [key, value] of Object.entries(clean)) {
    await sql`
      INSERT INTO system_settings (key, value, updated_at, updated_by) VALUES (${key}, ${sql.json(value as never)}, now(), ${user.id})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`;
  }
  if (Object.keys(clean).length) {
    await emit("settings_changed");
    await audit("settings.updated", { type: "settings" }, `Changed ${Object.keys(clean).length} setting(s): ${Object.keys(clean).join(", ")}`, {
      changes: Object.fromEntries(Object.keys(clean).map((k) => [k, [(current as Record<string, unknown>)[k], clean[k]]])),
    });
  }
  return { ok: true, changed: Object.keys(clean) };
}));

settingsRouter.post("/settings/reset", canSomeSettings, handle(async (req) => {
  const { keys } = parseBody(z.object({ keys: z.array(z.string()).min(1) }), req);
  const mine = new Set<string>(allowedKeys(await requireUser()));
  if (keys.some((k) => k in SETTINGS && !mine.has(k))) throw forbidden("Only administrators can change these settings.");
  const valid = keys.filter((k) => k in SETTINGS);
  await sql`DELETE FROM system_settings WHERE key = ANY(${valid})`;
  await emit("settings_changed");
  await audit("settings.reset", { type: "settings" }, `Reset ${valid.length} setting(s) to the default`, { keys: valid });
  return { ok: true };
}));

// --- Taxonomy: categories, subcategories, classification rules ---------------------------

async function taxonomyChanged() {
  clearTaxonomyCache();
  await emit("taxonomy_changed");
}

settingsRouter.get("/taxonomy", canTaxonomy, handle(async () => {
  const [cats, subs, rules] = await Promise.all([
    sql`SELECT c.*, (SELECT count(*) FROM pois p WHERE p.category_id = c.id AND p.status = 'active')::int AS count FROM categories c ORDER BY sort_order, id`,
    sql`SELECT s.*, (SELECT count(*) FROM pois p WHERE p.subcategory_id = s.id AND p.status = 'active')::int AS count FROM subcategories s ORDER BY category_id, sort_order, id`,
    sql`SELECT id, tag_key, tag_value, subcategory_id, action FROM classification_rules ORDER BY tag_key, tag_value`,
  ]);
  return {
    categories: cats.map((c) => ({ id: c.id, slug: c.slug, name: c.name, short: c.short_name, description: c.description, color: c.color, icon: c.icon, sortOrder: c.sort_order, isActive: c.is_active, count: c.count,
      subcategories: subs.filter((s) => s.category_id === c.id).map((s) => ({ id: s.id, categoryId: s.category_id, slug: s.slug, name: s.name, synonyms: s.synonyms, sortOrder: s.sort_order, isActive: s.is_active, count: s.count })) })),
    rules: rules.map((r) => ({ id: r.id, tagKey: r.tag_key, tagValue: r.tag_value, subcategoryId: r.subcategory_id, action: r.action })),
  };
}));

settingsRouter.post("/categories", canTaxonomy, handle(async (req) => {
  const b = parseBody(categoryInputSchema, req);
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO categories (slug, name, short_name, description, color, icon, sort_order, is_active)
    VALUES (${slugify(b.name, 40)}, ${b.name}, ${b.short}, ${b.description}, ${b.color}, ${b.icon}, ${b.sortOrder}, ${b.isActive})
    ON CONFLICT (slug) DO NOTHING RETURNING id`;
  if (!row) throw conflict("A category with that name already exists.");
  await sql`INSERT INTO subcategories (category_id, slug, name, sort_order) VALUES (${row.id}, ${slugify(b.name, 40) + "-general"}, ${"General " + b.short.toLowerCase()}, 1000)`;
  await taxonomyChanged();
  await audit("taxonomy.category_created", { type: "category", id: row.id }, `Added category “${b.name}”`);
  return { ok: true, id: row.id };
}));

settingsRouter.patch("/categories/:id", canTaxonomy, handle(async (req) => {
  const id = intParam(req);
  const b = parseBody(categoryInputSchema, req);
  const res = await sql`
    UPDATE categories SET name = ${b.name}, short_name = ${b.short}, description = ${b.description}, color = ${b.color}, icon = ${b.icon},
           sort_order = ${b.sortOrder}, is_active = ${b.isActive}, updated_at = now() WHERE id = ${id}`;
  if (!res.count) throw notFound();
  await taxonomyChanged();
  await audit("taxonomy.category_updated", { type: "category", id }, `Updated category “${b.name}”`);
  return { ok: true };
}));

settingsRouter.post("/subcategories", canTaxonomy, handle(async (req) => {
  const b = parseBody(subcategoryInputSchema, req);
  const base = slugify(b.name, 50);
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM subcategories WHERE slug = ${base} OR slug LIKE ${base + "-%"}`;
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO subcategories (category_id, slug, name, synonyms, sort_order, is_active)
    VALUES (${b.categoryId}, ${n ? `${base}-${n + 1}` : base}, ${b.name}, ${b.synonyms}, ${b.sortOrder}, ${b.isActive}) RETURNING id`;
  await taxonomyChanged();
  await audit("taxonomy.subcategory_created", { type: "subcategory", id: row.id }, `Added subcategory “${b.name}”`);
  return { ok: true, id: row.id };
}));

settingsRouter.patch("/subcategories/:id", canTaxonomy, handle(async (req) => {
  const user = await requireUser();
  const id = intParam(req);
  const b = parseBody(subcategoryInputSchema, req);
  const [cur] = await sql<{ name: string; category_id: number; synonyms: string[] }[]>`SELECT name, category_id, synonyms FROM subcategories WHERE id = ${id}`;
  if (!cur) throw notFound();
  await sql`
    UPDATE subcategories SET category_id = ${b.categoryId}, name = ${b.name}, synonyms = ${b.synonyms}, sort_order = ${b.sortOrder}, is_active = ${b.isActive}, updated_at = now()
     WHERE id = ${id}`;
  if (cur.category_id !== b.categoryId) await sql`UPDATE pois SET category_id = ${b.categoryId} WHERE subcategory_id = ${id}`;
  if (cur.name !== b.name || cur.category_id !== b.categoryId || cur.synonyms.join("|") !== b.synonyms.join("|")) {
    await enqueueJob("reclassify", { keywordsOnly: true, subcategoryId: id }, user.id);
  }
  await taxonomyChanged();
  await audit("taxonomy.subcategory_updated", { type: "subcategory", id }, `Updated subcategory “${b.name}”`);
  return { ok: true };
}));

settingsRouter.post("/rules", canTaxonomy, handle(async (req) => {
  const b = parseBody(ruleInputSchema, req);
  if (b.action === "include" && !b.subcategoryId) throw new HttpError(422, "Choose the subcategory this tag maps to.", "invalid", { subcategoryId: "Choose a subcategory" });
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO classification_rules (tag_key, tag_value, subcategory_id, action)
    VALUES (${b.tagKey}, ${b.tagValue}, ${b.action === "exclude" ? null : b.subcategoryId}, ${b.action})
    ON CONFLICT (tag_key, tag_value) DO UPDATE SET subcategory_id = EXCLUDED.subcategory_id, action = EXCLUDED.action RETURNING id`;
  await audit("taxonomy.rule_saved", { type: "rule", id: row.id }, `Rule ${b.tagKey}=${b.tagValue} → ${b.action === "exclude" ? "excluded" : `subcategory #${b.subcategoryId}`}`);
  return { ok: true, id: row.id };
}));

settingsRouter.delete("/rules/:id", canTaxonomy, handle(async (req) => {
  const id = intParam(req);
  await sql`DELETE FROM classification_rules WHERE id = ${id}`;
  await audit("taxonomy.rule_deleted", { type: "rule", id }, "Deleted a classification rule");
  return { ok: true };
}));

settingsRouter.post("/taxonomy/reclassify", canTaxonomy, handle(async () => {
  const user = await requireUser();
  const jobId = await enqueueJob("reclassify", {}, user.id);
  await audit("taxonomy.reclassify", { type: "job", id: jobId }, "Started reclassifying imported records with the current rules");
  return { ok: true, jobId };
}));

// --- Geography and system ----------------------------------------------------------------

settingsRouter.get("/geography", canGeography, handle(async () => {
  const [counts] = await sql`
    SELECT (SELECT count(*) FROM regions)::int AS regions, (SELECT count(*) FROM provinces)::int AS provinces,
           (SELECT count(*) FROM cities)::int AS cities, (SELECT count(*) FROM barangays)::int AS barangays,
           (SELECT count(*) FROM provinces WHERE population IS NOT NULL)::int AS with_population,
           (SELECT count(*) FROM pois WHERE status = 'active' AND city_code IS NULL)::int AS unassigned`;
  return { counts, source: "PSA PSGC via faeldon/philippines-json-maps (MIT)", command: "npm run data:geo -w backend" };
}));

settingsRouter.post("/geography/reassign", canGeography, handle(async () => {
  const user = await requireUser();
  const jobId = await enqueueJob("reassign_areas", {}, user.id);
  await audit("geography.reassign", { type: "job", id: jobId }, "Started matching every record to its areas again");
  return { ok: true, jobId };
}));

settingsRouter.get("/system", canJobs, handle(async () => {
  const [workers, jobs, [db], tables] = await Promise.all([
    sql<{ key: string; value: { running?: number }; updated_at: Date }[]>`SELECT key, value, updated_at FROM system_settings WHERE key LIKE 'worker:%' ORDER BY updated_at DESC LIMIT 10`,
    sql<{ id: string; type: string; status: string; progress: number; message: string | null; created_at: Date; finished_at: Date | null }[]>`
      SELECT id, type, status, progress, message, created_at, finished_at FROM jobs ORDER BY id DESC LIMIT 25`,
    sql<{ size: string; version: string; postgis: string }[]>`SELECT pg_size_pretty(pg_database_size(current_database())) AS size, current_setting('server_version') AS version, postgis_lib_version() AS postgis`,
    sql<{ name: string; size: string; rows: number }[]>`
      SELECT c.relname AS name, pg_size_pretty(pg_total_relation_size(c.oid)) AS size, c.reltuples::bigint AS rows
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'm') ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 12`,
  ]);
  return {
    workers: workers.map((w) => ({ id: w.key.slice(7), running: w.value.running ?? 0, lastSeen: w.updated_at.toISOString(), online: Date.now() - w.updated_at.getTime() < 90_000 })),
    jobs: jobs.map((j) => ({ id: Number(j.id), type: j.type, status: j.status, progress: j.progress, message: j.message, createdAt: j.created_at.toISOString(), finishedAt: j.finished_at?.toISOString() ?? null })),
    database: db,
    tables: tables.map((t) => ({ ...t, rows: Number(t.rows) })),
    node: process.version,
  };
}));

settingsRouter.post("/system/refresh-stats", canJobs, handle(async () => {
  const user = await requireUser();
  return { ok: true, jobId: await enqueueJob("refresh_stats", {}, user.id) };
}));

// --- Branding: the site logo --------------------------------------------------------------

/** Replaces the built-in mark with an uploaded logo (kept with its transparency, 512 px and 160 px). */
settingsRouter.put("/branding/logo", canSettings, imageUpload, handle(async (req) => {
  const user = await requireUser();
  const img = await processImage(imageBody(req.body), "logo");
  const id = await sql.begin(async (tx) => {
    const mediaId = await saveMedia(tx, "logo", img, user.id);
    const [prev] = await tx<{ value: { id?: string } }[]>`SELECT value FROM system_settings WHERE key = 'branding.logo' FOR UPDATE`;
    await tx`
      INSERT INTO system_settings (key, value, updated_at, updated_by) VALUES ('branding.logo', ${tx.json({ id: mediaId })}, now(), ${user.id})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`;
    await retireMedia(tx, prev?.value?.id);
    return mediaId;
  });
  await emit("settings_changed");
  await audit("settings.logo_changed", { type: "settings", id: "branding.logo" }, "Uploaded a new site logo");
  return { logoUrl: mediaUrl(id), logoThumbUrl: mediaUrl(id, "thumb") };
}));

settingsRouter.delete("/branding/logo", canSettings, handle(async () => {
  await sql.begin(async (tx) => {
    const [prev] = await tx<{ value: { id?: string } }[]>`DELETE FROM system_settings WHERE key = 'branding.logo' RETURNING value`;
    await retireMedia(tx, prev?.value?.id);
  });
  await emit("settings_changed");
  await audit("settings.logo_removed", { type: "settings", id: "branding.logo" }, "Went back to the built-in logo");
  return { logoUrl: null, logoThumbUrl: null };
}));
