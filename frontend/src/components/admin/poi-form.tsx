"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Lock, Save, Trash2 } from "lucide-react";
import { FIELD_LABELS, VERIFICATION_LABELS, type Verification } from "@bizfinder/shared/constants";
import type { Category, PoiDetail } from "@bizfinder/shared/types";
import { LazyLocationPicker } from "@/components/map/lazy";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { act, ClientError, send } from "@/lib/client";

type Values = { name: string; altName: string; subcategoryId: string; description: string; street: string; houseNumber: string; addressFull: string; postcode: string; phone: string; email: string; website: string; openingHours: string; status: string; reason: string };

/**
 * A place's details. Staff whose role can't edit places (reviewers) see the same fields
 * read-only; they verify the place in the panel beside it instead.
 */
export function PoiForm({ poi, categories, canDelete, canEdit = true }: { poi: PoiDetail | null; categories: Category[]; canDelete: boolean; canEdit?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState<Values>({
    name: poi?.name ?? "", altName: poi?.altName ?? "", subcategoryId: String(poi?.subcategory?.id ?? ""), description: poi?.description ?? "",
    street: poi?.street ?? "", houseNumber: poi?.houseNumber ?? "", addressFull: poi?.addressFull ?? "", postcode: poi?.postcode ?? "",
    phone: poi?.phone ?? "", email: poi?.email ?? "", website: poi?.website ?? "", openingHours: poi?.openingHours ?? "",
    status: poi?.status === "merged" ? "active" : (poi?.status ?? "active"), reason: "",
  });
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(poi ? { lat: poi.lat, lon: poi.lon } : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const locked = new Set(poi?.lockedFields ?? []);
  const lockHint = (f: string) => (locked.has(f) ? <span className="inline-flex items-center gap-1 text-[11px] text-subtle"><Lock className="size-3" /> kept on re-import</span> : null);

  const save = async () => {
    if (!loc) return setErrors({ lat: "Place the pin on the map." });
    setBusy(true);
    setErrors({});
    try {
      const body = { ...v, subcategoryId: Number(v.subcategoryId), lat: loc.lat, lon: loc.lon };
      const r = poi ? await send<{ id: number }>(`/api/admin/pois/${poi.id}`, "PATCH", body) : await send<{ id: number }>("/api/admin/pois", "POST", body);
      const { toast } = await import("sonner");
      toast.success(poi ? "Changes saved" : "Place added");
      if (!poi) router.push(`/admin/places/${r.id}`);
      else {
        setV((x) => ({ ...x, reason: "" }));
        router.refresh();
      }
    } catch (e) {
      const err = e as ClientError;
      setErrors(err.fieldErrors ?? { _: err.message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!poi || !confirm(`Delete “${poi.name}” permanently? Its history is deleted too. Archiving keeps it instead.`)) return;
    if (await act(() => send(`/api/admin/pois/${poi.id}`, "DELETE"), { success: "Place deleted" })) router.push("/admin/places");
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
      {/* Read-only fields stay fully legible (not faded like a disabled control). */}
      <fieldset disabled={!canEdit} className="card min-w-0 space-y-5 p-6 [&_:disabled]:cursor-default [&_:disabled]:bg-surface-muted/50 [&_:disabled]:opacity-100">
        {!canEdit && (
          <p className="flex items-start gap-2.5 rounded-xl bg-surface-muted px-4 py-3 text-[13px] text-muted">
            <Lock className="mt-0.5 size-4 shrink-0" />
            <span>Read-only for your role. You can verify this place or mark it for review; editing its details is done by data managers and administrators.</span>
          </p>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={<span className="flex items-center justify-between gap-2">{FIELD_LABELS.name} {lockHint("name")}</span>} error={errors.name}>{(id) => <Input id={id} value={v.name} onChange={set("name")} />}</Field>
          <Field label={FIELD_LABELS.alt_name}>{(id) => <Input id={id} value={v.altName} onChange={set("altName")} />}</Field>
        </div>
        <Field label={<span className="flex items-center justify-between gap-2">Category {lockHint("subcategory_id")}</span>} error={errors.subcategoryId}>
          {(id) => (
            <Select id={id} value={v.subcategoryId} onChange={set("subcategoryId")}>
              <option value="">Choose a category</option>
              {categories.map((c) => <optgroup key={c.id} label={c.name}>{c.subcategories.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
            </Select>
          )}
        </Field>
        <Field label={FIELD_LABELS.description}>{(id) => <Textarea id={id} value={v.description} onChange={set("description")} />}</Field>
        <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
          <Field label={<span className="flex items-center justify-between gap-2">{FIELD_LABELS.street} {lockHint("street")}</span>}>{(id) => <Input id={id} value={v.street} onChange={set("street")} />}</Field>
          <Field label={FIELD_LABELS.house_number}>{(id) => <Input id={id} value={v.houseNumber} onChange={set("houseNumber")} />}</Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
          <Field label={FIELD_LABELS.address_full}>{(id) => <Input id={id} value={v.addressFull} onChange={set("addressFull")} />}</Field>
          <Field label={FIELD_LABELS.postcode}>{(id) => <Input id={id} value={v.postcode} onChange={set("postcode")} />}</Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label={<span className="flex items-center justify-between gap-2">{FIELD_LABELS.phone} {lockHint("phone")}</span>}>{(id) => <Input id={id} value={v.phone} onChange={set("phone")} />}</Field>
          <Field label={FIELD_LABELS.email} error={errors.email}>{(id) => <Input id={id} value={v.email} onChange={set("email")} />}</Field>
          <Field label={FIELD_LABELS.website}>{(id) => <Input id={id} value={v.website} onChange={set("website")} />}</Field>
        </div>
        <Field label={FIELD_LABELS.opening_hours} hint="OpenStreetMap format, e.g. Mo-Fr 08:00-17:00; Sa 08:00-12:00; Su off">{(id) => <Input id={id} value={v.openingHours} onChange={set("openingHours")} className="font-mono text-[13px]" />}</Field>
        {canEdit ? (
          <div className="grid gap-5 sm:grid-cols-[1fr_2fr]">
            <Field label="Status">{(id) => <Select id={id} value={v.status} onChange={set("status")}><option value="active">Active (listed)</option><option value="hidden">Hidden</option><option value="archived">Archived</option></Select>}</Field>
            <Field label="Reason for this change" hint="Recorded in the history (for example the source you checked).">{(id) => <Input id={id} value={v.reason} onChange={set("reason")} />}</Field>
          </div>
        ) : (
          <Field label="Status">{(id) => <Select id={id} value={v.status} onChange={set("status")} className="sm:max-w-xs"><option value="active">Active (listed)</option><option value="hidden">Hidden</option><option value="archived">Archived</option></Select>}</Field>
        )}
        {errors._ && <p className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger-ink">{errors._}</p>}
        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            {poi && canDelete ? <Button variant="ghost" className="text-danger-ink hover:bg-danger-soft hover:text-danger-ink" onClick={remove}><Trash2 /> Delete</Button> : <span />}
            <Button onClick={save} loading={busy}><Save /> {poi ? "Save changes" : "Add place"}</Button>
          </div>
        )}
      </fieldset>
      <div className="card overflow-hidden xl:sticky xl:top-20 xl:self-start">
        <div className="border-b border-line px-5 py-3.5">
          <p className="flex items-center justify-between text-sm font-semibold">Map location {lockHint("location")}</p>
          <p className="text-xs text-muted">{canEdit ? "Click the map or drag the pin. The barangay and city update automatically." : "Where this place is on the map."}</p>
        </div>
        <LazyLocationPicker value={loc} onChange={setLoc} readOnly={!canEdit} className="h-[380px]" />
        <p className="num px-5 py-3 font-mono text-xs text-muted">{loc ? `${loc.lat.toFixed(6)}, ${loc.lon.toFixed(6)}` : "No location yet"}{errors.lat && <span className="ml-2 text-danger-ink">{errors.lat}</span>}</p>
      </div>
    </div>
  );
}

export function VerifyPanel({ poi }: { poi: PoiDetail }) {
  const router = useRouter();
  const [verification, setVerification] = useState<Verification>(poi.verification);
  const [note, setNote] = useState(poi.verificationNote ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    if (await act(() => send(`/api/admin/pois/${poi.id}/verify`, "POST", { verification, note }), { success: "Verification saved" })) router.refresh();
    setBusy(false);
  };
  return (
    <div className="card space-y-4 p-5">
      <h2 className="text-sm font-semibold">Verification</h2>
      <Select value={verification} onChange={(e) => setVerification(e.target.value as Verification)} aria-label="Verification">
        {Object.entries(VERIFICATION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </Select>
      <Field label="How it was checked" hint="For example: “Called the clinic on 12 Nov” or “LGU business permit list 2026”.">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16" />}</Field>
      <Button variant="soft" onClick={save} loading={busy} className="w-full">Save verification</Button>
    </div>
  );
}
