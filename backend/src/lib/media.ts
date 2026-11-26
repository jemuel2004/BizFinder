import sharp, { type Metadata, type Sharp } from "sharp";
import { sql, type Db } from "@/config/database";
import { badRequest } from "@/utils/http";

export type MediaKind = "logo" | "avatar" | "place_photo";

/**
 * Output sizes per kind. Avatars are square (the browser crops them); logos keep their
 * transparency; place photos keep their shape. The large size is about 2-3× the largest
 * size each is shown at, so pictures stay sharp on high-density screens.
 */
const SPEC: Record<MediaKind, { size: number; thumb: number; square: boolean; lossless: boolean }> = {
  avatar: { size: 640, thumb: 192, square: true, lossless: false },
  logo: { size: 512, thumb: 160, square: false, lossless: true },
  place_photo: { size: 1920, thumb: 720, square: false, lossless: false },
};

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;

export type ProcessedImage = { mime: string; width: number; height: number; data: Buffer; thumb: Buffer };

/**
 * Decodes an uploaded image, applies its EXIF rotation, removes metadata (location, camera)
 * and re-encodes it as WebP in a large and a small size, with a high-quality resampler.
 */
export async function processImage(input: Buffer, kind: MediaKind): Promise<ProcessedImage> {
  if (!input?.length) throw badRequest("Choose an image to upload.");
  if (input.length > MAX_IMAGE_BYTES) throw badRequest("Images can be up to 15 MB.");
  const spec = SPEC[kind];
  const open = () => sharp(input, { limitInputPixels: MAX_PIXELS, density: 300, animated: false, failOn: "error" }).rotate();
  let meta: Metadata;
  try {
    meta = await open().metadata();
  } catch {
    throw badRequest("This file isn't an image BizFinder can read. Use a JPG, PNG, WebP, AVIF, GIF or SVG file.");
  }
  if (!meta.width || !meta.height) throw badRequest("This image has no size.");
  if (Math.min(meta.width, meta.height) < 32) throw badRequest("This image is too small. Use one at least 200 pixels wide.");

  const encode = (img: Sharp, px: number) => {
    const sized = spec.square
      ? img.resize(px, px, { fit: "cover", position: "centre", withoutEnlargement: false, kernel: "lanczos3" })
      : img.resize(px, px, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" });
    return (spec.lossless ? sized.webp({ lossless: true, effort: 5 }) : sized.webp({ quality: 90, effort: 5, smartSubsample: true })).toBuffer({ resolveWithObject: true });
  };
  try {
    const [full, small] = await Promise.all([encode(open(), spec.size), encode(open(), spec.thumb)]);
    return { mime: "image/webp", width: full.info.width, height: full.info.height, data: full.data, thumb: small.data };
  } catch {
    throw badRequest("This image couldn't be processed. Try another file or save it as PNG or JPG first.");
  }
}

export async function saveMedia(db: Db, kind: MediaKind, img: ProcessedImage, userId: string | null): Promise<string> {
  const [row] = await db<{ id: string }[]>`
    INSERT INTO media (kind, mime, width, height, data, thumb, bytes, created_by)
    VALUES (${kind}, ${img.mime}, ${img.width}, ${img.height}, ${img.data}, ${img.thumb}, ${img.data.length + img.thumb.length}, ${userId})
    RETURNING id`;
  return row.id;
}

/**
 * Marks an image as replaced or removed. It keeps being served for a day (cached pages may still
 * show it), then the worker deletes it if nothing uses it any more (see cleanupMedia).
 */
export async function retireMedia(db: Db, id: string | null | undefined) {
  if (!id) return;
  await db`UPDATE media SET retired_at = now() WHERE id = ${id} AND retired_at IS NULL`;
}

/** Deletes images retired more than a day ago that no user, place or logo uses. */
export async function cleanupMedia() {
  const res = await sql`
    DELETE FROM media m
     WHERE m.retired_at < now() - interval '1 day'
       AND NOT EXISTS (SELECT 1 FROM users WHERE avatar_id = m.id)
       AND NOT EXISTS (SELECT 1 FROM pois WHERE photo_id = m.id)
       AND NOT EXISTS (SELECT 1 FROM system_settings WHERE key = 'branding.logo' AND value->>'id' = m.id::text)`;
  return res.count;
}

export async function readMedia(id: string, size: "full" | "thumb") {
  const [row] = await sql<{ mime: string; data: Buffer }[]>`
    SELECT mime, ${size === "thumb" ? sql`thumb` : sql`data`} AS data FROM media WHERE id = ${id}`;
  return row ?? null;
}

/** Public address of an image; the browser reaches it through the site's /api proxy. */
export const mediaUrl = (id: string | null | undefined, size: "full" | "thumb" = "full") =>
  id ? `/api/media/${id}${size === "thumb" ? "?size=thumb" : ""}` : null;

/** Reads a raw image request body (sent as image/* or application/octet-stream). */
export function imageBody(body: unknown): Buffer {
  if (Buffer.isBuffer(body) && body.length) return body;
  throw badRequest("Choose an image to upload.");
}
