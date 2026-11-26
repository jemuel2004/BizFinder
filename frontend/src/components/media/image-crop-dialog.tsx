"use client";

import Cropper, { type Area, type Point } from "react-easy-crop";
import { useEffect, useState } from "react";
import { Minus, Plus, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type CropPreset = {
  /** Width ÷ height of the result. */
  aspect: number;
  shape: "round" | "rect";
  /** Longest side of the exported picture, in pixels (the server stores HD sizes from it). */
  maxOutput: number;
  format: "image/png" | "image/webp";
  /** Logos: zoom out to leave transparent space around the artwork. */
  allowZoomOut?: boolean;
  title: string;
  hint: string;
};

export const CROP_PRESETS = {
  avatar: { aspect: 1, shape: "round", maxOutput: 1280, format: "image/webp", title: "Crop your photo", hint: "Drag to position your face in the circle. Zoom with the slider or your mouse wheel." },
  logo: { aspect: 1, shape: "rect", maxOutput: 1024, format: "image/png", allowZoomOut: true, title: "Fit your logo", hint: "Zoom out to leave space around it. Transparent areas stay transparent." },
  placePhoto: { aspect: 4 / 3, shape: "rect", maxOutput: 2560, format: "image/webp", title: "Crop the photo", hint: "Frame the place the way visitors should see it first." },
} satisfies Record<string, CropPreset>;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("This file couldn't be opened as an image."));
    img.src = src;
  });
}

/** Draws the chosen area of the (rotated) picture at full resolution, then scales it down to maxOutput with high-quality smoothing. */
async function exportCrop(src: string, area: Area, rotation: number, preset: CropPreset): Promise<Blob> {
  const img = await loadImage(src);
  const rad = (rotation * Math.PI) / 180;
  const sin = Math.abs(Math.sin(rad));
  const cos = Math.abs(Math.cos(rad));
  const boxW = img.naturalWidth * cos + img.naturalHeight * sin;
  const boxH = img.naturalWidth * sin + img.naturalHeight * cos;
  const scale = Math.min(1, preset.maxOutput / Math.max(area.width, area.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't prepare the picture.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.scale(scale, scale);
  ctx.translate(-area.x, -area.y);
  ctx.translate(boxW / 2, boxH / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Your browser couldn't save the picture."))), preset.format, 0.95),
  );
}

/**
 * Crop, zoom and rotate a picture before it is uploaded, like a social profile editor.
 * The result goes to `onSave` as a Blob; the dialog stays open (busy) until that resolves.
 */
export function ImageCropDialog({ file, preset, onClose, onSave }: { file: File | null; preset: CropPreset; onClose: () => void; onSave: (image: Blob) => Promise<void> }) {
  const [src, setSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const minZoom = preset.allowZoomOut ? 0.4 : 1;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new file starts a new crop
    setSrc(url);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setError(null);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const save = async () => {
    if (!src || !area) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(await exportCrop(src, area, rotation, preset));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={!!file}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={preset.title}
      description={preset.hint}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} loading={busy} disabled={!area}>Save</Button>
        </>
      }
    >
      <div
        className={cn(
          "relative h-[min(56dvh,420px)] overflow-hidden rounded-xl",
          preset.allowZoomOut ? "checkerboard" : "bg-[#0b0f1f]",
        )}
      >
        {src && (
          <Cropper
            image={src}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={preset.aspect}
            cropShape={preset.shape}
            showGrid={preset.shape === "rect"}
            minZoom={minZoom}
            maxZoom={6}
            zoomSpeed={0.25}
            restrictPosition={!preset.allowZoomOut}
            objectFit="contain"
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={setRotation}
            onCropComplete={(_, pixels) => setArea(pixels)}
          />
        )}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button type="button" onClick={() => setZoom((z) => Math.max(minZoom, z - 0.2))} className="rounded-lg p-1.5 text-muted hover:bg-surface-muted hover:text-foreground" aria-label="Zoom out">
          <Minus className="size-4" />
        </button>
        <input
          type="range"
          min={minZoom}
          max={6}
          step={0.01}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="flex-1 accent-[var(--primary)]"
          aria-label="Zoom"
        />
        <button type="button" onClick={() => setZoom((z) => Math.min(6, z + 0.2))} className="rounded-lg p-1.5 text-muted hover:bg-surface-muted hover:text-foreground" aria-label="Zoom in">
          <Plus className="size-4" />
        </button>
        <span className="mx-1 h-5 w-px bg-line" />
        <Button variant="secondary" size="sm" onClick={() => setRotation((r) => (r + 90) % 360)} aria-label="Rotate 90 degrees">
          <RotateCw /> Rotate
        </Button>
      </div>
      {error && <p className="mt-3 rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">{error}</p>}
    </Dialog>
  );
}

/** A hidden file input with a picker function, for "Change photo" buttons. */
export function useImagePicker(onPick: (file: File) => void) {
  const open = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/avif,image/gif,image/svg+xml";
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) onPick(f);
    };
    input.click();
  };
  return open;
}
