import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@bizfinder/shared/constants";
import { buttonClass } from "@/components/ui/button";

/**
 * Shown instead of a console page the signed-in person's role doesn't cover (someone following an
 * old link or bookmark: the navigation only lists pages the role can use). The API refuses the
 * same data, so nothing restricted is loaded.
 */
export function NoAccess({ role, area }: { role: Role; area: string }) {
  return (
    <div className="grid min-h-[60vh] place-items-center py-12 text-center">
      <div className="max-w-md">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-surface-muted text-muted">
          <LockKeyhole className="size-7" />
        </div>
        <p className="eyebrow mt-6">{area}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">You don&apos;t have access to this page</h1>
        <p className="mt-2 text-sm text-muted">It isn&apos;t part of your role, so it doesn&apos;t appear in your menu.</p>
        <div className="mt-5 rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm">
          <p className="font-medium">Your role: {ROLE_LABELS[role]}</p>
          <p className="mt-0.5 text-muted">{ROLE_DESCRIPTIONS[role]}</p>
        </div>
        <p className="mt-4 text-sm text-muted">Need it for your work? Ask an administrator to change your role in Users &amp; roles.</p>
        <div className="mt-6 flex justify-center">
          <Link href="/admin" className={buttonClass("secondary", "md")}><ArrowLeft /> Back to the dashboard</Link>
        </div>
      </div>
    </div>
  );
}
