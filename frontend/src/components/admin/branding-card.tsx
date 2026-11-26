"use client";

import { useState } from "react";
import { ImagePlus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/layout/brand";
import { useSetBranding } from "@/components/live/live-provider";
import { CROP_PRESETS, ImageCropDialog, useImagePicker } from "@/components/media/image-crop-dialog";
import { Button } from "@/components/ui/button";
import { act, send, uploadImage } from "@/lib/client";
import { live } from "@/lib/live";

/**
 * The site logo: shown in the header, footer, console, sign-in page and as the browser tab icon.
 * Uploads are fitted in a square (zoom out to leave space), keep their transparency and are
 * stored in HD (512 px and 160 px). The new logo shows at once everywhere: this page, the
 * console, other open tabs and visitors' open pages (live updates).
 */
export function BrandingCard({ siteName, logoUrl: initial, canEdit }: { siteName: string; logoUrl: string | null; canEdit: boolean }) {
  const setBranding = useSetBranding();
  const [logo, setLogo] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const pick = useImagePicker(setFile);

  const save = async (image: Blob) => {
    const r = await uploadImage<{ logoUrl: string | null; logoThumbUrl: string | null }>("/api/admin/branding/logo", image);
    setLogo(r.logoUrl);
    setBranding({ logoUrl: r.logoUrl, logoThumbUrl: r.logoThumbUrl });
    live.announce("settings_changed");
    setFile(null);
    toast.success("Logo updated", { description: "It's already showing on the site and in the console." });
  };
  const reset = async () => {
    if (!confirm("Go back to the built-in BizFinder logo?")) return;
    const r = await act(() => send<{ logoUrl: null }>("/api/admin/branding/logo", "DELETE"), { success: "Back to the built-in logo" });
    if (r) {
      setLogo(null);
      setBranding({ logoUrl: null, logoThumbUrl: null });
      live.announce("settings_changed");
    }
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
        <div className="flex shrink-0 gap-2">
          {/* The logo on both backgrounds it appears on */}
          <div className="grid size-24 place-items-center rounded-2xl border border-line bg-white">
            <BrandMark logoUrl={logo} className="size-16 rounded-2xl" />
          </div>
          <div className="grid size-24 place-items-center rounded-2xl bg-ink">
            <BrandMark logoUrl={logo} className="size-16 rounded-2xl" />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">Logo</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            Shown next to “{siteName}” in the header and footer, in the console, on the sign-in page and as the browser tab icon. Use a square PNG or SVG with a transparent background, at least 256 px.
          </p>
          <p className="mt-1.5 text-xs text-subtle">{logo ? "Custom logo" : "Built-in logo"}</p>
        </div>
        {canEdit && (
          <div className="flex shrink-0 flex-col gap-2 sm:items-end">
            <Button onClick={pick}><ImagePlus /> {logo ? "Replace logo" : "Upload logo"}</Button>
            {logo && <Button variant="ghost" size="sm" onClick={() => void reset()}><RotateCcw /> Use the built-in logo</Button>}
          </div>
        )}
      </div>
      <ImageCropDialog file={file} preset={CROP_PRESETS.logo} onClose={() => setFile(null)} onSave={save} />
    </div>
  );
}
