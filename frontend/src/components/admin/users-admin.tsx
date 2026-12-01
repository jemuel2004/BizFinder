"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound, Pencil, Unlink, UserPlus } from "lucide-react";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES, type Role } from "@bizfinder/shared/constants";
import { formatRelative } from "@bizfinder/shared/format";
import type { Category, StaffUser } from "@bizfinder/shared/types";
import { GoogleMark } from "@/components/auth/google-mark";
import { Badge } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { act, ClientError, send } from "@/lib/client";
import { cn } from "@/lib/utils";

type Form = { email: string; fullName: string; role: Role; status: "active" | "suspended"; categoryScope: number[]; regionScope: string[] };

export function UsersAdmin({ users, categories, regions, meId }: { users: StaffUser[]; categories: Category[]; regions: { code: string; name: string }[]; meId: string }) {
  const router = useRouter();
  const [edit, setEdit] = useState<StaffUser | "new" | null>(null);
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null);
  const reset = async (u: StaffUser) => {
    if (!confirm(`Reset ${u.fullName}'s password? They'll be signed out everywhere.`)) return;
    const r = await act(() => send<{ temporaryPassword: string }>(`/api/admin/users/${u.id}/reset-password`, "POST"));
    if (r) setTemp({ name: u.fullName, password: r.temporaryPassword });
  };
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setEdit("new")}><UserPlus /> Add a staff member</Button></div>
      {/* Phones: the person (with their role under the name) and the buttons; scope and last sign-in from 768/1024px. */}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="px-4 py-3 font-medium sm:px-6">Person</th><th className="hidden px-3 py-3 font-medium sm:table-cell">Role</th><th className="hidden px-3 py-3 font-medium lg:table-cell">Scope</th><th className="hidden px-3 py-3 font-medium md:table-cell">Last sign-in</th><th className="px-2 py-3 sm:px-6"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={cn("border-b border-line/60 last:border-0", u.status === "suspended" && "opacity-60")}>
                <td className="px-4 py-3 sm:px-6"><div className="flex items-center gap-3"><Avatar name={u.fullName} src={u.avatarThumbUrl} size={36} /><div className="min-w-0"><p className="font-medium">{u.fullName}{u.id === meId && <span className="ml-2 text-xs text-subtle">(you)</span>}</p><p className="flex items-center gap-1.5 truncate text-xs text-muted">{u.email}{u.googleEmail && <span title={`Signs in with Google (${u.googleEmail})`} className="inline-flex"><GoogleMark className="size-3" /></span>}</p><p className="mt-1 flex flex-wrap gap-1 sm:hidden"><Badge tone={u.role === "admin" ? "primary" : "neutral"}>{ROLE_LABELS[u.role]}</Badge>{u.status === "suspended" && <Badge tone="danger">Suspended</Badge>}</p></div></div></td>
                <td className="hidden px-3 py-3 sm:table-cell"><Badge tone={u.role === "admin" ? "primary" : "neutral"}>{ROLE_LABELS[u.role]}</Badge>{u.status === "suspended" && <Badge tone="danger" className="ml-1">Suspended</Badge>}</td>
                <td className="hidden px-3 py-3 text-xs text-muted lg:table-cell">{u.categoryScope.length || u.regionScope.length ? `${u.categoryScope.length ? `${u.categoryScope.length} categor${u.categoryScope.length === 1 ? "y" : "ies"}` : "All categories"} · ${u.regionScope.length ? `${u.regionScope.length} region${u.regionScope.length === 1 ? "" : "s"}` : "all regions"}` : "Everything"}</td>
                <td className="hidden px-3 py-3 text-xs text-muted md:table-cell">{u.lastLoginAt ? formatRelative(u.lastLoginAt) : "Never"}</td>
                <td className="whitespace-nowrap px-2 py-3 text-right sm:px-6">
                  <Button size="icon-sm" variant="ghost" onClick={() => setEdit(u)} aria-label={`Edit ${u.fullName}`}><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => reset(u)} aria-label={`Reset ${u.fullName}'s password`}><KeyRound /></Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <UserDialog user={edit === "new" ? null : edit} categories={categories} regions={regions} onClose={() => setEdit(null)} onSaved={(pw, name) => { setEdit(null); if (pw) setTemp({ name, password: pw }); router.refresh(); }} />}
      <Dialog open={!!temp} onOpenChange={(o) => !o && setTemp(null)} size="sm" title="Temporary password" description={`Give this to ${temp?.name} privately. They choose their own when they sign in. It won't be shown again.`} footer={<Button onClick={() => setTemp(null)}>Done</Button>}>
        <p className="rounded-xl bg-surface-muted p-4 text-center font-mono text-lg font-semibold tracking-wide">{temp?.password}</p>
      </Dialog>
    </div>
  );
}

