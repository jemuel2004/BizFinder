"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { ClientError, send } from "@/lib/client";

export function PasswordDialog({ open, onOpenChange, forced }: { open: boolean; onOpenChange: (o: boolean) => void; forced?: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await send("/api/auth/password", "POST", { currentPassword: current, newPassword: next });
      toast.success("Password changed", { description: "Other sessions were signed out." });
      setCurrent("");
      setNext("");
      onOpenChange(false);
    } catch (e) {
      const err = e as ClientError;
      setErrors(err.fieldErrors ?? { _: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={forced ? "Choose a new password" : "Change password"}
      description={forced ? "Your account uses a temporary password. Choose your own to continue." : undefined}
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Later</Button><Button onClick={save} loading={busy}>Save password</Button></>}
    >
      <div className="space-y-4">
        <Field label="Current password" error={errors.currentPassword}>{(id) => <Input id={id} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
        <Field label="New password" hint="At least 10 characters." error={errors.newPassword}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}</Field>
        {errors._ && <p className="text-sm text-danger-ink">{errors._}</p>}
      </div>
    </Dialog>
  );
}
