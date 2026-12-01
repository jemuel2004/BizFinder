import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NoAccess } from "@/components/admin/no-access";
import { PoiForm } from "@/components/admin/poi-form";
import { PageHeader } from "@/components/ui/bits";
import { pageAccess } from "@/lib/access";
import { getMeta } from "@/lib/meta";

export const metadata = { title: "Add a place" };

export default async function NewPlacePage() {
  const { me, allowed } = await pageAccess("pois.edit");
  if (!allowed) return <NoAccess role={me.role} area="Adding places" />;
  const meta = await getMeta();
  return (
    <div className="space-y-6">
      <Link href="/admin/places" className="-my-2 inline-flex items-center gap-1.5 py-2 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" /> Places</Link>
      <PageHeader title="Add a place" description="Places added by staff are marked as verified and recorded under “Added by BizFinder staff”." />
      <PoiForm poi={null} categories={meta?.categories ?? []} canDelete={false} />
    </div>
  );
}
