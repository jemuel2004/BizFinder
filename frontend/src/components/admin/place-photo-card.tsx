"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { PlacePhoto as Photo, PoiDetail } from "@bizfinder/shared/types";
import { CROP_PRESETS, ImageCropDialog, useImagePicker } from "@/components/media/image-crop-dialog";
import { forgetPlacePhoto, PlacePhoto } from "@/components/poi/place-photo";
import { Button } from "@/components/ui/button";
import { act, send, uploadImage } from "@/lib/client";

/**
 * The photo visitors see on the place's card and page. Without an uploaded photo, a matching
 * Wikimedia Commons photo or a satellite view of the spot is shown instead.
 */
export function PlacePhotoCard({ poi, canEdit }: { poi: PoiDetail; canEdit: boolean }) {
  const router = useRouter();
  const [uploaded, setUploaded] = useState<Photo | null | undefined>(
    poi.photoUrl ? { url: poi.photoUrl, thumbUrl: poi.photoThumbUrl ?? poi.photoUrl, source: "upload", credit: null, license: null, link: null } : undefined,
  );
  const [version, setVersion] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const pick = useImagePicker(setFile);

  const save = async (image: Blob) => {
    const r = await uploadImage<{ photoUrl: string; photoThumbUrl: string }>(`/api/admin/pois/${poi.id}/photo`, image);
    forgetPlacePhoto(poi.id);
    setUploaded({ url: r.photoUrl, thumbUrl: r.photoThumbUrl, source: "upload", credit: null, license: null, link: null });
    setVersion((v) => v + 1);
    setFile(null);
    toast.success("Photo saved", { description: "Visitors now see it on the place's card and page." });
    router.refresh();
  };
  const remove = async () => {
    if (!confirm("Remove this photo?")) return;
    if (await act(() => send(`/api/admin/pois/${poi.id}/photo`, "DELETE"), { success: "Photo removed" })) {
      forgetPlacePhoto(poi.id);
      setUploaded(undefined);
      setVersion((v) => v + 1);
      router.refresh();
    }
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-4">
        <div>
          <h2 className="text-sm font-semibold">Photo</h2>
          <p className="text-xs text-muted">{uploaded ? "Uploaded by staff" : "None uploaded: visitors see a matching public photo or a satellite view."}</p>
        </div>
      </div>
      <PlacePhoto key={version} id={poi.id} lat={poi.lat} lon={poi.lon} color={poi.category?.color} name={poi.name} initial={uploaded} className="aspect-[4/3] w-full" />
      {canEdit && (
        <div className="flex gap-2 p-4">
          <Button variant="secondary" size="sm" onClick={pick}><ImagePlus /> {uploaded ? "Replace photo" : "Upload a photo"}</Button>
          {uploaded && <Button variant="ghost" size="sm" onClick={() => void remove()}><Trash2 /> Remove</Button>}
        </div>
      )}
      <ImageCropDialog file={file} preset={CROP_PRESETS.placePhoto} onClose={() => setFile(null)} onSave={save} />
    </div>
  );
}
