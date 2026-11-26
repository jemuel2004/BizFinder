import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const USER_AGENT = "BizFinder/1.0 (Philippine points of interest directory; open-data research use)";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with retries and exponential backoff; returns null on 404. */
export async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 5, timeoutMs = 120_000): Promise<Response | null> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { ...init, headers: { "User-Agent": USER_AGENT, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) await sleep(1000 * 2 ** i);
    }
  }
  throw new Error(`Couldn't download ${url} after ${attempts} attempts (${String((lastError as Error)?.message ?? lastError)})`);
}

/** Streams a download to disk, reporting progress; `reuse` skips it when the file already exists. */
export async function downloadFile(url: string, dest: string, opts: { reuse?: boolean; onProgress?: (bytes: number, total: number | null) => void } = {}) {
  if (opts.reuse && fs.existsSync(dest) && fs.statSync(dest).size > 0) return dest;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetchWithRetry(url, {}, 5, 60 * 60_000);
  if (!res || !res.body) throw new Error(`Nothing was found at ${url}`);
  const total = Number(res.headers.get("content-length")) || null;
  let bytes = 0;
  const tmp = `${dest}.part`;
  const body = Readable.fromWeb(res.body as never);
  body.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    opts.onProgress?.(bytes, total);
  });
  await pipeline(body, fs.createWriteStream(tmp));
  fs.renameSync(tmp, dest);
  return dest;
}

/** A safe local file name for a downloaded URL ("…/hotosm_phl_poi.zip?x=1" → "hotosm_phl_poi.zip"). */
export function fileNameFromUrl(url: string, fallback = "download") {
  try {
    const base = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "");
    const safe = base.replace(/[^\w.-]+/g, "_").slice(0, 120);
    return safe || fallback;
  } catch {
    return fallback;
  }
}
