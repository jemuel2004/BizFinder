"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { Category } from "@bizfinder/shared/types";
import { LazyLocationPicker } from "@/components/map/lazy";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ClientError, send } from "@/lib/client";

/** Suggest a missing place: name, category, pin on the map, optional details. Reviewed before it appears. */
export function SuggestForm({ categories, requireEmail }: { categories: Category[]; requireEmail: boolean }) {
  const [v, setV] = useState({ name: "", subcategory_id: "", street: "", phone: "", website: "", opening_hours: "", message: "", reporterName: "", reporterEmail: "" });
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loc) return setError("Pin the place on the map.");
    setBusy(true);
    setError(null);
    try {
      await send("/api/suggestions", "POST", {
        kind: "new_place",
        message: v.message,
        proposed: { name: v.name, subcategory_id: Number(v.subcategory_id) || undefined, street: v.street, phone: v.phone, website: v.website, opening_hours: v.opening_hours, location: loc },
        reporterName: v.reporterName,
        reporterEmail: v.reporterEmail,
      });
      setDone(true);
    } catch (err) {
      setError((err as ClientError).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="card flex flex-col items-center p-10 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-success-soft text-success-ink"><CheckCircle2 className="size-7" /></span>
        <h2 className="mt-5 text-xl font-semibold">Thanks for the suggestion</h2>
        <p className="mt-2 max-w-md text-sm text-muted">Our team will check it. Once approved, {v.name || "the place"} will appear in the directory and on the map.</p>
        <ButtonLink href="/directory" variant="secondary" className="mt-6">Back to the directory</ButtonLink>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-2">
      <div className="card space-y-5 p-6">
        <Field label="Name of the place">{(id) => <Input id={id} required value={v.name} onChange={set("name")} maxLength={200} />}</Field>
        <Field label="Category">
          {(id) => (
            <Select id={id} required value={v.subcategory_id} onChange={set("subcategory_id")}>
              <option value="">Choose a category</option>
              {categories.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  {c.subcategories.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Street address (optional)">{(id) => <Input id={id} value={v.street} onChange={set("street")} />}</Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Phone (optional)">{(id) => <Input id={id} value={v.phone} onChange={set("phone")} />}</Field>
          <Field label="Website (optional)">{(id) => <Input id={id} value={v.website} onChange={set("website")} placeholder="https://" />}</Field>
        </div>
        <Field label="Opening hours (optional)" hint="For example: Mo-Fr 08:00-17:00; Sa 08:00-12:00">{(id) => <Input id={id} value={v.opening_hours} onChange={set("opening_hours")} />}</Field>
        <Field label="Anything else (optional)">{(id) => <Textarea id={id} value={v.message} onChange={set("message")} />}</Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Your name (optional)">{(id) => <Input id={id} value={v.reporterName} onChange={set("reporterName")} />}</Field>
          <Field label={requireEmail ? "Email" : "Email (optional)"} hint="Only staff see it.">{(id) => <Input id={id} type="email" required={requireEmail} value={v.reporterEmail} onChange={set("reporterEmail")} />}</Field>
        </div>
      </div>
      <div className="space-y-4">
        <div className="card overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <p className="text-sm font-semibold">Where is it?</p>
            <p className="text-xs text-muted"><span className="pointer-coarse:hidden">Click</span><span className="hidden pointer-coarse:inline">Tap</span> the map to drop a pin, then drag it to the exact spot.</p>
          </div>
          <LazyLocationPicker value={loc} onChange={setLoc} className="h-[340px] sm:h-[420px]" />
          <p className="num px-5 py-3 font-mono text-xs text-muted">{loc ? `${loc.lat.toFixed(6)}, ${loc.lon.toFixed(6)}` : "No pin yet"}</p>
        </div>
        {error && <p className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger-ink">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Send suggestion</Button>
      </div>
    </form>
  );
}
