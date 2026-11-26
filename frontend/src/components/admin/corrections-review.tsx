"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Check, ExternalLink, X } from "lucide-react";
import { FIELD_LABELS, REPORT_KIND_LABELS } from "@bizfinder/shared/constants";
import { formatRelative, placePath } from "@bizfinder/shared/format";
import type { Category, Correction } from "@bizfinder/shared/types";
import { Badge, Pagination } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Textarea } from "@/components/ui/form";
import { act, send } from "@/lib/client";
import { cn } from "@/lib/utils";

const CURRENT: Record<string, (c: Correction) => unknown> = {
  name: (c) => c.poi?.name, alt_name: (c) => c.poi?.altName, phone: (c) => c.poi?.phone, website: (c) => c.poi?.website, email: (c) => c.poi?.email,
  opening_hours: (c) => c.poi?.openingHours, street: (c) => c.poi?.street, address_full: (c) => c.poi?.addressFull, description: (c) => c.poi?.description,
  house_number: (c) => c.poi?.houseNumber, postcode: (c) => c.poi?.postcode, subcategory_id: (c) => c.poi?.subcategory?.name,
  location: (c) => (c.poi ? `${c.poi.lat.toFixed(5)}, ${c.poi.lon.toFixed(5)}` : null),
};

export function CorrectionsReview({ data, categories }: { data: { items: Correction[]; total: number; page: number; pages: number; counts: Record<string, number> }; categories: Category[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const status = params.get("status") ?? "pending";
  const [active, setActive] = useState<number | null>(data.items[0]?.id ?? null);
  const current = data.items.find((c) => c.id === active) ?? null;
  const subName = (id: unknown) => categories.flatMap((c) => c.subcategories).find((s) => s.id === Number(id))?.name ?? String(id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {["pending", "approved", "rejected"].map((s) => (
          <button key={s} type="button" onClick={() => router.push(`${pathname}?status=${s}`)} className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium capitalize", status === s ? "bg-foreground text-background" : "text-muted hover:bg-surface-muted")}>
            {s} <span className="num opacity-70">{data.counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <ul className="card max-h-[70dvh] divide-y divide-line overflow-y-auto scrollbar-thin">
          {data.items.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setActive(c.id)} className={cn("w-full px-4 py-3 text-left transition-colors", active === c.id ? "bg-primary-soft" : "hover:bg-surface-muted")}>
                <p className="truncate text-sm font-medium">{c.poi?.name ?? String(c.proposed.name ?? "Suggested place")}</p>
                <p className="text-xs text-muted">{REPORT_KIND_LABELS[c.kind]} · {formatRelative(c.createdAt)}</p>
              </button>
            </li>
          ))}
          {!data.items.length && <li className="px-4 py-10 text-center text-sm text-muted">Nothing here.</li>}
        </ul>
        {current ? <Review key={current.id} c={current} subName={subName} onDone={() => router.refresh()} /> : <div className="card grid place-items-center p-10 text-sm text-muted">Choose a report.</div>}
      </div>
      <Pagination page={data.page} pages={data.pages} href={(n) => `${pathname}?status=${status}&page=${n}`} />
    </div>
  );
}

function Review({ c, subName, onDone }: { c: Correction; subName: (id: unknown) => string; onDone: () => void }) {
  const fields = Object.keys(c.proposed).filter((k) => k in FIELD_LABELS);
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(fields.filter((f) => f !== "location").map((f) => [f, String(c.proposed[f] ?? "")])));
  const [note, setNote] = useState("");
  const [lock, setLock] = useState(true);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = c.status === "pending";
  const decide = async (approve: boolean) => {
    setBusy(true);
    const ok = approve
      ? await act(() => send(`/api/admin/corrections/${c.id}/approve`, "POST", { changes: values, note, lock, markVerified: verified }), { success: c.kind === "new_place" ? "Place added" : "Correction applied" })
      : await act(() => send(`/api/admin/corrections/${c.id}/reject`, "POST", { note }), { success: "Report rejected" });
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-line px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Badge tone={c.kind === "closed" ? "danger" : "primary"}>{REPORT_KIND_LABELS[c.kind]}</Badge>
          <h2 className="mt-2 text-lg font-semibold">{c.poi?.name ?? String(c.proposed.name ?? "Suggested place")}</h2>
          <p className="text-xs text-muted">From {c.reporterName ?? "a visitor"}{c.reporterEmail ? ` (${c.reporterEmail})` : ""} · {formatRelative(c.createdAt)}</p>
        </div>
        {c.poi && <Link href={placePath(c.poi)} target="_blank" className="inline-flex items-center gap-1 text-sm text-primary">Public page <ExternalLink className="size-3.5" /></Link>}
      </div>
      <div className="space-y-5 p-6">
        {c.message && <blockquote className="rounded-xl border-l-4 border-primary bg-surface-muted px-4 py-3 text-sm">{c.message}</blockquote>}
        {fields.length > 0 ? (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-subtle"><th className="w-36 pb-2 font-medium">Field</th><th className="pb-2 font-medium">Now</th><th className="pb-2 font-medium">Proposed</th></tr></thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f} className="border-t border-line/60">
                  <td className="py-2 text-xs text-subtle">{FIELD_LABELS[f as keyof typeof FIELD_LABELS]}</td>
                  <td className="max-w-[220px] truncate py-2 pr-3 text-muted">{String(CURRENT[f]?.(c) ?? "—")}</td>
                  <td className="py-2">
                    {f === "location" ? <span className="font-mono text-xs">{JSON.stringify(c.proposed.location)}</span>
                      : f === "subcategory_id" ? <span>{subName(c.proposed[f])}</span>
                      : pending ? <Input value={values[f] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))} className="h-8 text-[13px]" />
                      : String(c.proposed[f] ?? "")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-sm text-muted">{c.kind === "closed" ? "Approving archives the place (it stays in the history)." : "No field values were proposed."}</p>}
        {pending ? (
          <>
            <Textarea placeholder="Reason for the decision (kept in the history), e.g. “Confirmed by phone”" value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16" />
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Checkbox checked={lock} onChange={(e) => setLock(e.target.checked)} label="Keep these values when newer datasets are imported" />
              <Checkbox checked={verified} onChange={(e) => setVerified(e.target.checked)} label="Mark the place as verified" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => decide(false)} loading={busy} disabled={note.trim().length < 3}><X /> Reject</Button>
              <Button onClick={() => decide(true)} loading={busy} disabled={note.trim().length < 3}><Check /> Approve</Button>
            </div>
          </>
        ) : (
          <p className="rounded-xl bg-surface-muted px-4 py-3 text-sm text-muted">{c.status === "approved" ? "Approved" : "Rejected"} by {c.reviewedBy ?? "staff"}{c.reviewedAt ? ` ${formatRelative(c.reviewedAt)}` : ""}{c.resolutionNote ? `: “${c.resolutionNote}”` : ""}</p>
        )}
      </div>
    </div>
  );
}
