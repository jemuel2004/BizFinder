"use client";

import { useMemo, useState } from "react";
import { Switch } from "radix-ui";
import { RotateCcw, Save } from "lucide-react";
import { SETTINGS, type SettingDef, type SettingGroup } from "@bizfinder/shared/settings";
import { formatRelative } from "@bizfinder/shared/format";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { act, ClientError, send } from "@/lib/client";
import { live } from "@/lib/live";
import { cn } from "@/lib/utils";

type Changed = Record<string, { at: string; by: string | null }>;

type Key = keyof typeof SETTINGS;

/** One settings group, rendered from the shared registry; `only` shows just those of its settings, in that order. */
export function SettingsForm({ group, only, values, defaults, changed, canEdit }: { group: SettingGroup; only?: readonly string[]; values: Record<string, unknown>; defaults: Record<string, unknown>; changed: Changed; canEdit: boolean }) {
  const onlyKeys = only?.join(",");
  const keys = useMemo(() => {
    const inGroup = (k: string): k is Key => k in SETTINGS && SETTINGS[k as Key].group === group;
    return onlyKeys ? onlyKeys.split(",").filter(inGroup) : (Object.keys(SETTINGS) as Key[]).filter(inGroup);
  }, [group, onlyKeys]);
  const [draft, setDraft] = useState<Record<string, unknown>>(() => Object.fromEntries(keys.map((k) => [k, values[k]])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const dirty = keys.filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(values[k]));

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await send("/api/admin/settings", "PUT", { values: Object.fromEntries(dirty.map((k) => [k, draft[k]])) });
      const { toast } = await import("sonner");
      toast.success("Settings saved");
      // Updates this page, the header and every open page (name, announcement…) without a reload.
      live.announce("settings_changed");
    } catch (e) {
      setErrors((e as ClientError).fieldErrors ?? { _: (e as ClientError).message });
    } finally {
      setBusy(false);
    }
  };
  const reset = async (key: string) => {
    if (await act(() => send("/api/admin/settings/reset", "POST", { keys: [key] }), { success: "Back to the default" })) {
      setDraft((d) => ({ ...d, [key]: defaults[key] }));
      live.announce("settings_changed");
    }
  };

  return (
    <div className="card divide-y divide-line">
      {keys.map((key) => {
        const def = SETTINGS[key] as SettingDef;
        const numDef = def as Extract<SettingDef, { min: number }>;
        const v = draft[key];
        const isDefault = JSON.stringify(values[key]) === JSON.stringify(defaults[key]);
        return (
          <div key={key} className="grid gap-4 px-6 py-5 md:grid-cols-[1fr_minmax(220px,340px)]">
            <div>
              <label htmlFor={key} className="text-sm font-medium">{def.label}</label>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{def.help}</p>
              <p className="mt-1.5 text-xs text-subtle">
                {isDefault ? "Default" : changed[key] ? `Changed ${formatRelative(changed[key].at)}${changed[key].by ? ` by ${changed[key].by}` : ""}` : "Custom"}
                {!isDefault && canEdit && <button type="button" onClick={() => reset(key)} className="ml-2 inline-flex items-center gap-1 text-primary hover:underline"><RotateCcw className="size-3" /> Reset</button>}
              </p>
            </div>
            <div className="md:pt-0.5">
              {def.type === "boolean" ? (
                <Switch.Root id={key} checked={!!v} disabled={!canEdit} onCheckedChange={(c) => setDraft((d) => ({ ...d, [key]: c }))} className={cn("relative h-6 w-11 rounded-full transition-colors disabled:opacity-50", v ? "bg-primary" : "bg-surface-sunken")}>
                  <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-[22px]" />
                </Switch.Root>
              ) : def.type === "select" ? (
                <Select id={key} disabled={!canEdit} value={String(v)} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}>
                  {def.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              ) : def.type === "text" || def.type === "string" ? (
                def.type === "text" ? (
                  <Textarea id={key} disabled={!canEdit} value={String(v ?? "")} maxLength={def.maxLength} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} className="min-h-20" />
                ) : (
                  <Input id={key} disabled={!canEdit} value={String(v ?? "")} maxLength={def.maxLength} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} />
                )
              ) : (
                <div className="relative">
                  <Input id={key} type="number" disabled={!canEdit} value={String(v)} min={numDef.min} max={numDef.max} step={numDef.step ?? (numDef.type === "integer" ? 1 : 0.05)} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value === "" ? "" : Number(e.target.value) }))} className={cn("num", numDef.unit && "pr-16")} />
                  {numDef.unit && <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-xs text-muted">{numDef.unit}</span>}
                </div>
              )}
              {errors[key] && <p className="mt-1.5 text-xs font-medium text-danger-ink">{errors[key]}</p>}
            </div>
          </div>
        );
      })}
      {canEdit && (
        <div className="flex items-center justify-between gap-3 bg-surface-muted/50 px-6 py-4">
          <p className="text-xs text-muted">{dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? "" : "s"}` : "All changes saved"}{errors._ && <span className="ml-2 text-danger-ink">{errors._}</span>}</p>
          <Button onClick={save} loading={busy} disabled={!dirty.length}><Save /> Save changes</Button>
        </div>
      )}
    </div>
  );
}