function UserDialog({ user, categories, regions, onClose, onSaved }: { user: StaffUser | null; categories: Category[]; regions: { code: string; name: string }[]; onClose: () => void; onSaved: (password: string | null, name: string) => void }) {
  const [f, setF] = useState<Form>({ email: user?.email ?? "", fullName: user?.fullName ?? "", role: user?.role ?? "reviewer", status: user?.status ?? "active", categoryScope: user?.categoryScope ?? [], regionScope: user?.regionScope ?? [] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toggle = <K extends "categoryScope" | "regionScope">(k: K, v: Form[K][number]) => setF((x) => ({ ...x, [k]: (x[k] as unknown[]).includes(v) ? (x[k] as unknown[]).filter((y) => y !== v) : [...x[k], v] }));
  const save = async () => {
    setBusy(true);
    try {
      if (user) {
        await send(`/api/admin/users/${user.id}`, "PATCH", { email: f.email, fullName: f.fullName, role: f.role, status: f.status, categoryScope: f.categoryScope, regionScope: f.regionScope });
        onSaved(null, f.fullName);
      } else {
        const r = await send<{ temporaryPassword: string }>("/api/admin/users", "POST", f);
        onSaved(r.temporaryPassword, f.fullName);
      }
    } catch (e) {
      const err = e as ClientError;
      setErrors(err.fieldErrors ?? { _: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={user ? `Edit ${user.fullName}` : "Add a staff member"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>{user ? "Save" : "Create account"}</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" error={errors.fullName}>{(id) => <Input id={id} value={f.fullName} onChange={(e) => setF((x) => ({ ...x, fullName: e.target.value }))} />}</Field>
          <Field label="Email" hint={user ? "They sign in with this address." : undefined} error={errors.email}>{(id) => <Input id={id} type="email" value={f.email} onChange={(e) => setF((x) => ({ ...x, email: e.target.value }))} />}</Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Role</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLES.map((r) => (
              <button key={r} type="button" onClick={() => setF((x) => ({ ...x, role: r }))} aria-pressed={f.role === r} className={cn("rounded-xl border p-3 text-left transition-all", f.role === r ? "border-primary bg-primary-soft" : "border-line hover:border-line-strong")}>
                <span className="text-sm font-medium">{ROLE_LABELS[r]}</span>
                <span className="mt-0.5 block text-xs text-muted">{ROLE_DESCRIPTIONS[r]}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <p className="text-[13px] font-medium">Limit to categories <span className="font-normal text-subtle">(none selected = all)</span></p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {categories.map((c) => <button key={c.id} type="button" onClick={() => toggle("categoryScope", c.id)} aria-pressed={f.categoryScope.includes(c.id)} className={cn("inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs pointer-coarse:min-h-9 pointer-coarse:px-3", f.categoryScope.includes(c.id) ? "border-primary bg-primary-soft text-primary-ink" : "border-line text-muted")}>{c.short}</button>)}
          </div>
        </div>
        <div>
          <p className="text-[13px] font-medium">Limit to regions <span className="font-normal text-subtle">(none selected = all)</span></p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {regions.map((r) => <button key={r.code} type="button" onClick={() => toggle("regionScope", r.code)} aria-pressed={f.regionScope.includes(r.code)} className={cn("inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs pointer-coarse:min-h-9 pointer-coarse:px-3", f.regionScope.includes(r.code) ? "border-primary bg-primary-soft text-primary-ink" : "border-line text-muted")}>{r.name}</button>)}
          </div>
        </div>
        {user?.googleEmail && <GoogleLink user={user} />}
        {user && <Field label="Account status">{(id) => <Select id={id} value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value as Form["status"] }))}><option value="active">Active</option><option value="suspended">Suspended (signed out, can’t sign in)</option></Select>}</Field>}
        {errors._ && <p className="text-sm text-danger-ink">{errors._}</p>}
      </div>
    </Dialog>
  );
}

/** The staff member's connected Google account, with a way to disconnect it (for example when they lose access to it). */
function GoogleLink({ user }: { user: StaffUser }) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  const disconnect = async () => {
    if (!confirm(`Disconnect ${user.fullName}'s Google account? They'll sign in with their email and password.`)) return;
    if (await act(() => send(`/api/admin/users/${user.id}/google`, "DELETE"), { success: "Google account disconnected" })) {
      setGone(true);
      router.refresh();
    }
  };
  if (gone) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-white"><GoogleMark /></span>
        <div className="min-w-0">
          <p className="text-[13px] font-medium">Signs in with Google</p>
          <p className="truncate text-xs text-muted">{user.googleEmail}</p>
        </div>
      </div>
      <Button size="sm" variant="ghost" onClick={() => void disconnect()}><Unlink /> Disconnect</Button>
    </div>
  );
}
