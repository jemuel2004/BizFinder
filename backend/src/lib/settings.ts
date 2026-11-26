import { DEFAULT_SETTINGS, PUBLIC_SETTING_KEYS, SETTINGS, type PublicSettings, type SettingValues } from "@bizfinder/shared/settings";
import { sql } from "@/config/database";

/**
 * Settings are read on almost every request, so each process keeps them for a
 * few seconds. Changes made through the API clear the cache right away (and
 * other processes pick them up within the TTL or on the "settings" event).
 */
const TTL = 15_000;
let cached: { at: number; values: SettingValues } | null = null;

export async function getSettings(): Promise<SettingValues> {
  if (cached && Date.now() - cached.at < TTL) return cached.values;
  const rows = await sql<{ key: string; value: unknown }[]>`SELECT key, value FROM system_settings WHERE key = ANY(${Object.keys(SETTINGS)})`;
  const values = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  for (const r of rows) values[r.key] = r.value;
  cached = { at: Date.now(), values: values as SettingValues };
  return cached.values;
}

export function clearSettingsCache() {
  cached = null;
}

export async function getPublicSettings(): Promise<PublicSettings> {
  const all = await getSettings();
  return Object.fromEntries(PUBLIC_SETTING_KEYS.map((k) => [k, all[k]])) as PublicSettings;
}

/** Small key/value store for system state (worker heartbeat, data version), separate from user settings. */
export async function setSystemValue(key: string, value: unknown) {
  await sql`
    INSERT INTO system_settings (key, value, updated_at) VALUES (${key}, ${sql.json(value as never)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

export async function getSystemValue<T>(key: string): Promise<{ value: T; updatedAt: Date } | null> {
  const [row] = await sql<{ value: T; updated_at: Date }[]>`SELECT value, updated_at FROM system_settings WHERE key = ${key}`;
  return row ? { value: row.value, updatedAt: row.updated_at } : null;
}
