import type { Correction } from "@bizfinder/shared/types";
import { CorrectionsReview } from "@/components/admin/corrections-review";
import { NoAccess } from "@/components/admin/no-access";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { api, flatParams, qs, type SearchParams } from "@/lib/api";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Corrections" };

export default async function CorrectionsPage({ searchParams }: { searchParams: SearchParams }) {
  const { me, allowed } = await pageAccess("corrections.review");
  if (!allowed) return <NoAccess role={me.role} area="Corrections" />;
  const p = await flatParams(searchParams);
  const [data, meta] = await Promise.all([
    api<{ items: Correction[]; total: number; page: number; pages: number; counts: Record<string, number> }>(`/api/admin/corrections${qs({ status: p.status, page: p.page, limit: 25 })}`, { auth: true }),
    getMeta(),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="Corrections" description="Reports and suggestions from visitors. Every decision is recorded with its reason, and approved values are protected from later imports." />
      <CorrectionsReview data={data} categories={meta?.categories ?? []} />
    </div>
  );
}
