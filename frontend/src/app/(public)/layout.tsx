import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Announcement } from "@/components/layout/announcement";
import { PrintLetterhead } from "@/components/print/print-document";
import { getMeta } from "@/lib/meta";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const meta = await getMeta();
  // data-public-shell: the map page turns this column into a full-window screen ("The map screen" in globals.css).
  return (
    <div data-public-shell className="flex min-h-dvh flex-col">
      <Announcement />
      <SiteHeader />
      <PrintLetterhead />
      <main id="main" className="flex-1">{children}</main>
      <SiteFooter meta={meta} />
    </div>
  );
}
