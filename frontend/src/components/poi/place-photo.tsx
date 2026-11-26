"use client";

import { useCallback, useEffect, useState } from "react";
import { Camera, Satellite } from "lucide-react";
import type { PlacePhoto as Photo } from "@bizfinder/shared/types";
import { SatelliteView } from "@/components/media/satellite-view";
import { getJson } from "@/lib/client";
import { cn } from "@/lib/utils";

const cache = new Map<number, Photo | null>();

/**
 * The picture at the top of a place card: a photo of the place when one exists (uploaded by
 * staff, or a matching Wikimedia Commons photo), otherwise a satellite view of the exact spot.
 * Credits are always shown, as the licenses require.
 */
export function PlacePhoto({ id, lat, lon, color, name, className, initial }: {
  id: number; lat: number; lon: number; color?: string; name: string; className?: string; initial?: Photo | null;
}) {
  const known = initial !== undefined ? initial : cache.get(id);
  const [photo, setPhoto] = useState<Photo | null | undefined>(known);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(false);
  // A server-rendered image may finish loading before React attaches onLoad: check on mount too.
  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el?.complete && el.naturalWidth > 0) setShown(true);
  }, []);

  useEffect(() => {
    if (initial !== undefined || cache.has(id)) return;
    let live = true;
    getJson<{ photo: Photo | null }>(`/api/pois/${id}/photo`)
      .then((r) => {
        cache.set(id, r.photo);
        if (live) setPhoto(r.photo);
      })
      .catch(() => live && setPhoto(null));
    return () => {
      live = false;
    };
  }, [id, initial]);

  const usePhoto = photo && !failed;
  return (
    <figure className={cn("relative overflow-hidden bg-surface-sunken", className)}>
      {photo === undefined ? (
        <div className="skeleton absolute inset-0" />
      ) : usePhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote (Commons) or our own pre-sized WebP
        <img
          ref={imgRef}
          src={photo.thumbUrl}
          srcSet={`${photo.thumbUrl} 640w, ${photo.url} 1280w`}
          sizes="(max-width: 640px) 100vw, 420px"
          alt={`Photo of ${name}`}
          onLoad={() => setShown(true)}
          onError={() => setFailed(true)}
          className={cn("absolute inset-0 size-full object-cover transition-[opacity,transform] duration-700", shown ? "scale-100 opacity-100" : "scale-[1.03] opacity-0")}
        />
      ) : (
        <SatelliteView lat={lat} lon={lon} color={color} className="absolute inset-0" />
      )}
      {photo !== undefined && (
        <figcaption className="absolute bottom-2 left-2.5 right-2.5 flex items-center gap-1.5 text-[10.5px] font-medium text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
          {usePhoto ? <Camera className="size-3 shrink-0" /> : <Satellite className="size-3 shrink-0" />}
          <span className="truncate">
            {usePhoto
              ? photo.source === "upload"
                ? "Photo · BizFinder"
                : <>Photo{photo.credit ? ` · ${photo.credit}` : ""}{photo.license ? ` · ${photo.license}` : ""} · {photo.link ? <a href={photo.link} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">Wikimedia Commons</a> : "Wikimedia Commons"}</>
              : "Satellite view · Esri, Maxar, Earthstar Geographics"}
          </span>
        </figcaption>
      )}
    </figure>
  );
}

/** Forgets a looked-up photo (after staff upload or remove one), so the next view asks again. */
export function forgetPlacePhoto(id: number) {
  cache.delete(id);
}
