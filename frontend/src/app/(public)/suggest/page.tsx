import type { Metadata } from "next";
import { SuggestForm } from "@/components/poi/suggest-form";
import { EmptyState } from "@/components/ui/bits";
import { getMeta } from "@/lib/meta";

export const metadata: Metadata = { title: "Suggest a place", description: "Tell us about a place that's missing from the directory." };

export default async function SuggestPage() {
  const meta = await getMeta();
  const enabled = meta?.settings["corrections.allowNewPlaces"] ?? true;
  return (
    <div className="page py-8 sm:py-10">
      <p className="eyebrow">Contribute</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Suggest a missing place</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">Help complete the map. Suggestions are reviewed by our team before they appear.</p>
      <div className="mt-8">
        {enabled ? <SuggestForm categories={meta?.categories ?? []} requireEmail={meta?.settings["corrections.requireEmail"] ?? false} /> : <EmptyState title="Suggestions are paused">New places can’t be suggested right now. Please check back later.</EmptyState>}
      </div>
    </div>
  );
}
