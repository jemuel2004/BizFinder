import fs from "node:fs";
import path from "node:path";
import { fetchWithRetry, sleep } from "@/lib/fetch";

export { downloadFile, fetchWithRetry, sleep, USER_AGENT } from "@/lib/fetch";

export const DATA_DIR = path.join(process.cwd(), "data");
export const CACHE_DIR = path.join(DATA_DIR, "cache");

/** Downloads JSON once and keeps it under data/cache so re-runs work offline. */
export async function cachedJson<T>(url: string, cacheFile: string): Promise<T | null> {
  if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, "utf8")) as T;
  let lastError: unknown;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetchWithRetry(url, {}, 3);
      if (!res) return null;
      const data = JSON.parse(await res.text()) as T;
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(data));
      return data;
    } catch (err) {
      lastError = err;
      await sleep(2000 * 2 ** i);
    }
  }
  throw new Error(`Failed to read ${url}: ${String(lastError)}`);
}

/** Runs fn over items with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
