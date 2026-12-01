import { Check, Minus } from "lucide-react";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES, type Role } from "@bizfinder/shared/constants";
import { ACCESS_SUMMARY, can } from "@bizfinder/shared/permissions";
import { cn } from "@/lib/utils";

/**
 * What each role can do, straight from the permission table the API enforces, so this
 * overview can't drift from the real rules.
 */
export function RoleAccessTable({ counts }: { counts: Partial<Record<Role, number>> }) {
  return (
    <section className="card overflow-hidden" aria-labelledby="role-access-title">
      <div className="border-b border-line px-6 py-4">
        <h2 id="role-access-title" className="text-sm font-semibold">What each role can do</h2>
        <p className="mt-0.5 max-w-3xl text-[13px] text-muted">
          Access follows the role: each person sees only the pages and buttons their role covers, and the server refuses the rest.
          A role change takes effect at once, also in tabs the person already has open. Everyone manages their own profile and password in My account.
        </p>
      </div>
      <div className="grid gap-px border-b border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r} className="bg-surface px-5 py-4">
            <p className="flex items-baseline justify-between gap-2 text-sm font-medium">
              {ROLE_LABELS[r]}
              <span className="num text-xs font-normal text-subtle">{counts[r] ?? 0} {(counts[r] ?? 0) === 1 ? "person" : "people"}</span>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{ROLE_DESCRIPTIONS[r]}</p>
          </div>
        ))}
      </div>
      {/* relative: the screen-reader "Yes"/"No" labels (absolutely positioned) stay inside the scroller instead of
          widening the whole page on phones. */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">Permissions by role</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs text-subtle">
              <th scope="col" className="px-6 py-3 font-medium">Area</th>
              {ROLES.map((r) => <th key={r} scope="col" className="w-32 px-3 py-3 text-center font-medium">{ROLE_LABELS[r]}</th>)}
            </tr>
          </thead>
          <tbody>
            {ACCESS_SUMMARY.map((row) => (
              <tr key={row.area} className="border-b border-line/60 last:border-0 hover:bg-surface-muted/50">
                <th scope="row" className="px-6 py-2.5 text-left font-normal">{row.area}</th>
                {ROLES.map((r) => {
                  const yes = can(r, row.permission);
                  return (
                    <td key={r} className="px-3 py-2.5 text-center">
                      <span className={cn("inline-grid size-6 place-items-center rounded-full", yes ? "bg-success-soft text-success-ink" : "text-subtle/60")}>
                        {yes ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
                      </span>
                      <span className="sr-only">{yes ? "Yes" : "No"}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
