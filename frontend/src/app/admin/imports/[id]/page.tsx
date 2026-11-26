import type { ImportBatch } from "@bizfinder/shared/types";
import { BatchView } from "@/components/admin/batch-view";
import { NoAccess } from "@/components/admin/no-access";
import { pageAccess } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata = { title: "Import" };

export default async function ImportBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { me, allowed } = await pageAccess("imports.manage");
  if (!allowed) return <NoAccess role={me.role} area="Imports" />;
  const { id } = await params;
  const batch = await api<ImportBatch>(`/api/admin/imports/${Number(id) || 0}`, { auth: true });
  return <BatchView initial={batch} />;
}
