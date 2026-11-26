import fs from "node:fs";
import path from "node:path";
import { STORAGE_DIR } from "@/config/environment";

/**
 * Local file storage for uploads, extracted archives and error reports. Keys
 * are relative paths ("uploads/<id>.bin"). In production mount a persistent
 * volume at STORAGE_DIR (Docker volume, Render disk, Railway volume).
 */
export const storage = {
  root: STORAGE_DIR,
  path(key: string) {
    const full = path.resolve(STORAGE_DIR, key);
    if (!full.startsWith(path.resolve(STORAGE_DIR) + path.sep)) throw new Error("Invalid storage key");
    return full;
  },
  ensureDir(key: string) {
    const dir = path.dirname(this.path(key));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  },
  exists(key: string | null | undefined) {
    return !!key && fs.existsSync(this.path(key));
  },
  size(key: string) {
    return fs.statSync(this.path(key)).size;
  },
  async remove(key: string) {
    await fs.promises.rm(this.path(key), { recursive: true, force: true });
  },
};
