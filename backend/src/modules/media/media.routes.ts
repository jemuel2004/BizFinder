import express, { Router } from "express";
import { readMedia, MAX_IMAGE_BYTES } from "@/lib/media";

export const mediaRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Raw image bodies (PUT with Content-Type image/* or application/octet-stream), for upload routes. */
export const imageUpload = express.raw({ type: ["image/*", "application/octet-stream"], limit: MAX_IMAGE_BYTES + 1024 });

/**
 * Serves an uploaded image (logo, profile photo, place photo). An id always serves the same
 * picture, so browsers and CDNs may keep it for a year.
 */
mediaRouter.get("/media/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!UUID.test(id)) {
    res.status(404).json({ error: "Not found." });
    return;
  }
  const row = await readMedia(id, req.query.size === "thumb" ? "thumb" : "full");
  if (!row) {
    res.status(404).json({ error: "Not found." });
    return;
  }
  res.setHeader("Content-Type", row.mime);
  res.setHeader("Content-Length", String(row.data.length));
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("Content-Security-Policy", "default-src 'none'");
  res.end(row.data);
});
