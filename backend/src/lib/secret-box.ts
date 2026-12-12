/**
 * Encrypts the secrets BizFinder keeps in its database (the email account's app password), so that a
 * copy of the database alone doesn't give them away: AES-256-GCM with a key derived from PROXY_SECRET,
 * or from DATABASE_URL where there is none (your own computer). When that changes, saved secrets can't
 * be read any more and have to be entered again; nothing else breaks.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "@/config/environment";

const VERSION = "v1";
const TAG_BYTES = 16;
let key: Buffer | undefined;

const secretKey = () =>
  (key ??= Buffer.from(hkdfSync("sha256", env.PROXY_SECRET?.trim() || env.DATABASE_URL, "bizfinder", "secrets in the database v1", 32)));

/** purpose says what the secret is for (such as "email-password"), so that one can't stand in for another. */
export function sealSecret(plain: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(purpose));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** The secret, or null when it can't be read: sealed with another key, for another purpose, or damaged. */
export function openSecret(sealed: unknown, purpose: string): string | null {
  if (typeof sealed !== "string") return null;
  const [version, iv, tag, data, ...rest] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined || rest.length) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
