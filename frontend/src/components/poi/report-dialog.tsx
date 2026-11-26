"use client";

import { useState } from "react";
import { CheckCircle2, MessageSquareWarning } from "lucide-react";
import { REPORT_KIND_LABELS, type ReportKind } from "@bizfinder/shared/constants";
import type { PoiDetail } from "@bizfinder/shared/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { ClientError, send } from "@/lib/client";
import { cn } from "@/lib/utils";

const KINDS: ReportKind[] = ["wrong_info", "missing_info", "wrong_location", "closed", "duplicate", "other"];
const EDITABLE: { key: string; label: string; from: (p: PoiDetail) => string | null; placeholder?: string }[] = [
  { key: "name", label: "Name", from: (p) => p.name },
  { key: "phone", label: "Phone", from: (p) => p.phone, placeholder: "e.g. (02) 8123 4567" },
  { key: "website", label: "Website", from: (p) => p.website, placeholder: "https://…" },
  { key: "opening_hours", label: "Opening hours", from: (p) => p.openingHours, placeholder: "e.g. Mo-Fr 08:00-17:00; Sa 08:00-12:00" },
  { key: "street", label: "Street", from: (p) => p.street },
  { key: "address_full", label: "Full address", from: (p) => p.addressFull },
];

/** "Suggest an edit": what's wrong, optional corrected values, optional contact. Reviewed by staff. */
export function ReportDialog({ poi, requireEmail, trigger }: { poi: PoiDetail; requireEmail: boolean; trigger: (open: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ReportKind>("wrong_info");
  const [message, setMessage] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    setBusy(true);
    setErrors({});
    const proposed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v.trim() && v.trim() !== (EDITABLE.find((e) => e.key === k)?.from(poi) ?? "")));
    try {
      await send(`/api/pois/${poi.id}/reports`, "POST", { kind, message, proposed, reporterName: name, reporterEmail: email, website2: hp });
      setDone(true);
    } catch (e) {
      const err = e as ClientError;
      setErrors(err.fieldErrors ?? { _: err.message });
    } finally {
      setBusy(false);
    }
  };

  const close = (o: boolean) => {
    setOpen(o);
    if (!o) setTimeout(() => { setDone(false); setValues({}); setMessage(""); }, 250);
  };

  return (
    <>
      {trigger(() => setOpen(true))}
      <Dialog
        open={open}
        onOpenChange={close}
        size="lg"
        title={done ? "Thank you" : "Suggest an edit"}
        description={done ? undefined : `Tell us what's wrong with ${poi.name}. Our team reviews every report before anything changes.`}
        footer={done ? <Button onClick={() => close(false)}>Done</Button> : (
          <>
            <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
            <Button onClick={submit} loading={busy}>Send report</Button>
          </>
        )}
      >
        {done ? (
          <div className="flex flex-col items-center py-6 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-success-soft text-success-ink"><CheckCircle2 className="size-7" /></span>
            <p className="mt-4 max-w-sm text-sm text-muted">Your report is in the review queue. Corrections are applied after a staff member checks them, and the change is recorded in the place&apos;s history.</p>
          </div>
        ) : (
          <div className="space-y-6">
            <fieldset>
              <legend className="mb-2.5 text-[13px] font-medium">What&apos;s the problem?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {KINDS.map((k) => (
                  <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={cn("rounded-xl border px-3.5 py-2.5 text-left text-sm transition-all", kind === k ? "border-primary bg-primary-soft text-primary-ink shadow-xs" : "border-line hover:border-line-strong")}>
                    {REPORT_KIND_LABELS[k]}
                  </button>
                ))}
              </div>
            </fieldset>
            {(kind === "wrong_info" || kind === "missing_info") && (
              <div className="grid gap-4 sm:grid-cols-2">
                {EDITABLE.map((f) => (
                  <Field key={f.key} label={f.label} className={f.key === "opening_hours" || f.key === "address_full" ? "sm:col-span-2" : ""}>
                    {(id) => <Input id={id} placeholder={f.from(poi) ?? f.placeholder ?? "Not listed yet"} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />}
                  </Field>
                ))}
              </div>
            )}
            <Field label="Details" hint={kind === "wrong_location" ? "Describe where it actually is (a nearby landmark helps)." : "Anything that helps us check, such as how you know."}>
              {(id) => <Textarea id={id} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your name (optional)">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}</Field>
              <Field label={requireEmail ? "Email" : "Email (optional)"} hint="Only staff see it, to follow up." error={errors.reporterEmail}>
                {(id, d) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-describedby={d} />}
              </Field>
            </div>
            <input type="text" value={hp} onChange={(e) => setHp(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" />
            {errors._ && <p className="flex items-center gap-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-ink"><MessageSquareWarning className="size-4" /> {errors._}</p>}
          </div>
        )}
      </Dialog>
    </>
  );
}
