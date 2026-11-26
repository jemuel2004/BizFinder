"use client";

import { Copy, Navigation, PencilLine, Share2 } from "lucide-react";
import { toast } from "sonner";
import type { PoiDetail } from "@bizfinder/shared/types";
import { PrintButton } from "@/components/print/print-document";
import { Button, buttonClass } from "@/components/ui/button";
import { ReportDialog } from "./report-dialog";

export function PlaceActions({ poi, reportsEnabled, requireEmail }: { poi: PoiDetail; reportsEnabled: boolean; requireEmail: boolean }) {
  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: poi.name, text: `${poi.name} · ${poi.area}`, url });
        return;
      } catch {
        // dismissed: fall back to copying
      }
    }
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  };
  const copyCoords = async () => {
    await navigator.clipboard.writeText(`${poi.lat.toFixed(6)}, ${poi.lon.toFixed(6)}`);
    toast.success("Coordinates copied", { description: `${poi.lat.toFixed(6)}, ${poi.lon.toFixed(6)}` });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <a href={`https://www.google.com/maps/dir/?api=1&destination=${poi.lat},${poi.lon}`} target="_blank" rel="noreferrer" className={buttonClass("primary", "md")}>
        <Navigation /> Directions
      </a>
      <Button variant="secondary" onClick={share}><Share2 /> Share</Button>
      <Button variant="secondary" onClick={copyCoords}><Copy /> Coordinates</Button>
      <PrintButton label="Print" />
      {reportsEnabled && (
        <ReportDialog poi={poi} requireEmail={requireEmail} trigger={(open) => <Button variant="ghost" onClick={open}><PencilLine /> Suggest an edit</Button>} />
      )}
    </div>
  );
}
