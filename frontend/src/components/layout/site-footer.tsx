import Link from "next/link";
import { formatDate } from "@bizfinder/shared/format";
import type { Meta } from "@bizfinder/shared/types";
import { Brand, SiteName } from "./brand";

export function SiteFooter({ meta }: { meta: Meta | null }) {
  const groups = [
    { title: "Explore", links: [["Directory", "/directory"], ["Map", "/map"], ["Nearby", "/nearby"], ["Areas", "/areas"]] },
    { title: "Understand", links: [["Insights", "/insights"], ["About the data", "/about"], ["Suggest a place", "/suggest"]] },
    { title: "Staff", links: [["Admin console", "/admin"], ["Sign in", "/login"]] },
  ];
  return (
    <footer data-print="hide" className="mt-24 border-t border-line bg-surface">
      <div className="page grid gap-10 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="max-w-sm">
          <Brand />
          <p className="mt-4 text-sm leading-relaxed text-muted">
            A Philippine-wide directory and map of points of interest, built from open data and kept up to date by its community.
          </p>
          {meta?.lastUpdated && <p className="mt-4 text-xs text-subtle">Data last updated {formatDate(meta.lastUpdated)}</p>}
        </div>
        {groups.map((g) => (
          <div key={g.title}>
            <h2 className="text-[13px] font-semibold">{g.title}</h2>
            <ul className="mt-3 space-y-2">
              {g.links.map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="text-sm text-muted transition-colors hover:text-foreground">{label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="page flex flex-col gap-2 py-5 text-xs text-subtle sm:flex-row sm:items-center sm:justify-between">
          <p>
            Place data ©{" "}
            <a href="https://www.openstreetmap.org/copyright" className="link text-subtle" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
            , ODbL. Boundaries: PSA PSGC. Basemap ©{" "}
            <a href="https://openfreemap.org" className="link text-subtle" target="_blank" rel="noreferrer">OpenFreeMap</a>.
          </p>
          <p>© {new Date().getFullYear()} <SiteName /></p>
        </div>
      </div>
    </footer>
  );
}
