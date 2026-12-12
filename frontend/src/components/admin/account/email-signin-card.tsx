"use client";

import { useState } from "react";
import { CircleAlert, CircleCheck, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import type { EmailStatus } from "@bizfinder/shared/types";
import { EmailText } from "@/components/auth/email-text";
import { Badge } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { ClientError, send } from "@/lib/client";

/**
 * Settings → Accounts & security → Email and two-step sign-in. Email is set up on the server (never
 * here, so no password is ever typed into the console): this card says whether it works, what it does,
 * and sends a test email that says what is wrong when it fails.
 */
export function EmailSignInCard({ status }: { status: EmailStatus }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const test = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await send<{ ok: true; to: string }>("/api/admin/auth/email/test", "POST");
      setResult({ ok: true, text: `Sent to ${res.to}. It should arrive within a minute (look in the spam folder too).` });
      toast.success("Test email sent");
    } catch (err) {
      setResult({ ok: false, text: (err as ClientError).message });
    } finally {
      setBusy(false);
    }
  };

  const via = status.via === "relay" ? "through the website's mail relay" : "by SMTP";
  return (
    <div id="email" className="card scroll-mt-24 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-ink"><Mail className="size-[18px]" /></span>
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
              Email and two-step sign-in <Badge tone={status.enabled ? "success" : "warning"}>{status.enabled ? "On" : "Not set up"}</Badge>
            </h3>
            <p className="mt-0.5 max-w-2xl text-[13px] text-muted">
              With email set up, signing in with a password also asks for a 6-digit code sent to the staff member&apos;s email, and everyone gets an email after
              each sign-in and when sign-in to their account gets blocked.
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-4 px-5 py-5 text-sm">
        {status.enabled ? (
          <>
            <p className="text-muted">
              Emails are sent <span className="font-medium text-foreground">{via}</span>. To turn email off, remove its settings from the server and redeploy (docs/DEPLOYMENT.md, step 8).
            </p>
            {status.unreachableAccounts > 0 && (
              <p className="rounded-xl bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning-ink">
                {status.unreachableAccounts} active account{status.unreachableAccounts === 1 ? " uses an address" : "s use addresses"} that can&apos;t receive email (such as @bizfinder.ph).
                They are asked for an address they can open at their next sign-in, which becomes their sign-in email once they enter the code sent to it.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={test} loading={busy} disabled={!status.testTo}><Send /> Send a test email</Button>
              <span className="min-w-0 text-xs text-subtle">
                {status.testTo ? <>To your address, <EmailText email={status.testTo} />.</> : "Your own address can't receive email: change it in My account first."}
              </span>
            </div>
            {result && (
              <p role={result.ok ? "status" : "alert"} className={result.ok ? "flex items-start gap-2 text-success-ink" : "flex items-start gap-2 text-danger-ink"}>
                {result.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
                <span className="min-w-0">{result.text}</span>
              </p>
            )}
          </>
        ) : (
          <div className="space-y-2 text-muted">
            <p>Sign-in needs only the password until email is set up. Failed sign-ins are blocked either way: after too many wrong passwords, sign-in for that email waits 5, then 10, then 15 minutes.</p>
            <p>
              To set it up, run <span className="font-medium text-foreground">setup-email.bat</span> in the BizFinder folder on your computer: it asks for a Gmail address and an
              app password, and puts them on the website and the API for you. The steps are also in docs/DEPLOYMENT.md, step 8.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
